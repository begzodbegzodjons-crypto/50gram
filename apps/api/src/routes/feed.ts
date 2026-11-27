import { Hono } from 'hono';
import { z } from 'zod';
import type { Comment, ID, Page, Post, Reel, Story } from '@50gram/shared';
import { authMiddleware, currentUserId } from '../auth';
import { count, db, execute, queryAll, queryOne, type SqlParam } from '../db';
import { forbidden, notFound } from '../errors';
import { commentDto, createNotification, getUser, loadUsers, postDto, reelDto, storyDto } from '../services';
import type { AppEnv, CommentRow, PostRow, ReelRow, StoryRow } from '../types';
import {
  decodeCursor,
  encodeCursor,
  newId,
  nowDb,
  parseJson,
  parseLimit,
  isUrlOrPath,
  toIso,
} from '../utils';

export const feedRoutes = new Hono<AppEnv>();
feedRoutes.use('*', authMiddleware);

function cursorSql(cursor: { createdAt: string; id: ID }): { sql: string; params: SqlParam[] } {
  return {
    sql: ' AND (p.created_at < ? OR (p.created_at = ? AND p.id < ?))',
    params: [cursor.createdAt.replace('T', ' ').replace('Z', ''), cursor.createdAt.replace('T', ' ').replace('Z', ''), cursor.id],
  };
}

feedRoutes.get('/feed/posts', async (c) => {
  const viewerId = currentUserId(c);
  const database = db(c.env);
  const limit = parseLimit(c.req.query('limit'));
  const cursor = decodeCursor(c.req.query('cursor'));
  const extra = cursor ? cursorSql(cursor) : { sql: '', params: [] as SqlParam[] };
  const rows = await queryAll<PostRow>(
    database,
    `SELECT p.* FROM posts p WHERE 1 = 1${extra.sql} ORDER BY p.created_at DESC, p.id DESC LIMIT ?`,
    [...extra.params, limit],
  );
  const posts: Post[] = await Promise.all(rows.map((row) => postDto(database, row, viewerId)));
  const last = rows[rows.length - 1];
  const page: Page<Post> = {
    items: posts,
    nextCursor: last && rows.length === limit ? encodeCursor({ createdAt: toIso(last.created_at) ?? '', id: last.id }) : null,
  };
  return c.json(page);
});

feedRoutes.post('/posts', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z.object({
      caption: z.string().max(5000).default(''),
      media: z
        .array(
          z.object({
            url: z.string().max(1024).refine(isUrlOrPath, 'URL yoki / bilan boshlangan yo\'l kerak'),
            type: z.enum(['image', 'video']),
          }),
        )
        .min(1)
        .max(20),
      location: z.string().max(200).optional(),
    }),
  );
  const userId = currentUserId(c);
  const database = db(c.env);
  const postId = newId();
  const createdAt = nowDb();
  await execute(
    database,
    'INSERT INTO posts (id, user_id, caption, location, created_at) VALUES (?, ?, ?, ?, ?)',
    [postId, userId, input.caption, input.location ?? null, createdAt],
  );
  for (let index = 0; index < input.media.length; index++) {
    const item = input.media[index];
    await execute(
      database,
      'INSERT INTO post_media (id, post_id, url, type, position, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [newId(), postId, item.url, item.type, index, createdAt],
    );
  }
  const post = await queryOne<PostRow>(database, 'SELECT * FROM posts WHERE id = ?', [postId]);
  if (!post) throw new Error('Post insert failed');
  return c.json(await postDto(database, post, userId));
});

feedRoutes.delete('/posts/:id', async (c) => {
  const postId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  const post = await queryOne<PostRow>(database, 'SELECT * FROM posts WHERE id = ? LIMIT 1', [postId]);
  if (!post) throw notFound('Post topilmadi');
  if (post.user_id !== userId) throw forbidden('Faqat o\'z postingizni o\'chira olaysiz');
  await execute(database, 'DELETE FROM post_media WHERE post_id = ?', [postId]);
  await execute(database, 'DELETE FROM post_likes WHERE post_id = ?', [postId]);
  await execute(database, 'DELETE FROM comments WHERE post_id = ?', [postId]);
  await execute(database, 'DELETE FROM notifications WHERE entity_id = ?', [postId]);
  await execute(database, 'DELETE FROM posts WHERE id = ?', [postId]);
  return c.json({ ok: true });
});

feedRoutes.post('/posts/:id/like', async (c) => {
  const postId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  const post = await queryOne<PostRow>(database, 'SELECT * FROM posts WHERE id = ? LIMIT 1', [postId]);
  if (!post) throw notFound('Post topilmadi');

  const existing = await queryOne<{ id: ID }>(
    database,
    'SELECT id FROM post_likes WHERE post_id = ? AND user_id = ? LIMIT 1',
    [postId, userId],
  );
  let liked: boolean;
  if (existing) {
    await execute(database, 'DELETE FROM post_likes WHERE id = ?', [existing.id]);
    liked = false;
  } else {
    await execute(
      database,
      'INSERT INTO post_likes (id, post_id, user_id, created_at) VALUES (?, ?, ?, ?)',
      [newId(), postId, userId, nowDb()],
    );
    liked = true;
  }
  const likesCount = await count(database, 'SELECT COUNT(*) AS c FROM post_likes WHERE post_id = ?', [postId]);
  if (liked) {
    await createNotification(c.env, database, {
      userId: post.user_id,
      actorId: userId,
      type: 'like',
      entityId: postId,
      body: 'Postingizni laykladi',
    });
  }
  return c.json({ liked, likesCount });
});

feedRoutes.get('/posts/:id/comments', async (c) => {
  const postId = c.req.param('id');
  const database = db(c.env);
  const post = await queryOne<{ id: ID }>(database, 'SELECT id FROM posts WHERE id = ? LIMIT 1', [postId]);
  if (!post) throw notFound('Post topilmadi');
  const rows = await queryAll<CommentRow>(
    database,
    'SELECT * FROM comments WHERE post_id = ? ORDER BY created_at ASC, id ASC LIMIT 500',
    [postId],
  );
  const users = await loadUsers(database, rows.map((row) => row.user_id));
  const comments: Comment[] = rows.map((row) => commentDto(row, users.get(row.user_id)));
  return c.json(comments);
});

feedRoutes.post('/posts/:id/comments', async (c) => {
  const { body } = await parseJson(c.req.raw, z.object({ body: z.string().min(1).max(5000) }));
  const postId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  const post = await queryOne<PostRow>(database, 'SELECT * FROM posts WHERE id = ? LIMIT 1', [postId]);
  if (!post) throw notFound('Post topilmadi');

  const commentId = newId();
  await execute(
    database,
    'INSERT INTO comments (id, post_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)',
    [commentId, postId, userId, body, nowDb()],
  );
  await createNotification(c.env, database, {
    userId: post.user_id,
    actorId: userId,
    type: 'comment',
    entityId: postId,
    body: `Izoh qoldirdi: ${body.slice(0, 120)}`,
  });
  const row = await queryOne<CommentRow>(database, 'SELECT * FROM comments WHERE id = ? LIMIT 1', [commentId]);
  if (!row) throw new Error('Comment insert failed');
  return c.json(commentDto(row, (await getUser(database, userId)) ?? undefined));
});

feedRoutes.get('/stories', async (c) => {
  const userId = currentUserId(c);
  const database = db(c.env);
  const rows = await queryAll<StoryRow>(
    database,
    `SELECT * FROM stories WHERE expires_at > ? ORDER BY created_at DESC, id DESC LIMIT 200`,
    [nowDb()],
  );
  const stories: Story[] = await Promise.all(rows.map((row) => storyDto(database, row, userId)));
  return c.json(stories);
});

feedRoutes.post('/stories', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z.object({
      mediaUrl: z.string().max(1024).refine(isUrlOrPath, 'URL yoki / bilan boshlangan yo\'l kerak'),
      kind: z.enum(['image', 'video']),
      caption: z.string().max(500).optional(),
    }),
  );
  const userId = currentUserId(c);
  const database = db(c.env);
  const storyId = newId();
  await execute(
    database,
    `INSERT INTO stories (id, user_id, media_url, kind, caption, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [storyId, userId, input.mediaUrl, input.kind, input.caption ?? null, new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').replace('Z', ''), nowDb()],
  );
  const row = await queryOne<StoryRow>(database, 'SELECT * FROM stories WHERE id = ? LIMIT 1', [storyId]);
  if (!row) throw new Error('Story insert failed');
  return c.json(await storyDto(database, row, userId));
});

feedRoutes.get('/reels', async (c) => {
  const viewerId = currentUserId(c);
  const database = db(c.env);
  const limit = parseLimit(c.req.query('limit'));
  const cursor = decodeCursor(c.req.query('cursor'));
  const extra = cursor ? cursorSql(cursor) : { sql: '', params: [] as SqlParam[] };
  const rows = await queryAll<ReelRow>(
    database,
    `SELECT p.* FROM reels p WHERE 1 = 1${extra.sql} ORDER BY p.created_at DESC, p.id DESC LIMIT ?`,
    [...extra.params, limit],
  );
  const reels: Reel[] = await Promise.all(rows.map((row) => reelDto(database, row, viewerId)));
  const last = rows[rows.length - 1];
  const page: Page<Reel> = {
    items: reels,
    nextCursor: last && rows.length === limit ? encodeCursor({ createdAt: toIso(last.created_at) ?? '', id: last.id }) : null,
  };
  return c.json(page);
});

feedRoutes.post('/reels', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z.object({
      videoUrl: z.string().max(1024).refine(isUrlOrPath, 'URL yoki / bilan boshlangan yo\'l kerak'),
      caption: z.string().max(5000).default(''),
      music: z.string().max(200).optional(),
    }),
  );
  const userId = currentUserId(c);
  const database = db(c.env);
  const reelId = newId();
  await execute(
    database,
    'INSERT INTO reels (id, user_id, video_url, caption, music, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [reelId, userId, input.videoUrl, input.caption, input.music ?? null, nowDb()],
  );
  const row = await queryOne<ReelRow>(database, 'SELECT * FROM reels WHERE id = ? LIMIT 1', [reelId]);
  if (!row) throw new Error('Reel insert failed');
  return c.json(await reelDto(database, row, userId));
});

feedRoutes.post('/reels/:id/like', async (c) => {
  const reelId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  const reel = await queryOne<ReelRow>(database, 'SELECT * FROM reels WHERE id = ? LIMIT 1', [reelId]);
  if (!reel) throw notFound('Reel topilmadi');

  const existing = await queryOne<{ id: ID }>(
    database,
    'SELECT id FROM reel_likes WHERE reel_id = ? AND user_id = ? LIMIT 1',
    [reelId, userId],
  );
  let liked: boolean;
  if (existing) {
    await execute(database, 'DELETE FROM reel_likes WHERE id = ?', [existing.id]);
    liked = false;
  } else {
    await execute(
      database,
      'INSERT INTO reel_likes (id, reel_id, user_id, created_at) VALUES (?, ?, ?, ?)',
      [newId(), reelId, userId, nowDb()],
    );
    liked = true;
  }
  const likesCount = await count(database, 'SELECT COUNT(*) AS c FROM reel_likes WHERE reel_id = ?', [reelId]);
  if (liked) {
    await createNotification(c.env, database, {
      userId: reel.user_id,
      actorId: userId,
      type: 'reel_like',
      entityId: reelId,
      body: 'Reelingizni laykladi',
    });
  }
  return c.json({ liked, likesCount });
});

/**
 * Lenta, reels va hikoyalar. Eski `nuri` jadvallari faqat o'qiladi/yangi qator
 * qo'shish uchun ishlatiladi; hech qanday o'chirish yo'q. Layk holati va
 * o'chirilgan postlarning yashirilishi yangi `g2_*` jadvallarida saqlanadi.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type {
  Comment,
  ID,
  MediaItem,
  Page,
  Post,
  Reel,
  ReelSource,
  Story,
  User,
} from '@50gram/shared';
import { currentUserId } from '../auth';
import { count, db, execute, queryAll, queryOne, type Database, type SqlParam } from '../db';
import { forbidden, notFound } from '../errors';
import type { AppEnv } from '../types';
import {
  base64UrlDecode,
  base64UrlEncode,
  decodeCursor,
  encodeCursor,
  isUrlOrPath,
  newId,
  nowDb,
  parseJson,
  parseLimit,
  toIso,
  toNumber,
} from '../utils';
import {
  createG2Notification,
  ensureNewTables,
  ensureReelCatalog,
  loadLegacyUsers,
} from './system';

export const feedRoutes = new Hono<AppEnv>();
/* --------------------------- eski sxema yordami ------------------------ */

interface LegacyPostRow {
  id: ID;
  author_id?: ID;
  user_id?: ID;
  caption?: string | null;
  text?: string | null;
  media_url?: string | null;
  media_type?: string | null;
  location?: string | null;
  created_at?: unknown;
}

interface LegacyReelRow {
  id: ID;
  author_id?: ID;
  user_id?: ID;
  video_url?: string | null;
  media_url?: string | null;
  media_type?: string | null;
  caption?: string | null;
  text?: string | null;
  music?: string | null;
  views_count?: number | string | null;
  created_at?: unknown;
}

interface LegacyCommentRow {
  id: ID;
  post_id?: ID;
  reel_id?: ID;
  user_id?: ID;
  author_id?: ID;
  body?: string | null;
  text?: string | null;
  content?: string | null;
  comment?: string | null;
  created_at?: unknown;
}

interface G2StoryRow {
  id: ID;
  user_id: ID;
  media_url: string;
  kind: string;
  caption: string | null;
  expires_at: unknown;
  created_at: unknown;
}

const FALLBACK_COLUMNS = new Set([
  'id',
  'author_id',
  'user_id',
  'post_id',
  'reel_id',
  'caption',
  'title',
  'text',
  'body',
  'content',
  'comment',
  'media_url',
  'media_type',
  'video_url',
  'location',
  'music',
  'music_title',
  'views_count',
  'created_at',
]);

const columnCache = new Map<string, Promise<Set<string>>>();

/** Eski jadvallarning haqiqiy ustunlarini bir marta o'qib oladi (faqat SELECT). */
async function legacyColumns(database: Database, table: string): Promise<Set<string>> {
  const cached = columnCache.get(table);
  if (cached) return cached;
  const pending = queryAll<{ name: string }>(
    database,
    'SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
    ['nuri', table],
  )
    .then((rows) =>
      rows.length > 0 ? new Set(rows.map((row) => row.name.toLowerCase())) : FALLBACK_COLUMNS,
    )
    .catch(() => {
      columnCache.delete(table);
      return FALLBACK_COLUMNS;
    });
  columnCache.set(table, pending);
  return pending;
}

function pickColumn(columns: Set<string>, ...candidates: string[]): string {
  return candidates.find((name) => columns.has(name)) ?? candidates[0] ?? 'id';
}

/**
 * Faqat mavjud ustunlar bilan INSERT qiladi (taxminiy ustun yozilmaydi).
 * Eski jadvallarda `id INT AUTO_INCREMENT` — shuning uchun sun'iy ID berilmaydi;
 * bazaning o'zi bergan ID qaytariladi.
 */
async function insertLegacy(
  database: Database,
  table: string,
  values: Record<string, SqlParam>,
): Promise<ID> {
  const columns = await legacyColumns(database, table);
  const entries = Object.entries(values).filter(
    ([name]) => name !== 'id' && columns.has(name),
  );
  if (entries.length === 0) throw new Error(`${table}: yozish uchun ustun topilmadi`);
  const names = entries.map(([name]) => name).join(', ');
  const placeholders = entries.map(() => '?').join(', ');
  const result = (await database.execute(
    `INSERT INTO nuri.${table} (${names}) VALUES (${placeholders})`,
    entries.map(([, value]) => value),
    { fullResult: true },
  )) as unknown as { lastInsertId?: string | number | null };
  const inserted = result?.lastInsertId;
  if (inserted === null || inserted === undefined || inserted === '') {
    throw new Error(`${table}: ID qaytarilmadi`);
  }
  return String(inserted);
}

function cursorSql(alias: string, cursor: { createdAt: string; id: ID } | null): {
  sql: string;
  params: SqlParam[];
} {
  if (!cursor) return { sql: '', params: [] };
  const iso = toIso(cursor.createdAt) ?? cursor.createdAt;
  const value = iso.replace('T', ' ').replace('Z', '');
  return {
    sql: ` AND (${alias}.created_at < ? OR (${alias}.created_at = ? AND ${alias}.id < ?))`,
    params: [value, value, String(cursor.id)],
  };
}

function pageCursor(rows: Array<{ id: ID; created_at?: unknown }>, limit: number): string | null {
  const last = rows[rows.length - 1];
  return last && rows.length === limit
    ? encodeCursor({ createdAt: toIso(last.created_at) ?? '', id: String(last.id) })
    : null;
}

interface LikeStats {
  likesCount: number;
  likedByMe: boolean;
}

/**
 * Eski layklar soni + yangi override lar. Eski qatorlar o'chirilmaydi:
 * `off` holati bo'lgan foydalanuvchilar hisobdan chiqariladi.
 */
async function likeStats(
  database: Database,
  entityType: 'post_like' | 'reel_like',
  entityId: ID,
  viewerId: ID,
  legacy?: { idColumn: string },
): Promise<LikeStats> {
  const id = String(entityId);
  const overrides = await queryAll<{ user_id: ID; state: string }>(
    database,
    'SELECT user_id, state FROM g2_reactions WHERE entity_type = ? AND entity_id = ?',
    [entityType, id],
  );
  const mine = overrides.find((row) => String(row.user_id) === String(viewerId));
  const added = overrides.filter((row) => row.state === 'on').length;

  let base = 0;
  if (legacy) {
    base = await count(
      database,
      `SELECT COUNT(*) AS c FROM nuri.post_likes l
       WHERE l.${legacy.idColumn} = ?
         AND NOT EXISTS (
           SELECT 1 FROM g2_reactions r
           WHERE r.entity_type = ? AND r.entity_id = ? AND r.user_id = l.user_id
         )`,
      [id, entityType, id],
    );
  }

  let viewerLegacy = false;
  if (!mine && legacy) {
    const row = await queryOne<{ present: number }>(
      database,
      `SELECT 1 AS present FROM nuri.post_likes
       WHERE ${legacy.idColumn} = ? AND user_id = ? LIMIT 1`,
      [id, String(viewerId)],
    );
    viewerLegacy = row !== null;
  }

  return {
    likesCount: base + added,
    likedByMe: mine ? mine.state === 'on' : viewerLegacy,
  };
}

async function toggleLike(
  env: AppEnv['Bindings'],
  entityType: 'post_like' | 'reel_like',
  entityId: ID,
  userId: ID,
  legacy?: { idColumn: string },
): Promise<{ liked: boolean; likesCount: number }> {
  await ensureNewTables(env);
  const database = db(env);
  const stats = await likeStats(database, entityType, entityId, userId, legacy);
  const liked = !stats.likedByMe;
  await execute(
    database,
    `INSERT INTO g2_reactions (id, user_id, entity_type, entity_id, state, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE state = VALUES(state), created_at = VALUES(created_at)`,
    [newId(), String(userId), entityType, String(entityId), liked ? 'on' : 'off', nowDb()],
  );
  return { liked, likesCount: Math.max(0, stats.likesCount + (liked ? 1 : -1)) };
}

async function toPost(database: Database, row: LegacyPostRow, viewerId: ID): Promise<Post> {
  const author = String(row.author_id ?? row.user_id ?? '');
  const users = await loadLegacyUsers(database, [author]);
  const likeColumns = await legacyColumns(database, 'post_likes');
  const commentColumns = await legacyColumns(database, 'post_comments');
  const stats = await likeStats(database, 'post_like', row.id, viewerId, {
    idColumn: pickColumn(likeColumns, 'post_id'),
  });
  const commentsCount = await count(
    database,
    `SELECT COUNT(*) AS c FROM nuri.post_comments WHERE ${pickColumn(commentColumns, 'post_id')} = ?`,
    [String(row.id)],
  );
  const media: MediaItem[] = row.media_url
    ? [{ url: row.media_url, type: row.media_type === 'video' ? 'video' : 'image' }]
    : [];
  return {
    id: String(row.id),
    userId: author,
    caption: row.caption ?? row.text ?? '',
    media,
    location: row.location ?? null,
    likesCount: stats.likesCount,
    commentsCount,
    likedByMe: stats.likedByMe,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    user: users.get(author),
  };
}

function toComment(row: LegacyCommentRow, user?: User): Comment {
  return {
    id: String(row.id),
    postId: String(row.post_id ?? row.reel_id ?? ''),
    userId: String(row.user_id ?? row.author_id ?? ''),
    body: row.body ?? row.text ?? row.content ?? row.comment ?? '',
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    user,
  };
}

interface G2ReelCatalogRow {
  id: ID;
  source: string;
  source_id?: string | null;
  video_url: string;
  page_url?: string | null;
  poster_url?: string | null;
  caption: string;
  author_name?: string | null;
  music?: string | null;
  weight?: number | string | null;
  likes_count?: number | string | null;
  views_count?: number | string | null;
  created_at?: unknown;
}

interface G2ReelCommentRow {
  id: ID;
  reel_id: ID;
  user_id: ID;
  body: string;
  created_at?: unknown;
}

/** Ochiq platforma havolasini embed ko'rinishiga o'tkazadi. */
function applyReelSource(reel: Reel, rawUrl: string): Reel {
  const url = rawUrl.trim();
  const lower = url.toLowerCase();
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
    const match = url.match(
      /(?:youtube\.com\/(?:shorts|embed|watch\?v=)|youtu\.be\/)([A-Za-z0-9_-]{11})/,
    );
    if (match) {
      const id = match[1]!;
      const embedUrl = `https://www.youtube-nocookie.com/embed/${id}`;
      return {
        ...reel,
        source: 'youtube',
        videoUrl: embedUrl,
        embedUrl,
        pageUrl: `https://www.youtube.com/watch?v=${id}`,
        posterUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      };
    }
  }
  if (lower.includes('instagram.com')) {
    return { ...reel, source: 'instagram', embedUrl: url };
  }
  if (lower.includes('facebook.com') || lower.includes('fb.com')) {
    return { ...reel, source: 'facebook', embedUrl: url };
  }
  return { ...reel, source: 'local', videoUrl: url };
}

interface CatalogStats {
  likedByMe: boolean;
  commentsCount: number;
}

/**
 * Barcha katalog reellari statistikasi ikkita so'rovda olinadi: har bir reel
 * uchun alohida so'rov Workers subrequest limitini tezda to'ldirib qo'yadi.
 */
async function loadCatalogStats(
  database: Database,
  viewerId: ID,
  ids: ID[],
): Promise<Map<string, CatalogStats>> {
  const stats = new Map<string, CatalogStats>();
  for (const id of ids) stats.set(String(id), { likedByMe: false, commentsCount: 0 });
  if (!ids.length) return stats;

  const placeholders = ids.map(() => '?').join(', ');
  const reactions = await queryAll<{ entity_id: ID; state: string | null }>(
    database,
    `SELECT entity_id, state FROM g2_reactions
      WHERE user_id = ? AND entity_type = 'reel_like' AND entity_id IN (${placeholders})`,
    [String(viewerId), ...ids.map(String)],
  );
  for (const row of reactions) {
    const current = stats.get(String(row.entity_id));
    if (current) current.likedByMe = row.state === 'on';
  }

  const comments = await queryAll<{ reel_id: ID; c: number | string }>(
    database,
    `SELECT reel_id, COUNT(*) AS c FROM g2_reel_comments
      WHERE reel_id IN (${placeholders}) GROUP BY reel_id`,
    ids.map(String),
  );
  for (const row of comments) {
    const current = stats.get(String(row.reel_id));
    if (current) current.commentsCount = toNumber(row.c);
  }
  return stats;
}

async function toReel(database: Database, row: LegacyReelRow, viewerId: ID): Promise<Reel> {
  const author = String(row.author_id ?? row.user_id ?? '');
  const users = await loadLegacyUsers(database, [author]);
  const stats = await likeStats(database, 'reel_like', row.id, viewerId);
  const commentColumns = await legacyColumns(database, 'reel_comments');
  const commentsCount = await count(
    database,
    `SELECT COUNT(*) AS c FROM nuri.reel_comments WHERE ${pickColumn(commentColumns, 'reel_id')} = ?`,
    [String(row.id)],
  );
  const videoUrl = row.video_url ?? row.media_url ?? '';
  return applyReelSource(
    {
      id: String(row.id),
      userId: author,
      videoUrl,
      caption: row.caption ?? row.text ?? '',
      music: row.music ?? null,
      likesCount: stats.likesCount,
      commentsCount,
      viewsCount: toNumber(row.views_count),
      likedByMe: stats.likedByMe,
      createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
      user: users.get(author),
    },
    videoUrl,
  );
}

function toCatalogReel(
  row: G2ReelCatalogRow,
  baseStats: CatalogStats | undefined,
): Reel {
  const likedByMe = baseStats?.likedByMe ?? false;
  const likesCount = Math.max(
    0,
    toNumber(row.likes_count) + (likedByMe ? 1 : 0),
  );
  return {
    id: String(row.id),
    userId: '',
    videoUrl: row.video_url,
    caption: row.caption,
    music: row.music ?? null,
    likesCount,
    commentsCount: baseStats?.commentsCount ?? 0,
    viewsCount: toNumber(row.views_count),
    likedByMe,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    source: (['youtube', 'instagram', 'facebook'].includes(row.source)
      ? row.source
      : 'youtube') as ReelSource,
    embedUrl: row.video_url,
    pageUrl: row.page_url ?? null,
    posterUrl: row.poster_url ?? null,
    authorName: row.author_name ?? null,
    trendWeight: toNumber(row.weight ?? 100),
  };
}

interface DiscoverCursor {
  s: number;
  o: number;
}

function parseDiscoverCursor(raw: string | undefined | null): DiscoverCursor {
  const seedBytes = new Uint32Array(1);
  crypto.getRandomValues(seedBytes);
  const fallback: DiscoverCursor = { s: seedBytes[0]!, o: 0 };
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(base64UrlDecode(raw)));
    if (
      parsed &&
      typeof parsed === 'object' &&
      Number.isInteger((parsed as DiscoverCursor).s) &&
      Number.isInteger((parsed as DiscoverCursor).o) &&
      (parsed as DiscoverCursor).o >= 0
    ) {
      return parsed as DiscoverCursor;
    }
  } catch {
    /* noto'g'ri cursor yangi tartib bilan boshlanadi */
  }
  return fallback;
}

function encodeDiscoverCursor(cursor: DiscoverCursor): string {
  return base64UrlEncode(JSON.stringify(cursor));
}

/** Kattaroq og'irlik -> kichikroq kalit -> lentada oldinroq, lekin har safar boshqacha. */
function shuffleScore(seed: number, item: Reel): number {
  let hash = seed >>> 0;
  for (let index = 0; index < item.id.length; index++) {
    hash = Math.imul(hash ^ item.id.charCodeAt(index), 16777619);
  }
  const random = (hash >>> 0) / 0x100000000;
  return -Math.log(Math.max(random, 1e-9)) / Math.max(1, item.trendWeight ?? 100);
}

/**
 * Cheksiz aralash lenta: har bir so'rovda barcha katalog + lokal reellar
 * og'irlik bo'yicha qayta tartiblanadi, cursor esa shu tartibdagi keyingi
 * o'rin ko'rsatadi. Oxiriga yetganda boshidan davom etadi — tuganmaydi.
 */
feedRoutes.get('/reels/discover', async (c) => {
  const viewerId = currentUserId(c);
  const database = db(c.env);
  const limit = parseLimit(c.req.query('limit'), 8, 20);
  const cursor = parseDiscoverCursor(c.req.query('cursor'));
  // Oldingi birinchi reelni keyingi ochilishda takror bermaslik uchun.
  const avoid = c.req.query('avoid') ?? '';
  await ensureReelCatalog(c.env);

  const catalogRows = await queryAll<G2ReelCatalogRow>(
    database,
    'SELECT * FROM g2_reel_catalog ORDER BY weight DESC, created_at DESC',
  );
  const localRows = await queryAll<LegacyReelRow>(
    database,
    `SELECT * FROM nuri.reels
      WHERE COALESCE(video_url, '') <> ''
      ORDER BY created_at DESC, id DESC LIMIT 100`,
  );
  const catalogStats = await loadCatalogStats(
    database,
    viewerId,
    catalogRows.map((row) => row.id),
  );
  const [catalog, local] = await Promise.all([
    Promise.all(
      catalogRows.map((row) => toCatalogReel(row, catalogStats.get(String(row.id)))),
    ),
    Promise.all(localRows.map((row) => toReel(database, row, viewerId))),
  ]);
  const ranked = (reel: Reel): number =>
    shuffleScore(cursor.s, reel) + (avoid && reel.id === avoid ? 1e9 : 0);
  const pool = [...catalog, ...local].sort((a, b) => ranked(a) - ranked(b));
  if (!pool.length) return c.json({ items: [], nextCursor: null } satisfies Page<Reel>);

  // Bir sahifada takroriy video chiqmasligi uchun katalog hajmidan oshirmaymiz.
  const take = Math.min(limit, pool.length);
  const items: Reel[] = [];
  for (let step = 0; step < take; step++) {
    items.push(pool[(cursor.o + step) % pool.length]!);
  }
  const rawNext = cursor.o + take;
  const wrapped = rawNext >= pool.length;
  const nextCursor = encodeDiscoverCursor({
    s: wrapped ? (Math.imul(cursor.s ^ 0x9e3779b9, 16777619) >>> 0) || 1 : cursor.s,
    o: rawNext % pool.length,
  });
  return c.json({ items, nextCursor } satisfies Page<Reel>);
});

function toStory(row: G2StoryRow, user?: Story['user'], viewedByMe = false): Story {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    mediaUrl: row.media_url,
    kind: row.kind === 'video' ? 'video' : 'image',
    caption: row.caption,
    expiresAt: toIso(row.expires_at) ?? new Date(0).toISOString(),
    viewedByMe,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    user,
  };
}

/* ------------------------------- postlar ------------------------------- */

feedRoutes.get('/feed/posts', async (c) => {
  const viewerId = currentUserId(c);
  const database = db(c.env);
  await ensureNewTables(c.env);
  const limit = parseLimit(c.req.query('limit'));
  const extra = cursorSql('p', decodeCursor(c.req.query('cursor')));
  const rows = await queryAll<LegacyPostRow>(
    database,
    `SELECT p.* FROM nuri.posts p
     WHERE NOT EXISTS (
       SELECT 1 FROM g2_hidden_posts h WHERE h.post_id = p.id
     )${extra.sql}
     ORDER BY p.created_at DESC, p.id DESC LIMIT ?`,
    [...extra.params, limit],
  );
  const items = await Promise.all(rows.map((row) => toPost(database, row, viewerId)));
  const page: Page<Post> = { items, nextCursor: pageCursor(rows, limit) };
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
  const firstMedia = input.media[0]!;
  const postId = await insertLegacy(database, 'posts', {
    user_id: String(userId),
    author_id: String(userId),
    caption: input.caption,
    text: input.caption,
    media_url: firstMedia.url,
    media_type: firstMedia.type,
    location: input.location ?? null,
    created_at: nowDb(),
  });
  const row = await queryOne<LegacyPostRow>(
    database,
    'SELECT * FROM nuri.posts WHERE id = ? LIMIT 1',
    [postId],
  );
  if (!row) throw new Error('Post insert failed');
  return c.json(await toPost(database, row, userId));
});

/** Eski qator o'chirilmaydi — faqat lentadan yashiriladi. */
feedRoutes.delete('/posts/:id', async (c) => {
  const postId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  const post = await queryOne<LegacyPostRow>(
    database,
    'SELECT * FROM nuri.posts WHERE id = ? LIMIT 1',
    [postId],
  );
  if (!post) throw notFound('Post topilmadi');
  if (String(post.author_id ?? post.user_id ?? '') !== String(userId)) {
    throw forbidden('Faqat o\'z postingizni o\'chira olaysiz');
  }
  await ensureNewTables(c.env);
  await execute(
    database,
    `INSERT INTO g2_hidden_posts (id, post_id, user_id, created_at) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE created_at = VALUES(created_at)`,
    [newId(), String(postId), String(userId), nowDb()],
  );
  return c.json({ ok: true });
});

feedRoutes.post('/posts/:id/like', async (c) => {
  const postId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  const post = await queryOne<LegacyPostRow>(
    database,
    'SELECT * FROM nuri.posts WHERE id = ? LIMIT 1',
    [postId],
  );
  if (!post) throw notFound('Post topilmadi');
  const likeColumns = await legacyColumns(database, 'post_likes');
  const result = await toggleLike(c.env, 'post_like', postId, userId, {
    idColumn: pickColumn(likeColumns, 'post_id'),
  });
  if (result.liked) {
    await createG2Notification(c.env, {
      userId: String(post.author_id ?? post.user_id ?? ''),
      actorId: String(userId),
      type: 'like',
      entityId: String(postId),
      body: 'Postingizni laykladi',
    });
  }
  return c.json(result);
});

feedRoutes.get('/posts/:id/comments', async (c) => {
  const postId = c.req.param('id');
  const database = db(c.env);
  const post = await queryOne<{ id: ID }>(
    database,
    'SELECT id FROM nuri.posts WHERE id = ? LIMIT 1',
    [postId],
  );
  if (!post) throw notFound('Post topilmadi');
  const columns = await legacyColumns(database, 'post_comments');
  const rows = await queryAll<LegacyCommentRow>(
    database,
    `SELECT * FROM nuri.post_comments
     WHERE ${pickColumn(columns, 'post_id')} = ?
     ORDER BY created_at ASC, id ASC LIMIT 500`,
    [String(postId)],
  );
  const users = await loadLegacyUsers(
    database,
    rows.map((row) => String(row.user_id ?? row.author_id ?? '')),
  );
  const items: Comment[] = rows.map((row) =>
    toComment(row, users.get(String(row.user_id ?? row.author_id ?? ''))),
  );
  return c.json(items);
});

feedRoutes.post('/posts/:id/comments', async (c) => {
  const { body } = await parseJson(c.req.raw, z.object({ body: z.string().min(1).max(5000) }));
  const postId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  const post = await queryOne<LegacyPostRow>(
    database,
    'SELECT * FROM nuri.posts WHERE id = ? LIMIT 1',
    [postId],
  );
  if (!post) throw notFound('Post topilmadi');
  const commentId = await insertLegacy(database, 'post_comments', {
    post_id: String(postId),
    reel_id: String(postId),
    user_id: String(userId),
    author_id: String(userId),
    body,
    text: body,
    content: body,
    comment: body,
    created_at: nowDb(),
  });
  const row = await queryOne<LegacyCommentRow>(
    database,
    'SELECT * FROM nuri.post_comments WHERE id = ? LIMIT 1',
    [commentId],
  );
  if (!row) throw new Error('Comment insert failed');
  const users = await loadLegacyUsers(database, [String(userId)]);
  await createG2Notification(c.env, {
    userId: String(post.author_id ?? post.user_id ?? ''),
    actorId: String(userId),
    type: 'comment',
    entityId: String(postId),
    body: `Izoh qoldirdi: ${body.slice(0, 120)}`,
  });
  return c.json(toComment(row, users.get(String(userId))));
});

/* ------------------------------ hikoyalar ------------------------------ */

feedRoutes.get('/stories', async (c) => {
  const viewerId = currentUserId(c);
  const database = db(c.env);
  await ensureNewTables(c.env);
  const rows = await queryAll<G2StoryRow>(
    database,
    'SELECT * FROM g2_stories WHERE expires_at > ? ORDER BY created_at DESC, id DESC LIMIT 200',
    [nowDb()],
  );
  const users = await loadLegacyUsers(database, rows.map((row) => String(row.user_id)));
  const storyIds = rows.map((row) => String(row.id));
  const viewed = new Set<string>();
  if (storyIds.length) {
    const placeholders = storyIds.map(() => '?').join(', ');
    const viewRows = await queryAll<{ story_id: ID }>(
      database,
      `SELECT story_id FROM g2_story_views WHERE user_id = ? AND story_id IN (${placeholders})`,
      [viewerId, ...storyIds],
    );
    for (const row of viewRows) viewed.add(String(row.story_id));
  }
  return c.json(
    rows.map((row) => toStory(row, users.get(String(row.user_id)), viewed.has(String(row.id)))),
  );
});

feedRoutes.post('/stories/:id/view', async (c) => {
  const storyId = c.req.param('id');
  if (!storyId) throw notFound('Hikoya topilmadi');
  const viewerId = currentUserId(c);
  const database = db(c.env);
  await ensureNewTables(c.env);
  const story = await queryOne<{ id: ID }>(
    database,
    'SELECT id FROM g2_stories WHERE id = ? LIMIT 1',
    [storyId],
  );
  if (!story) throw notFound('Hikoya topilmadi');
  await execute(
    database,
    `INSERT IGNORE INTO g2_story_views (id, story_id, user_id, created_at)
     VALUES (?, ?, ?, ?)`,
    [newId(), storyId, viewerId, nowDb()],
  );
  return c.json({ ok: true });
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
  await ensureNewTables(c.env);
  const storyId = newId();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await execute(
    database,
    `INSERT INTO g2_stories (id, user_id, media_url, kind, caption, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [storyId, String(userId), input.mediaUrl, input.kind, input.caption ?? null, nowDbDate(expiresAt), nowDb()],
  );
  const row = await queryOne<G2StoryRow>(
    database,
    'SELECT * FROM g2_stories WHERE id = ? LIMIT 1',
    [storyId],
  );
  if (!row) throw new Error('Story insert failed');
  const users = await loadLegacyUsers(database, [String(userId)]);
  return c.json(toStory(row, users.get(String(userId))));
});

function nowDbDate(value: Date): string {
  return value.toISOString().replace('T', ' ').replace('Z', '');
}

/* -------------------------------- reels -------------------------------- */

feedRoutes.get('/reels', async (c) => {
  const viewerId = currentUserId(c);
  const database = db(c.env);
  const limit = parseLimit(c.req.query('limit'));
  const extra = cursorSql('r', decodeCursor(c.req.query('cursor')));
  const rows = await queryAll<LegacyReelRow>(
    database,
    `SELECT r.* FROM nuri.reels r WHERE 1 = 1${extra.sql}
     ORDER BY r.created_at DESC, r.id DESC LIMIT ?`,
    [...extra.params, limit],
  );
  const items = await Promise.all(rows.map((row) => toReel(database, row, viewerId)));
  const page: Page<Reel> = { items, nextCursor: pageCursor(rows, limit) };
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
  const reelId = await insertLegacy(database, 'reels', {
    user_id: String(userId),
    author_id: String(userId),
    video_url: input.videoUrl,
    media_url: input.videoUrl,
    media_type: 'video',
    title: input.caption || '50gram Reel',
    caption: input.caption,
    text: input.caption,
    music: input.music ?? null,
    music_title: input.music ?? 'Original Audio — 50gram',
    views_count: 0,
    created_at: nowDb(),
  });
  const row = await queryOne<LegacyReelRow>(
    database,
    'SELECT * FROM nuri.reels WHERE id = ? LIMIT 1',
    [reelId],
  );
  if (!row) throw new Error('Reel insert failed');
  return c.json(await toReel(database, row, userId));
});

feedRoutes.post('/reels/:id/like', async (c) => {
  const reelId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  await ensureNewTables(c.env);
  const reel = await queryOne<LegacyReelRow>(
    database,
    'SELECT * FROM nuri.reels WHERE id = ? LIMIT 1',
    [reelId],
  );
  const catalog = reel
    ? null
    : await queryOne<{ id: ID }>(
        database,
        'SELECT id FROM g2_reel_catalog WHERE id = ? LIMIT 1',
        [reelId],
      );
  if (!reel && !catalog) throw notFound('Reel topilmadi');
  const result = await toggleLike(c.env, 'reel_like', reelId, userId);
  // Ochiq platforma muallifiga bildirish yuborilmaydi (u 50gram foydalanuvchisi emas).
  if (result.liked && reel) {
    await createG2Notification(c.env, {
      userId: String(reel.author_id ?? reel.user_id ?? ''),
      actorId: String(userId),
      type: 'reel_like',
      entityId: String(reelId),
      body: 'Reelingizni laykladi',
    });
  }
  return c.json(result);
});

feedRoutes.get('/reels/:id/comments', async (c) => {
  const reelId = c.req.param('id');
  const database = db(c.env);
  await ensureNewTables(c.env);
  const reel = await queryOne<{ id: ID }>(
    database,
    'SELECT id FROM nuri.reels WHERE id = ? LIMIT 1',
    [reelId],
  );
  if (!reel) {
    const catalog = await queryOne<{ id: ID }>(
      database,
      'SELECT id FROM g2_reel_catalog WHERE id = ? LIMIT 1',
      [reelId],
    );
    if (!catalog) throw notFound('Reel topilmadi');
    const rows = await queryAll<G2ReelCommentRow>(
      database,
      'SELECT * FROM g2_reel_comments WHERE reel_id = ? ORDER BY created_at ASC, id ASC LIMIT 500',
      [reelId],
    );
    const users = await loadLegacyUsers(database, rows.map((row) => String(row.user_id)));
    return c.json(
      rows.map<Comment>((row) => ({
        id: String(row.id),
        postId: String(row.reel_id),
        userId: String(row.user_id),
        body: row.body,
        createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
        user: users.get(String(row.user_id)),
      })),
    );
  }
  const columns = await legacyColumns(database, 'reel_comments');
  const rows = await queryAll<LegacyCommentRow>(
    database,
    `SELECT * FROM nuri.reel_comments
     WHERE ${pickColumn(columns, 'reel_id')} = ?
     ORDER BY created_at ASC, id ASC LIMIT 500`,
    [String(reelId)],
  );
  const users = await loadLegacyUsers(
    database,
    rows.map((row) => String(row.user_id ?? row.author_id ?? '')),
  );
  const items: Comment[] = rows.map((row) =>
    toComment(row, users.get(String(row.user_id ?? row.author_id ?? ''))),
  );
  return c.json(items);
});

feedRoutes.post('/reels/:id/comments', async (c) => {
  const { body } = await parseJson(c.req.raw, z.object({ body: z.string().min(1).max(5000) }));
  const reelId = c.req.param('id');
  const userId = currentUserId(c);
  const database = db(c.env);
  await ensureNewTables(c.env);
  const reel = await queryOne<LegacyReelRow>(
    database,
    'SELECT * FROM nuri.reels WHERE id = ? LIMIT 1',
    [reelId],
  );
  if (!reel) {
    const catalog = await queryOne<{ id: ID }>(
      database,
      'SELECT id FROM g2_reel_catalog WHERE id = ? LIMIT 1',
      [reelId],
    );
    if (!catalog) throw notFound('Reel topilmadi');
    const commentId = newId();
    await execute(
      database,
      'INSERT INTO g2_reel_comments (id, reel_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)',
      [commentId, reelId, String(userId), body, nowDb()],
    );
    const users = await loadLegacyUsers(database, [String(userId)]);
    const comment: Comment = {
      id: commentId,
      postId: String(reelId),
      userId: String(userId),
      body,
      createdAt: new Date().toISOString(),
      user: users.get(String(userId)),
    };
    return c.json(comment);
  }
  const commentId = await insertLegacy(database, 'reel_comments', {
    reel_id: String(reelId),
    post_id: String(reelId),
    user_id: String(userId),
    author_id: String(userId),
    body,
    text: body,
    content: body,
    comment: body,
    created_at: nowDb(),
  });
  const row = await queryOne<LegacyCommentRow>(
    database,
    'SELECT * FROM nuri.reel_comments WHERE id = ? LIMIT 1',
    [commentId],
  );
  if (!row) throw new Error('Comment insert failed');
  const users = await loadLegacyUsers(database, [String(userId)]);
  await createG2Notification(c.env, {
    userId: String(reel.author_id ?? reel.user_id ?? ''),
    actorId: String(userId),
    type: 'comment',
    entityId: String(reelId),
    body: `Izoh qoldirdi: ${body.slice(0, 120)}`,
  });
  return c.json(toComment(row, users.get(String(userId))));
});

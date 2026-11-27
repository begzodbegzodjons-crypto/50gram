import { Hono } from 'hono';
import { z } from 'zod';
import type { ID } from '@50gram/shared';
import { authMiddleware, currentUserId } from '../auth';
import { db, execute, queryAll, queryOne, type SqlParam } from '../db';
import { conflict, notFound } from '../errors';
import { createNotification, getUser, userDto } from '../services';
import type { AppEnv, UserRow } from '../types';
import { isUrlOrPath, newId, nowDb, parseJson } from '../utils';

export const userRoutes = new Hono<AppEnv>();
userRoutes.use('*', authMiddleware);

userRoutes.get('/me', (c) => c.json(userDto(c.get('user'))));

userRoutes.patch('/me', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z
      .object({
        displayName: z.string().min(1).max(120).optional(),
        username: z.string().min(3).max(32).regex(/^[A-Za-z0-9_]+$/).optional(),
        bio: z.string().max(500).nullable().optional(),
        avatarUrl: z.string().max(1024).refine(isUrlOrPath, 'URL yoki / bilan boshlangan yo\'l kerak').nullable().optional(),
      })
      .strict(),
  );
  const database = db(c.env);
  const userId = currentUserId(c);

  if (input.username) {
    const existing = await queryOne<{ id: ID }>(
      database,
      'SELECT id FROM users WHERE username = ? AND id <> ? LIMIT 1',
      [input.username, userId],
    );
    if (existing) throw conflict('Bu username allaqachon ishlatilmoqda');
  }

  const columns: Array<[string, SqlParam]> = [];
  if (input.displayName !== undefined) columns.push(['display_name', input.displayName]);
  if (input.username !== undefined) columns.push(['username', input.username]);
  if (input.bio !== undefined) columns.push(['bio', input.bio]);
  if (input.avatarUrl !== undefined) columns.push(['avatar_url', input.avatarUrl]);
  if (columns.length > 0) {
    const assignments = columns.map(([column]) => `${column} = ?`).join(', ');
    await execute(database, `UPDATE users SET ${assignments} WHERE id = ?`, [
      ...columns.map(([, value]) => value),
      userId,
    ]);
  }
  const updated = await getUser(database, userId);
  if (!updated) throw notFound();
  return c.json(updated);
});

userRoutes.get('/users/search', async (c) => {
  const query = (c.req.query('q') ?? '').trim().toLowerCase();
  if (query.length < 2) return c.json([]);
  const database = db(c.env);
  const rows = await queryAll<UserRow>(
    database,
    `SELECT * FROM users
     WHERE LOCATE(?, LOWER(display_name)) > 0 OR LOCATE(?, LOWER(username)) > 0
     ORDER BY created_at DESC LIMIT 30`,
    [query, query],
  );
  return c.json(rows.map(userDto));
});

userRoutes.get('/users/:id', async (c) => {
  const user = await getUser(db(c.env), c.req.param('id'));
  if (!user) throw notFound('Foydalanuvchi topilmadi');
  return c.json(user);
});

userRoutes.post('/users/:id/follow', async (c) => {
  const targetId = c.req.param('id');
  const actorId = currentUserId(c);
  if (targetId === actorId) throw conflict('O\'zingizga obuna bo\'la olmaysiz');
  const database = db(c.env);
  const target = await getUser(database, targetId);
  if (!target) throw notFound('Foydalanuvchi topilmadi');

  await execute(
    database,
    'INSERT IGNORE INTO follows (id, follower_id, following_id, created_at) VALUES (?, ?, ?, ?)',
    [newId(), actorId, targetId, nowDb()],
  );
  await createNotification(c.env, database, {
    userId: targetId,
    actorId,
    type: 'follow',
    entityId: actorId,
    body: 'Sizga obuna bo\'ldi',
  });
  return c.json({ following: true });
});

userRoutes.delete('/users/:id/follow', async (c) => {
  const targetId = c.req.param('id');
  const actorId = currentUserId(c);
  await execute(db(c.env), 'DELETE FROM follows WHERE follower_id = ? AND following_id = ?', [actorId, targetId]);
  return c.json({ following: false });
});

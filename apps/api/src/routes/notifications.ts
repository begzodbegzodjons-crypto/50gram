/** Bildirishnomalar faqat yangi `g2_notifications` jadvalida saqlanadi. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppNotification } from '@50gram/shared';
import { currentUserId } from '../auth';
import { db, execute, queryAll } from '../db';
import { parseJson } from '../utils';
import type { AppEnv } from '../types';
import { ensureNewTables, g2NotificationDto, loadLegacyUsers, type G2NotificationRow } from './system';

export const notificationRoutes = new Hono<AppEnv>();
notificationRoutes.get('/notifications', async (c) => {
  const userId = currentUserId(c);
  const database = db(c.env);
  await ensureNewTables(c.env);
  const rows = await queryAll<G2NotificationRow>(
    database,
    'SELECT * FROM g2_notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
    [String(userId)],
  );
  const users = await loadLegacyUsers(database, rows.map((row) => String(row.actor_id)));
  const items: AppNotification[] = rows.map((row) =>
    g2NotificationDto(row, users.get(String(row.actor_id))),
  );
  return c.json(items);
});

notificationRoutes.post('/notifications/read', async (c) => {
  const { ids } = await parseJson(
    c.req.raw,
    z.object({ ids: z.array(z.string().max(64)).max(200).optional() }),
  );
  const userId = currentUserId(c);
  const database = db(c.env);
  await ensureNewTables(c.env);
  if (ids && ids.length > 0) {
    const placeholders = ids.map(() => '?').join(', ');
    await execute(
      database,
      `UPDATE g2_notifications SET is_read = 1 WHERE user_id = ? AND id IN (${placeholders})`,
      [String(userId), ...ids],
    );
  } else {
    await execute(database, 'UPDATE g2_notifications SET is_read = 1 WHERE user_id = ?', [String(userId)]);
  }
  return c.json({ ok: true });
});

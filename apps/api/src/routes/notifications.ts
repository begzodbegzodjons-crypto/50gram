import { Hono } from 'hono';
import { z } from 'zod';
import type { AppNotification } from '@50gram/shared';
import { authMiddleware, currentUserId } from '../auth';
import { db, execute, queryAll } from '../db';
import { parseJson } from '../utils';
import { loadUsers, notificationDto } from '../services';
import type { AppEnv, NotificationRow } from '../types';

export const notificationRoutes = new Hono<AppEnv>();
notificationRoutes.use('*', authMiddleware);

notificationRoutes.get('/notifications', async (c) => {
  const userId = currentUserId(c);
  const database = db(c.env);
  const rows = await queryAll<NotificationRow>(
    database,
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
    [userId],
  );
  const users = await loadUsers(database, rows.map((row) => row.actor_id));
  const items: AppNotification[] = rows.map((row) => notificationDto(row, users.get(row.actor_id)));
  return c.json(items);
});

notificationRoutes.post('/notifications/read', async (c) => {
  const { ids } = await parseJson(
    c.req.raw,
    z.object({ ids: z.array(z.string().length(26)).max(200).optional() }),
  );
  const userId = currentUserId(c);
  const database = db(c.env);
  if (ids && ids.length > 0) {
    const placeholders = ids.map(() => '?').join(', ');
    await execute(
      database,
      `UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id IN (${placeholders})`,
      [userId, ...ids],
    );
  } else {
    await execute(database, 'UPDATE notifications SET is_read = 1 WHERE user_id = ?', [userId]);
  }
  return c.json({ ok: true });
});

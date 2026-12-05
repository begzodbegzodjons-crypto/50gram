/** Foydalanuvchilarni bloklash/blokdan chiqarish (faqat o'z qarori). */
import { Hono } from 'hono';
import { currentUserId } from '../auth';
import { isBlockedEither, loadBlockedIds, setBlocked } from '../blocks';
import { db } from '../db';
import { badRequest } from '../errors';
import type { AppEnv } from '../types';
import { requirePositiveId } from '../utils';

export const blockRoutes = new Hono<AppEnv>();

blockRoutes.get('/blocks', async (c) => {
  const userId = currentUserId(c);
  const ids = await loadBlockedIds(db(c.env), userId);
  return c.json({ ids });
});

blockRoutes.get('/blocks/:id', async (c) => {
  const userId = currentUserId(c);
  const targetId = requirePositiveId(c.req.param('id'), 'userId');
  if (String(userId) === String(targetId)) throw badRequest('O\'zingizni bloklay olmaysiz');
  return c.json({ blocked: await isBlockedEither(db(c.env), userId, targetId) });
});

blockRoutes.post('/blocks/:id', async (c) => {
  const userId = currentUserId(c);
  const targetId = requirePositiveId(c.req.param('id'), 'userId');
  if (String(userId) === String(targetId)) throw badRequest('O\'zingizni bloklay olmaysiz');
  await setBlocked(db(c.env), userId, targetId, true);
  return c.json({ blocked: true });
});

blockRoutes.delete('/blocks/:id', async (c) => {
  const userId = currentUserId(c);
  const targetId = requirePositiveId(c.req.param('id'), 'userId');
  await setBlocked(db(c.env), userId, targetId, false);
  return c.json({ blocked: false });
});

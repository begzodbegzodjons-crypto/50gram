/** Brauzer Web Push obunalari va VAPID ochiq kaliti. */
import { Hono } from 'hono';
import { z } from 'zod';
import { currentUserId } from '../auth';
import { badRequest } from '../errors';
import type { AppEnv } from '../types';
import { parseJson } from '../utils';
import {
  disablePushSubscription,
  pushPublicKey,
  savePushSubscription,
} from '../push';

export const pushRoutes = new Hono<AppEnv>();

pushRoutes.get('/push/public-key', (c) =>
  c.json({ publicKey: pushPublicKey(c.env) }),
);

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1024),
  keys: z.object({
    p256dh: z.string().min(20).max(512),
    auth: z.string().min(10).max(256),
  }),
  deviceId: z.string().max(128).optional(),
});

pushRoutes.post('/push/subscribe', async (c) => {
  const input = await parseJson(c.req.raw, subscriptionSchema);
  const endpoint = new URL(input.endpoint);
  if (endpoint.protocol !== 'https:') throw badRequest('Faqat HTTPS push endpointi qabul qilinadi');
  await savePushSubscription(c.env, {
    userId: currentUserId(c),
    deviceId: input.deviceId,
    endpoint: input.endpoint,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
  });
  return c.json({ ok: true });
});

pushRoutes.post('/push/unsubscribe', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z.object({ endpoint: z.string().url().max(1024) }),
  );
  await disablePushSubscription(c.env, currentUserId(c), input.endpoint);
  return c.json({ ok: true });
});

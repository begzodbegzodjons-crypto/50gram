import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ID } from '@50gram/shared';
import { verifyToken } from './auth';
import { db, queryAll } from './db';
import { handleError } from './errors';
import { isValidDeviceId } from './modules/signaling';
import { authRoutes } from './routes/auth';
import { chatRoutes } from './routes/chats';
import { feedRoutes } from './routes/feed';
import { notificationRoutes } from './routes/notifications';
import { uploadRoutes } from './routes/uploads';
import { userRoutes } from './routes/users';
import type { AppEnv, Env } from './types';

export { RealtimeRoom } from './realtime';
export { SignalRoom } from './modules/signaling';

const app = new Hono<AppEnv>();

app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    exposeHeaders: ['Content-Type', 'Cache-Control'],
    maxAge: 86_400,
  }),
);

app.onError(handleError);
app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Yo\'nalish topilmadi' } }, 404));

app.get('/api/health', (c) =>
  c.json({ status: 'ok', version: '1.0.0', time: new Date().toISOString() }),
);

app.route('/api', authRoutes);
app.route('/api', userRoutes);
app.route('/api', chatRoutes);
app.route('/api', feedRoutes);
app.route('/api', notificationRoutes);
app.route('/api', uploadRoutes);

/** R2 dagi fayllarni ommaviy CDN bo'lmaganda to'g'ridan-to'g'ri beradi. */
app.get('/api/media/:key{.+}', async (c) => {
  let key: string;
  try {
    key = decodeURIComponent(c.req.param('key'));
  } catch {
    return c.json({ error: { code: 'BAD_REQUEST', message: 'Noto\'g\'ri kalit' } }, 400);
  }
  if (!key.startsWith('uploads/') || key.includes('..') || key.startsWith('/')) {
    return c.json({ error: { code: 'NOT_FOUND', message: 'Fayl topilmadi' } }, 404);
  }
  const object = await c.env.MEDIA.get(key);
  if (!object) {
    return c.json({ error: { code: 'NOT_FOUND', message: 'Fayl topilmadi' } }, 404);
  }
  const headers = new Headers({
    'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Content-Length': String(object.size),
    ETag: object.httpEtag,
    'X-Content-Type-Options': 'nosniff',
  });
  return new Response(object.body, { status: 200, headers });
});

/** WebSocket ulanishi: token tekshiriladi, so'ngra Durable Object ga uzatiladi. */
app.get('/ws', async (c) => {
  const token = c.req.query('token');
  if (!token) return c.text('Unauthorized', 401);
  let claims;
  try {
    claims = await verifyToken(c.env, token, 'access');
  } catch {
    return c.text('Unauthorized', 401);
  }
  const rows = await queryAll<{ chat_id: ID }>(
    db(c.env),
    'SELECT chat_id FROM chat_members WHERE user_id = ?',
    [claims.sub],
  );
  const chatIds = rows.map((row) => row.chat_id);
  const namespace = c.env.REALTIME;
  const stub = namespace.get(namespace.idFromName('global'));
  const url = new URL('https://realtime/connect');
  url.searchParams.set('userId', claims.sub);
  url.searchParams.set('chatIds', chatIds.join(','));
  return stub.fetch(url.toString());
});

/** Signal WebSocket: access token tekshiriladi, so'ngra alohida SignalRoom ga uzatiladi. */
app.get('/signal', async (c) => {
  const token = c.req.query('token');
  if (!token) return c.text('Unauthorized', 401);
  let claims;
  try {
    claims = await verifyToken(c.env, token, 'access');
  } catch {
    return c.text('Unauthorized', 401);
  }
  const deviceId = c.req.query('deviceId');
  if (!isValidDeviceId(deviceId)) return c.text('Bad request', 400);
  const namespace = c.env.SIGNAL;
  const stub = namespace.get(namespace.idFromName('global'));
  const url = new URL('https://signal/connect');
  url.searchParams.set('userId', claims.sub);
  url.searchParams.set('deviceId', deviceId);
  return stub.fetch(url.toString());
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },
};

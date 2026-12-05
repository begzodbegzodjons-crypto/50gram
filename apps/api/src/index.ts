import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ID } from '@50gram/shared';
import { authMiddleware, verifyToken } from './auth';
import { db, queryAll } from './db';
import { handleError } from './errors';
import { serveLegacyMedia } from './legacy';
import { isValidDeviceId } from './modules/signaling';
import { authRoutes } from './routes/auth';
import { actionRoutes } from './routes/actions';
import { blockRoutes } from './routes/blocks';
import { chatRoutes } from './routes/chats';
import { feedRoutes } from './routes/feed';
import { liveRoutes } from './routes/live';
import { notificationRoutes } from './routes/notifications';
import { pushRoutes } from './routes/push';
import { systemRoutes, serveMedia } from './routes/system';
import { uploadRoutes } from './routes/uploads';
import { userRoutes } from './routes/users';
import type { AppEnv, Env } from './types';

// Eski Workerning DO klasslari hali ham mavjud obyektlarga ega — ularni
// eksport qilishni to'xtatish deploy'ni rad etadi. Yangi xonalar yangi
// bindinglar orqali ishlaydi, eski klass nomlari esa moslik uchun qoladi.
export { RealtimeRoom, RealtimeRoom as QalqonDO } from './realtime';
export { SignalRoom, SignalRoom as SpiderwebSignaling } from './modules/signaling';

const app = new Hono<AppEnv>();

app.use(
  '*',
  cors({
    // Eski `nuri_session` cookie'sini almashlash uchun credentials kerak.
    // Faqat o'z domenlarimizga ruxsat beramiz (boshqa saytga cookie yuborilmaydi).
    origin: (origin) => {
      if (!origin) return '*';
      const allowed =
        /^https:\/\/(www\.)?50gram\.uz$/.test(origin) ||
        /^https:\/\/[\w-]+\.begzodbegzodjons\.workers\.dev$/.test(origin) ||
        /^http:\/\/localhost(:\d+)?$/.test(origin) ||
        /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin);
      return allowed ? origin : '';
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    exposeHeaders: ['Content-Type', 'Cache-Control'],
    maxAge: 86_400,
  }),
);

/** Eski Worker'dagi xavfsizlik headerlari; WebSocket /signal ga qo'yilmaydi. */
app.use('*', async (c, next) => {
  await next();
  if (!c.req.path.startsWith('/ws') && !c.req.path.startsWith('/signal')) {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=*, microphone=*, geolocation=()');
    c.header(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; " +
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
        "font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https: wss:; worker-src 'self' blob:; " +
        "frame-src https://www.youtube.com https://www.youtube-nocookie.com " +
        "https://www.instagram.com https://www.facebook.com https://www.facebook.com/plugins; " +
        "child-src https:; frame-ancestors 'none'; base-uri 'self'",
    );
  }
});

app.onError(handleError);
app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Yo\'nalish topilmadi' } }, 404));

/**
 * Auth faqat himoyalangan yo'llarga qo'yiladi. Ilgari har bir sub-router ichida
 * `use('*')` ishlatilgani uchun u butun `/api/*` ga yoyilib, TURN va dbdiag ham
 * 401 qaytargan edi.
 */
const PUBLIC_API_PATHS = [
  /^\/api\/health$/,
  /^\/api\/actions$/,
  /^\/api\/auth\//,
  /^\/api\/calls\/turn$/,
  /^\/api\/dbdiag$/,
  /^\/api\/media\//,
  /^\/api\/push\/public-key$/,
];
app.use('/api/*', async (c, next) => {
  // Jonli efirlar ro'yxati eski ilovada ham ochiq edi; yozish hali ham himoyalangan.
  if (c.req.method === 'GET' && /^\/api\/live$/.test(c.req.path)) return next();
  if (PUBLIC_API_PATHS.some((pattern) => pattern.test(c.req.path))) return next();
  return authMiddleware(c, next);
});

app.get('/api/health', (c) =>
  c.json({ status: 'ok', version: '1.0.0', time: new Date().toISOString() }),
);

app.route('/api', authRoutes);
app.route('/api', actionRoutes);
app.route('/api', userRoutes);
app.route('/api', chatRoutes);
app.route('/api', feedRoutes);
app.route('/api', liveRoutes);
app.route('/api', notificationRoutes);
app.route('/api', blockRoutes);
app.route('/api', pushRoutes);
app.route('/api', uploadRoutes);
app.route('/api', systemRoutes);

/** Eski yozishmalarning shifrlangan media fayllari (faqat o'qish). */
app.get('/api/media/legacy/:id', (c) => serveLegacyMedia(c.env, c.req.param('id')));

/** R2 dagi eski va yangi fayl URLlari (`/media/<key>`) ishlayveradi. */
app.on(['GET', 'HEAD'], '/api/media/:key{.+}', (c) =>
  serveMedia(c.env, c.req.param('key'), c.req.raw),
);
app.on(['GET', 'HEAD'], '/media/:key{.+}', (c) =>
  serveMedia(c.env, c.req.param('key'), c.req.raw),
);

/**
 * Durable Object WebSocket qabul qilishi uchun ko'tarilish (Upgrade) sarlavhalari
 * asl so'rov bilan birga uzatilishi shart. Aks holda DO 101 qaytara olmaydi.
 */
function forwardWebSocketHandshake(url: string, incoming: Request): Request {
  const headers = new Headers();
  for (const name of [
    'upgrade',
    'connection',
    'sec-websocket-key',
    'sec-websocket-version',
    'sec-websocket-extensions',
    'sec-websocket-protocol',
  ]) {
    const value = incoming.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Request(url, { method: 'GET', headers });
}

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
  const rows = await queryAll<{ conversation_id: ID }>(
    db(c.env),
    'SELECT conversation_id FROM nuri.conversation_members WHERE user_id = ?',
    [String(claims.sub)],
  );
  const chatIds = rows.map((row) => String(row.conversation_id));
  const namespace = c.env.REALTIME;
  const stub = namespace.get(namespace.idFromName('global'));
  const url = new URL('https://realtime/connect');
  url.searchParams.set('userId', String(claims.sub));
  url.searchParams.set('chatIds', chatIds.join(','));
  return stub.fetch(forwardWebSocketHandshake(url.toString(), c.req.raw));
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
  url.searchParams.set('userId', String(claims.sub));
  url.searchParams.set('deviceId', deviceId);
  return stub.fetch(forwardWebSocketHandshake(url.toString(), c.req.raw));
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },
};

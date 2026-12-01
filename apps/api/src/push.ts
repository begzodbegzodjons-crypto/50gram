/**
 * Web Push (VAPID) yordamchilari.
 *
 * Faqat yangi `g2_push_subscriptions` jadvali yaratiladi va foydalanuvchi
 * o'zi obunani qo'shadi/o'chiradi. Eski `nuri` jadvallariga hech qanday
 * o'zgartirish kiritilmaydi. Xabarlar ham, qo'ng'iroqlar ham shifrlangan
 * payload bilan yuboriladi — service worker ularni ajrata oladi.
 */
import type { ID } from '@50gram/shared';
import { db, execute, queryAll, type Database } from './db';
import type { Env } from './types';
import { base64UrlDecode, base64UrlEncode, newId, nowDb } from './utils';

interface PushSubscriptionRow {
  user_id: ID;
  device_id: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  disabled: number | boolean;
}

export interface PushNotice {
  kind: 'call' | 'message';
  title: string;
  body: string;
  url: string;
  chatId?: ID;
  tag?: string;
}

const CREATE_PUSH_TABLE = `CREATE TABLE IF NOT EXISTS g2_push_subscriptions (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL,
  device_id VARCHAR(128) NULL,
  endpoint VARCHAR(1024) NOT NULL,
  p256dh VARCHAR(512) NOT NULL,
  auth VARCHAR(256) NOT NULL,
  disabled TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_g2_push_endpoint (endpoint),
  KEY idx_g2_push_user (user_id, disabled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

let pushTablesReady = false;

async function ensurePushTables(env: Env): Promise<void> {
  if (pushTablesReady) return;
  await execute(db(env), CREATE_PUSH_TABLE);
  pushTablesReady = true;
}

export function pushPublicKey(env: Env): string | null {
  // Yarim sozlangan Worker brauzerga noto'g'ri ishonch bermasligi kerak.
  return pushConfigured(env) ? env.VAPID_PUBLIC_KEY ?? null : null;
}

export function pushConfigured(env: Env): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

export async function savePushSubscription(
  env: Env,
  input: { userId: ID; deviceId?: string; endpoint: string; p256dh: string; auth: string },
): Promise<void> {
  if (!pushConfigured(env)) throw new Error('Push xizmati hali sozlanmagan');
  await ensurePushTables(env);
  await execute(
    db(env),
    `INSERT INTO g2_push_subscriptions
       (id, user_id, device_id, endpoint, p256dh, auth, disabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)
     ON DUPLICATE KEY UPDATE
       user_id = VALUES(user_id),
       device_id = VALUES(device_id),
       p256dh = VALUES(p256dh),
       auth = VALUES(auth),
       disabled = 0`,
    [
      newId(),
      String(input.userId),
      input.deviceId ? String(input.deviceId).slice(0, 128) : null,
      input.endpoint,
      input.p256dh,
      input.auth,
      nowDb(),
    ],
  );
}

/** Faqat o'z obunasini o'chiradi; qator o'chirilmaydi, `disabled` belgilanadi. */
export async function disablePushSubscription(
  env: Env,
  userId: ID,
  endpoint: string,
): Promise<void> {
  await ensurePushTables(env);
  await execute(
    db(env),
    'UPDATE g2_push_subscriptions SET disabled = 1 WHERE user_id = ? AND endpoint = ?',
    [String(userId), endpoint],
  );
}

async function vapidAuthorization(env: Env, endpoint: string): Promise<string> {
  const header = base64UrlEncode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const audience = new URL(endpoint).origin;
  const payload = base64UrlEncode(
    JSON.stringify({
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
      sub: 'mailto:admin@50gram.uz',
    }),
  );
  const unsigned = `${header}.${payload}`;
  const publicPoint = base64UrlDecode(env.VAPID_PUBLIC_KEY!);
  if (publicPoint.length !== 65 || publicPoint[0] !== 4) {
    throw new Error('VAPID ochiq kaliti noto‘g‘ri formatda');
  }
  // Xom yopiq kalitni ba'zi WebCrypto versiyalari qabul qilmaydi; JWK ishonchli.
  const key = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      d: env.VAPID_PRIVATE_KEY!,
      x: base64UrlEncode(publicPoint.slice(1, 33)),
      y: base64UrlEncode(publicPoint.slice(33, 65)),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  // WebCrypto ECDSA allaqachon JOSE ES256 talab qiladigan P1363 (r||s) shaklida.
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      new TextEncoder().encode(unsigned),
    ),
  );
  return `${unsigned}.${base64UrlEncode(signature)}`;
}

function concatenate(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

async function hkdf(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/**
 * RFC 8291 (aes128gcm): obuna kalitlari bilan kichik JSON payloadni shifrlaydi.
 * Shifrlamasdan yuborilgan push faqat standart matnni ko'rsatadi.
 */
export async function encryptPushPayload(
  subscription: Pick<PushSubscriptionRow, 'p256dh' | 'auth'>,
  payload: unknown,
): Promise<Uint8Array> {
  const uaPublic = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);
  const ephemeral = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const subscriberKey = await crypto.subtle.importKey(
    'raw',
    uaPublic as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: subscriberKey }, ephemeral.privateKey, 256),
  );

  const info = concatenate(new TextEncoder().encode('WebPush: info\0'), uaPublic, asPublic);
  const pushKey = await hkdf(sharedSecret, authSecret, info, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(
    pushKey,
    salt,
    new TextEncoder().encode('Content-Encoding: aes128gcm\0'),
    16,
  );
  const nonce = await hkdf(
    pushKey,
    salt,
    new TextEncoder().encode('Content-Encoding: nonce\0'),
    12,
  );

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const cipherKey = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce as BufferSource, tagLength: 128 },
      cipherKey,
      plaintext as BufferSource,
    ),
  );
  // Oxirgi 0x02 bayti aes128gcm yozuvining tugash belgisidir.
  const record = concatenate(encrypted, new Uint8Array([0x02]));
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  const recordSize = 4096;
  header.set(
    [(recordSize >>> 24) & 0xff, (recordSize >>> 16) & 0xff, (recordSize >>> 8) & 0xff, recordSize & 0xff],
    16,
  );
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concatenate(header, record);
}

/** Qo'ng'iroq yoki xabar: bitta obunaga bitta shifrlangan push. */
export async function notifyPushUsers(
  env: Env,
  userIds: ID[],
  notice: PushNotice,
): Promise<number> {
  if (!pushConfigured(env) || !userIds.length) return 0;
  await ensurePushTables(env);
  const ids = [...new Set(userIds.map(String))];
  const placeholders = ids.map(() => '?').join(', ');
  const subscriptions = await queryAll<PushSubscriptionRow>(
    db(env),
    `SELECT user_id, device_id, endpoint, p256dh, auth, disabled FROM g2_push_subscriptions
      WHERE user_id IN (${placeholders}) AND disabled = 0`,
    ids,
  );
  if (!subscriptions.length) return 0;

  const isCall = notice.kind === 'call';
  let sent = 0;
  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        // AES-GCM kaliti har bir obunaning o'z kalitiga bog'liq.
        const encrypted = await encryptPushPayload(subscription, notice);
        const authorization = await vapidAuthorization(env, subscription.endpoint);
        const response = await fetch(subscription.endpoint, {
          method: 'POST',
          headers: {
            Authorization: `vapid t=${authorization},k=${env.VAPID_PUBLIC_KEY}`,
            'Content-Type': 'application/octet-stream',
            'Content-Encoding': 'aes128gcm',
            TTL: isCall ? '60' : '300',
            Urgency: isCall ? 'high' : 'normal',
            Topic: notice.tag ?? (isCall ? 'call-invite' : `message-${notice.chatId ?? 'chat'}`),
          },
          body: encrypted as BodyInit,
        });
        if (response.status >= 200 && response.status < 300) sent++;
        else if (response.status === 404 || response.status === 410) {
          // Eski qurilma: qatorni o'chirmaymiz, faqat vaqtinchalik o'chiramiz.
          await execute(
            db(env),
            'UPDATE g2_push_subscriptions SET disabled = 1 WHERE user_id = ? AND endpoint = ?',
            [String(subscription.user_id), subscription.endpoint],
          );
        }
      } catch {
        /* bir qurilma xato bersa, qolganlariga yuborish davom etadi */
      }
    }),
  );
  return sent;
}

/** Ilova yopiq bo'lganda ham kiruvchi qo'ng'iroq OS bildirishnomasi chiqadi. */
export async function notifyCallInvite(
  env: Env,
  calleeId: ID,
  options: { fromName?: string; kind?: 'audio' | 'video' } = {},
): Promise<number> {
  const kind = options.kind === 'audio' ? 'audio' : 'video';
  const title = kind === 'video' ? 'Kiruvchi video qo‘ng‘iroq' : 'Kiruvchi ovozli qo‘ng‘iroq';
  const name = options.fromName?.trim();
  return notifyPushUsers(env, [calleeId], {
    kind: 'call',
    title,
    body: name ? `${name} qo‘ng‘iroq qilyapti. Qabul qilish uchun 50gramni oching.` : 'Qo‘ng‘iroqni qabul qilish uchun 50gramni oching.',
    url: '/chats/',
    tag: '50gram-incoming-call',
  });
}

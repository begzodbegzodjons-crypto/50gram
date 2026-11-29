/**
 * Web Push (VAPID) yordamchilari.
 *
 * Faqat yangi `g2_push_subscriptions` jadvali yaratiladi va foydalanuvchi
 * o'zi obunani qo'shadi/o'chiradi. Eski `nuri` jadvallariga hech qanday
 * o'zgartirish kiritilmaydi.
 */
import type { ID } from '@50gram/shared';
import { db, execute, queryAll, type Database } from './db';
import type { Env } from './types';
import { base64UrlDecode, base64UrlEncode, newId, nowDb } from './utils';

interface PushSubscriptionRow {
  user_id: ID;
  endpoint: string;
  p256dh: string;
  auth: string;
  disabled: number | boolean;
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
  return env.VAPID_PUBLIC_KEY || null;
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

function encodeDerLength(length: number): number[] {
  if (length < 128) return [length];
  const bytes: number[] = [];
  let rest = length;
  while (rest > 0) {
    bytes.unshift(rest & 0xff);
    rest >>= 8;
  }
  return [0x80 | bytes.length, ...bytes];
}

/** WebCrypto P1363 (r||s) imzosini JWT uchun ASN.1 DER ga aylantiradi. */
function signatureToDer(signature: Uint8Array): Uint8Array {
  const integer = (value: Uint8Array): number[] => {
    const trimmed = value.slice(0, 32);
    let start = 0;
    while (start < trimmed.length - 1 && trimmed[start] === 0) start++;
    let bytes = [...trimmed.slice(start)];
    if ((bytes[0] ?? 0) & 0x80) bytes = [0, ...bytes];
    return [0x02, ...encodeDerLength(bytes.length), ...bytes];
  };
  const body = [...integer(signature.slice(0, 32)), ...integer(signature.slice(32))];
  return new Uint8Array([0x30, ...encodeDerLength(body.length), ...body]);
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
  const key = await crypto.subtle.importKey(
    'raw',
    base64UrlDecode(env.VAPID_PRIVATE_KEY!),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const raw = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      new TextEncoder().encode(unsigned),
    ),
  );
  return `${unsigned}.${base64UrlEncode(signatureToDer(raw))}`;
}

/**
 * Qo'ng'iroq paytida brauzer yopiq bo'lsa ham OS bildirishnomasi yuboriladi.
 * Payload shifrlanmaydi: SW faqat "kiruvchi qo'ng'iroq" xabarini ko'rsatadi,
 * haqiqiy WebRTC muzokarasi ilova ochilganda signal orqali davom etadi.
 */
export async function notifyCallInvite(env: Env, calleeId: ID): Promise<number> {
  if (!pushConfigured(env)) return 0;
  await ensurePushTables(env);
  const subscriptions = await queryAll<PushSubscriptionRow>(
    db(env),
    `SELECT user_id, endpoint, p256dh, auth, disabled FROM g2_push_subscriptions
      WHERE user_id = ? AND disabled = 0`,
    [String(calleeId)],
  );
  if (!subscriptions.length) return 0;

  let sent = 0;
  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        const authorization = await vapidAuthorization(env, subscription.endpoint);
        const response = await fetch(subscription.endpoint, {
          method: 'POST',
          headers: {
            Authorization: `vapid t=${authorization},k=${env.VAPID_PUBLIC_KEY}`,
            'Crypto-Key': `p256ecdsa=${env.VAPID_PUBLIC_KEY}`,
            'Content-Type': 'application/octet-stream',
            TTL: '60',
            Urgency: 'high',
            Topic: 'call-invite',
          },
        });
        if (response.status >= 200 && response.status < 300) sent++;
        else if (response.status === 404 || response.status === 410) {
          // Eski qurilma: qatorni o'chirmaymiz, faqat vaqtinchalik o'chiramiz.
          await execute(
            db(env),
            'UPDATE g2_push_subscriptions SET disabled = 1 WHERE user_id = ? AND endpoint = ?',
            [String(calleeId), subscription.endpoint],
          );
        }
      } catch {
        /* bir qurilma xato bersa, qolganlariga yuborish davom etadi */
      }
    }),
  );
  return sent;
}

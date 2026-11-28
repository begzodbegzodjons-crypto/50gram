import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthResponse, ID } from '@50gram/shared';
import { consumeRefreshToken, issueTokens } from '../auth';
import { db, insertId, queryOne, execute } from '../db';
import { ApiError, unauthorized } from '../errors';
import { getLegacyUserByPhone, getLegacyUserRow, userDto } from '../services';
import type { AppEnv, Env, LegacyOtpRow, LegacyUserRow } from '../types';
import {
  base64UrlEncode,
  bytesToHex,
  constantTimeEqual,
  dbTimeToMs,
  generateOtp,
  hmacSha256,
  normalizeLegacyPhone,
  nowDb,
  parseJson,
  randomHex,
  requirePositiveId,
  toDbTime,
} from '../utils';

const utf8 = new TextEncoder();

/** Eski Worker ning standart sessiya kaliti. */
const LEGACY_SESSION_SECRET = 'nuri-messenger-session-key-2026-uz';
const OTP_TTL_SECONDS = 10 * 60;

export const authRoutes = new Hono<AppEnv>();

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** `nuri_session = <userId>.<HMAC_SHA256(userId, secret)>` (Web Crypto, doimiy vaqtli solishtirish). */
async function verifyLegacySession(env: Env, cookie: string): Promise<ID> {
  const separator = cookie.lastIndexOf('.');
  if (separator < 1 || separator === cookie.length - 1) throw unauthorized();
  const userId = requirePositiveId(cookie.slice(0, separator), 'nuri_session');
  const signature = cookie.slice(separator + 1);
  const secret = env.SESSION_SECRET || LEGACY_SESSION_SECRET;
  const expected = await hmacSha256(secret, `${userId}`);
  const candidates = [
    bytesToHex(expected),
    bytesToHex(expected).toUpperCase(),
    base64UrlEncode(expected),
    base64UrlEncode(expected).replace(/-/g, '+').replace(/_/g, '/'),
  ];
  if (!candidates.some((candidate) => constantTimeEqual(utf8.encode(candidate), utf8.encode(signature)))) {
    throw unauthorized('Eski sessiya noto\'g\'ri');
  }
  return userId;
}

authRoutes.post('/auth/request-otp', async (c) => {
  const { phone: rawPhone } = await parseJson(c.req.raw, z.object({ phone: z.string().min(7).max(32) }));
  const phone = normalizeLegacyPhone(rawPhone);
  const database = db(c.env);
  const code = generateOtp();

  // Eski satrlar o'chirilmaydi: faqat yangi kod qo'shiladi.
  await execute(
    database,
    'INSERT INTO nuri.otp_codes (phone, code, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)',
    [phone, code, toDbTime(Date.now() + OTP_TTL_SECONDS * 1000), nowDb()],
  );

  // Eski dasturda kod ilova ichida ko'rsatilar edi: SMS faqat aniq so'ralganda
  // (SMS_ENABLED=true) yuboriladi, shuning uchun pul sarflanmaydi.
  if (c.env.SMS_ENABLED === 'true' && c.env.SMS_WEBHOOK_URL) {
    const message = `50gram: vaqtinchalik kirish kodi ${code}`;
    const response = await fetch(c.env.SMS_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${c.env.SMS_WEBHOOK_TOKEN ?? ''}`,
      },
      body: JSON.stringify({ phone, code, message }),
    });
    if (!response.ok) {
      throw new ApiError(500, 'SMS_DELIVERY_FAILED', 'SMS yuborish muvaffaqiyatsiz tugadi');
    }
  }

  // Pullik SMS o'rniga tasdiqlash kodi eski dasturdagi kabi ilova ichida
  // qizil raqamlar bilan ko'rsatiladi.
  return c.json({ expiresIn: OTP_TTL_SECONDS, demoCode: code });
});

authRoutes.post('/auth/verify-otp', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z.object({ phone: z.string().min(7).max(32), code: z.string().regex(/^\d{6}$/) }),
  );
  const phone = normalizeLegacyPhone(input.phone);
  const database = db(c.env);
  const otp = await queryOne<LegacyOtpRow>(
    database,
    'SELECT * FROM nuri.otp_codes WHERE phone = ? AND used = 0 ORDER BY created_at DESC, id DESC LIMIT 1',
    [phone],
  );
  if (!otp) throw new ApiError(400, 'INVALID_CODE', 'Kod topilmadi yoki muddati tugagan');

  const expiresAt = dbTimeToMs(otp.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    throw new ApiError(400, 'INVALID_CODE', 'Kod muddati tugagan');
  }
  if (!constantTimeEqual(utf8.encode(String(otp.code)), utf8.encode(input.code))) {
    throw new ApiError(400, 'INVALID_CODE', 'Kod noto\'g\'ri');
  }

  // Kod bir martalik: faqat topilgan satr belgilanadi, hech narsa o'chirilmaydi.
  await execute(database, 'UPDATE nuri.otp_codes SET used = 1 WHERE id = ? AND used = 0', [otp.id]);

  let userRow: LegacyUserRow | null = await getLegacyUserByPhone(database, phone);
  if (!userRow) {
    const digits = phone.replace(/\D/g, '');
    let username = `user_${digits.slice(-10)}`.slice(0, 32);
    while (
      await queryOne<{ present: number }>(database, 'SELECT 1 AS present FROM nuri.users WHERE username = ? LIMIT 1', [
        username,
      ])
    ) {
      username = `${username.slice(0, 26)}_${randomHex(2)}`.slice(0, 32);
    }
    const createdAt = nowDb();
    let newUserId: ID | null = null;
    try {
      newUserId = await insertId(
        database,
        'INSERT INTO nuri.users (first_name, last_name, username, phone, created_at) VALUES (?, ?, ?, ?, ?)',
        ['User', '', username, phone, createdAt],
      );
    } catch {
      // Ba'zi eski jadvallarda LAST_INSERT_ID ishlamaydi — telefon bo'yicha qayta o'qiymiz.
      newUserId = null;
    }
    userRow = newUserId
      ? await getLegacyUserRow(database, newUserId)
      : await getLegacyUserByPhone(database, phone);
  }
  if (!userRow) throw new ApiError(500, 'INTERNAL_ERROR', 'Foydalanuvchi yaratilmadi');

  const tokens = await issueTokens(c.env, database, String(userRow.id));
  const response: AuthResponse = { user: userDto(userRow), ...tokens };
  return c.json(response);
});

authRoutes.post('/auth/refresh', async (c) => {
  const { refreshToken } = await parseJson(
    c.req.raw,
    z.object({ refreshToken: z.string().min(10) }),
  );
  const database = db(c.env);
  const { userId } = await consumeRefreshToken(c.env, database, refreshToken);
  const user = await userDtoOrNull(database, userId);
  if (!user) throw unauthorized('Foydalanuvchi topilmadi');
  const tokens = await issueTokens(c.env, database, userId);
  const response: AuthResponse = { user, ...tokens };
  return c.json(response);
});

async function userDtoOrNull(database: ReturnType<typeof db>, userId: ID) {
  const row = await getLegacyUserRow(database, userId);
  return row ? userDto(row) : null;
}

/**
 * Eski Next.js ilovasining `nuri_session` cookie'sini yangi JWT ga almashtiradi.
 * Foydalanuvchi qayta login qilmaydi.
 */
authRoutes.post('/auth/legacy-session', async (c) => {
  const cookie = readCookie(c.req.header('Cookie'), 'nuri_session');
  if (!cookie) throw unauthorized('Eski sessiya cookie\'si topilmadi');
  const userId = await verifyLegacySession(c.env, cookie);
  const database = db(c.env);
  const row = await getLegacyUserRow(database, userId);
  if (!row) throw unauthorized('Foydalanuvchi topilmadi');
  const tokens = await issueTokens(c.env, database, userId);
  const response: AuthResponse = { user: userDto(row), ...tokens };
  return c.json(response);
});

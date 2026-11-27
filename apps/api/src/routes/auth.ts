import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthResponse } from '@50gram/shared';
import { consumeRefreshToken, hashOtp, issueTokens } from '../auth';
import { db, execute, queryOne } from '../db';
import { ApiError, unauthorized } from '../errors';
import { getUser, userDto } from '../services';
import type { AppEnv, OtpRow, UserRow } from '../types';
import {
  constantTimeEqual,
  dbTimeToMs,
  generateOtp,
  newId,
  normalizePhone,
  nowDb,
  parseJson,
  randomHex,
  toDbTime,
} from '../utils';

const utf8 = new TextEncoder();

const OTP_TTL_SECONDS = 5 * 60;

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/auth/request-otp', async (c) => {
  const { phone: rawPhone } = await parseJson(c.req.raw, z.object({ phone: z.string().min(7).max(32) }));
  const phone = normalizePhone(rawPhone);
  const database = db(c.env);
  const code = generateOtp();
  const salt = randomHex(16);
  const codeHash = await hashOtp(salt, phone, code);

  await execute(database, 'DELETE FROM otp_codes WHERE phone = ?', [phone]);
  await execute(
    database,
    `INSERT INTO otp_codes (id, phone, code_hash, salt, attempts, expires_at, created_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`,
    [newId(), phone, codeHash, salt, toDbTime(Date.now() + OTP_TTL_SECONDS * 1000), nowDb()],
  );

  if (c.env.SMS_WEBHOOK_URL) {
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

  const body: { expiresIn: number; demoCode?: string } = { expiresIn: OTP_TTL_SECONDS };
  if (c.env.ALLOW_DEMO_OTP === 'true') body.demoCode = code;
  return c.json(body);
});

authRoutes.post('/auth/verify-otp', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z.object({ phone: z.string().min(7).max(32), code: z.string().regex(/^\d{6}$/) }),
  );
  const phone = normalizePhone(input.phone);
  const database = db(c.env);
  const otp = await queryOne<OtpRow>(
    database,
    'SELECT * FROM otp_codes WHERE phone = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    [phone],
  );
  if (!otp) throw new ApiError(400, 'INVALID_CODE', 'Kod topilmadi yoki muddati tugagan');

  const expiresAt = dbTimeToMs(otp.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    await execute(database, 'DELETE FROM otp_codes WHERE id = ?', [otp.id]);
    throw new ApiError(400, 'INVALID_CODE', 'Kod muddati tugagan');
  }
  if (Number(otp.attempts) >= 5) {
    await execute(database, 'DELETE FROM otp_codes WHERE id = ?', [otp.id]);
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Juda ko\'p urinish, qaytadan kod so\'rang');
  }

  const expectedHash = await hashOtp(String(otp.salt), phone, input.code);
  if (!constantTimeEqual(utf8.encode(expectedHash), utf8.encode(String(otp.code_hash)))) {
    await execute(database, 'UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', [otp.id]);
    throw new ApiError(400, 'INVALID_CODE', 'Kod noto\'g\'ri');
  }
  // Kod bir martalik: muvaffaqiyatdan keyin barcha kodlar o'chiriladi.
  await execute(database, 'DELETE FROM otp_codes WHERE phone = ?', [phone]);

  let userRow = await queryOne<UserRow>(database, 'SELECT * FROM users WHERE phone = ? LIMIT 1', [phone]);
  if (!userRow) {
    const digits = phone.replace(/\D/g, '');
    let username = `user_${digits.slice(-10)}`.slice(0, 32);
    while (
      await queryOne<{ present: number }>(database, 'SELECT 1 AS present FROM users WHERE username = ? LIMIT 1', [
        username,
      ])
    ) {
      username = `${username.slice(0, 26)}_${randomHex(2)}`.slice(0, 32);
    }
    await execute(
      database,
      `INSERT INTO users (id, phone, username, display_name, created_at) VALUES (?, ?, ?, ?, ?)`,
      [newId(), phone, username, phone, nowDb()],
    );
    userRow = await queryOne<UserRow>(database, 'SELECT * FROM users WHERE phone = ? LIMIT 1', [phone]);
  }
  if (!userRow) throw new ApiError(500, 'INTERNAL_ERROR', 'Foydalanuvchi yaratilmadi');

  const tokens = await issueTokens(c.env, database, userRow.id);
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
  const user = await getUser(database, userId);
  if (!user) throw unauthorized('Foydalanuvchi topilmadi');
  const tokens = await issueTokens(c.env, database, userId);
  const response: AuthResponse = { user, ...tokens };
  return c.json(response);
});

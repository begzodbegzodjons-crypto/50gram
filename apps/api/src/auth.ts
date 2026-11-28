import type { Context, Next } from 'hono';
import type { ID } from '@50gram/shared';
import { db, execute, queryOne, type Database } from './db';
import { unauthorized } from './errors';
import { getLegacyUserRow, toUserRow } from './services';
import type { AppEnv, Env, SessionRow } from './types';
import {
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  dbTimeToMs,
  newId,
  nowDb,
  sha256Hex,
  toDbTime,
} from './utils';

export type TokenType = 'access' | 'refresh';

export interface TokenClaims {
  sub: ID;
  typ: TokenType;
  iat: number;
  exp: number;
  jti: ID;
}

export const ACCESS_TTL_SECONDS = 7 * 24 * 60 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

async function hmacKey(env: Env): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(env.JWT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

function parseTokenPart(part: string): unknown {
  try {
    return JSON.parse(textDecoder.decode(base64UrlDecode(part)));
  } catch {
    throw unauthorized('Token noto\'g\'ri formatda');
  }
}

function isClaims(value: unknown): value is TokenClaims {
  if (typeof value !== 'object' || value === null) return false;
  const claim = value as Partial<TokenClaims>;
  return (
    typeof claim.sub === 'string' &&
    (claim.typ === 'access' || claim.typ === 'refresh') &&
    typeof claim.iat === 'number' &&
    typeof claim.exp === 'number' &&
    typeof claim.jti === 'string'
  );
}

/** HS256 token imzolaydi (faqat Web Crypto). */
export async function signToken(env: Env, claims: TokenClaims): Promise<string> {
  const header = base64UrlEncode('{"alg":"HS256","typ":"JWT"}');
  const payload = base64UrlEncode(JSON.stringify(claims));
  const unsigned = `${header}.${payload}`;
  const key = await hmacKey(env);
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(unsigned));
  return `${unsigned}.${base64UrlEncode(new Uint8Array(signature))}`;
}

function makeClaims(userId: ID, typ: TokenType, ttlSeconds: number): TokenClaims {
  const now = Math.floor(Date.now() / 1000);
  return { sub: userId, typ, iat: now, exp: now + ttlSeconds, jti: newId() };
}

/** Imzo va muddatni doimiy vaqtli solishtirish orqali tekshiradi. */
export async function verifyToken(env: Env, token: string, expectedType: TokenType): Promise<TokenClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw unauthorized('Token noto\'g\'ri formatda');
  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) throw unauthorized('Token noto\'g\'ri formatda');

  const header = parseTokenPart(headerPart);
  if (typeof header !== 'object' || header === null || (header as { alg?: unknown }).alg !== 'HS256') {
    throw unauthorized('Token algoritmi qo\'llab-quvvatlanmaydi');
  }

  const claims = parseTokenPart(payloadPart);
  if (!isClaims(claims)) throw unauthorized('Token tarkibi noto\'g\'ri');
  if (claims.typ !== expectedType) throw unauthorized('Token turi noto\'g\'ri');
  if (claims.exp <= Math.floor(Date.now() / 1000)) throw unauthorized('Token muddati tugagan');

  let provided: Uint8Array;
  try {
    provided = base64UrlDecode(signaturePart);
  } catch {
    throw unauthorized('Token imzosi noto\'g\'ri');
  }
  const key = await hmacKey(env);
  const expected = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, textEncoder.encode(`${headerPart}.${payloadPart}`)),
  );
  if (!constantTimeEqual(expected, provided)) throw unauthorized('Token imzosi noto\'g\'ri');
  return claims;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

let sessionsReady = false;

/** Yangi sessiyalar faqat yangi jadvalda saqlanadi (eski jadvallarga tegilmaymiz). */
async function ensureSessionTable(database: Database): Promise<void> {
  if (sessionsReady) return;
  await execute(
    database,
    `CREATE TABLE IF NOT EXISTS g2_sessions (
       id CHAR(26) NOT NULL PRIMARY KEY,
       user_id VARCHAR(32) NOT NULL,
       token_hash CHAR(64) NOT NULL,
       expires_at DATETIME(3) NOT NULL,
       revoked_at DATETIME(3) NULL,
       created_at DATETIME(3) NOT NULL,
       UNIQUE KEY uq_g2_sessions_token_hash (token_hash),
       KEY idx_g2_sessions_user_created (user_id, created_at)
     )`,
  );
  sessionsReady = true;
}

/** Yangi access/refresh juftligini yaratadi va refresh hashini sessiyaga yozadi. */
export async function issueTokens(env: Env, database: Database, userId: ID): Promise<TokenPair> {
  const accessClaims = makeClaims(userId, 'access', ACCESS_TTL_SECONDS);
  const refreshClaims = makeClaims(userId, 'refresh', REFRESH_TTL_SECONDS);
  const [accessToken, refreshToken] = await Promise.all([
    signToken(env, accessClaims),
    signToken(env, refreshClaims),
  ]);
  await ensureSessionTable(database);
  await execute(
    database,
    'INSERT INTO g2_sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    [newId(), userId, await sha256Hex(refreshToken), toDbTime(new Date(refreshClaims.exp * 1000)), nowDb()],
  );
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_SECONDS };
}

/** Refresh tokenni tekshiradi, eski sessiyani revoked qiladi (rotation, O'CHIRMASDAN). */
export async function consumeRefreshToken(
  env: Env,
  database: Database,
  refreshToken: string,
): Promise<{ userId: ID }> {
  const claims = await verifyToken(env, refreshToken, 'refresh');
  const tokenHash = await sha256Hex(refreshToken);
  const session = await queryOne<SessionRow>(
    database,
    'SELECT * FROM g2_sessions WHERE token_hash = ? AND revoked_at IS NULL LIMIT 1',
    [tokenHash],
  );
  if (!session || session.user_id !== claims.sub) throw unauthorized('Sessiya topilmadi');
  const expiresAt = dbTimeToMs(session.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw unauthorized('Sessiya muddati tugagan');
  await execute(database, 'UPDATE g2_sessions SET revoked_at = ? WHERE id = ?', [nowDb(), session.id]);
  return { userId: claims.sub };
}

/** Barcha himoyalangan yo'nalishlarda ishlatiladigan middleware. */
export async function authMiddleware(c: Context<AppEnv>, next: Next): Promise<void> {
  const header = c.req.header('Authorization');
  if (!header || !header.toLowerCase().startsWith('bearer ')) throw unauthorized();
  const token = header.slice(7).trim();
  const claims = await verifyToken(c.env, token, 'access');
  const database = db(c.env);
  const legacyUser = await getLegacyUserRow(database, claims.sub);
  if (!legacyUser) throw unauthorized('Foydalanuvchi topilmadi');
  const user = toUserRow(legacyUser);
  c.set('userId', claims.sub);
  c.set('user', user);
  await next();
}

export function currentUserId(c: Context<AppEnv>): ID {
  const userId = c.get('userId');
  if (!userId) throw unauthorized();
  return userId;
}

/**
 * Ochiq endpointlar (masalan `/api/reels/discover`) uchun: token bo'lsa
 * foydalanuvchini aniqlaydi, yo'q bo'lsa mehmon sifatida davom etadi.
 * Token noto'g'ri bo'lsa ham xatolik tashlamaydi — ochiq ma'lumot ko'rinaveradi.
 */
export async function optionalUserId(c: Context<AppEnv>): Promise<ID> {
  const existing = c.get('userId');
  if (existing) return existing;
  const header = c.req.header('Authorization');
  if (!header || !header.toLowerCase().startsWith('bearer ')) return 'guest';
  try {
    const claims = await verifyToken(c.env, header.slice(7).trim(), 'access');
    const userId = String(claims.sub);
    c.set('userId', userId);
    return userId;
  } catch {
    return 'guest';
  }
}

/** OTP hash i: salt, telefon va kod birikmasining SHA-256 qiymati. */
export async function hashOtp(salt: string, phone: string, code: string): Promise<string> {
  return sha256Hex(`${salt}:${phone}:${code}`);
}

import { ApiError } from './errors';
import type { ID } from '@50gram/shared';

/** Zod sxemalarining umumiy ko'rinishi (input/output turlari farq qilishi mumkin). */
export interface BodySchema<T> {
  parse(data: unknown): T;
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const encoder = new TextEncoder();

/** 26 belgili, vaqt bo'yicha saralanadigan ID (ULID ga o'xshash). */
export function newId(): string {
  let timestamp = Date.now();
  let timePart = '';
  for (let i = 0; i < 10; i++) {
    timePart = ALPHABET[timestamp % 32] + timePart;
    timestamp = Math.floor(timestamp / 32);
  }

  const randomBytes = new Uint8Array(10);
  crypto.getRandomValues(randomBytes);
  let random = 0n;
  for (const byte of randomBytes) random = (random << 8n) | BigInt(byte);

  let randomPart = '';
  for (let i = 0; i < 16; i++) {
    randomPart = ALPHABET[Number(random & 31n)] + randomPart;
    random >>= 5n;
  }
  return timePart + randomPart;
}

/** ISO 8601 vaqtni MySQL DATETIME(3) ko'rinishiga o'tkazadi (UTC). */
export function toDbTime(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new ApiError(400, 'INVALID_DATE', 'Noto\'g\'ri vaqt qiymati');
  return date.toISOString().replace('T', ' ').replace('Z', '');
}

export function nowDb(): string {
  return toDbTime(Date.now());
}

/** TiDB/MySQL dan kelgan vaqt qiymatini ISO 8601 ga normalizatsiya qiladi. */
export function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'number') return new Date(value).toISOString();
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const mysqlStyle = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed);
    const candidate = mysqlStyle ? trimmed.replace(' ', 'T') : trimmed;
    const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(candidate);
    const date = new Date(hasZone ? candidate : candidate + 'Z');
    return Number.isNaN(date.getTime()) ? trimmed : date.toISOString();
  }
  return null;
}

/** DATETIME qiymatini millisekundlarga o'tkazadi. */
export function dbTimeToMs(value: unknown): number {
  const iso = toIso(value);
  return iso ? Date.parse(iso) : Number.NaN;
}

export function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

export function toNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0);
}

export function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Doimiy vaqtli solishtirish (HMAC imzosi uchun). */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** JSON tanasini zod sxemasi bilan tekshiradi. */
export async function parseJson<T>(request: Request, schema: BodySchema<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'JSON tanasi noto\'g\'ri');
  }
  return schema.parse(raw);
}

export interface KeysetCursor {
  createdAt: string;
  id: ID;
}

export function encodeCursor(cursor: KeysetCursor): string {
  return base64UrlEncode(JSON.stringify(cursor));
}

export function decodeCursor(cursor: string | undefined | null): KeysetCursor | null {
  if (!cursor) return null;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(base64UrlDecode(cursor)));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as KeysetCursor).createdAt === 'string' &&
      typeof (parsed as KeysetCursor).id === 'string'
    ) {
      return parsed as KeysetCursor;
    }
  } catch {
    // noto'g'ri cursor -> 400
  }
  throw new ApiError(400, 'INVALID_CURSOR', 'Cursor noto\'g\'ri');
}

export function parseLimit(raw: string | undefined, defaultValue = 20, max = 50): number {
  if (!raw) return defaultValue;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new ApiError(400, 'INVALID_LIMIT', `limit 1 dan ${max} gacha bo'lishi kerak`);
  }
  return value;
}

/** Telefon raqamini E.164 ga yaqinlashgan shaklga keltiradi. */
export function normalizePhone(input: string): string {
  let phone = input.trim().replace(/[\s\-().]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (!phone.startsWith('+')) phone = '+' + phone;
  if (!/^\+[0-9]{7,15}$/.test(phone)) {
    throw new ApiError(422, 'INVALID_PHONE', 'Telefon raqami noto\'g\'ri');
  }
  return phone;
}

/**
 * Eski `nuri` API telefon formati: faqat raqamlar olinadi;
 * `998` bilan boshlansa yoki 9 xonali bo'lsa `+998...`, aks holda `+<raqamlar>`.
 */
export function normalizeLegacyPhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (!digits) throw new ApiError(422, 'INVALID_PHONE', 'Telefon raqami noto\'g\'ri');
  if (digits.startsWith('998')) return `+${digits}`;
  if (digits.length === 9) return `+998${digits}`;
  return `+${digits}`;
}

/** Eski numeric ID larni qabul qiladi: har qanday musbat butun son (string sifatida). */
export function requirePositiveId(raw: string | undefined | null, field = 'id'): ID {
  if (!raw || !/^\d+$/.test(raw)) throw new ApiError(400, 'BAD_REQUEST', `${field} noto'g'ri`);
  const value = BigInt(raw);
  if (value <= 0n) throw new ApiError(400, 'BAD_REQUEST', `${field} noto'g'ri`);
  return value.toString();
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Web Crypto bilan HMAC-SHA256 imzosi (eski sessiya cookie'si uchun). */
export async function hmacSha256(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
}

/** `reactions_json` (emoji -> count) dan hisoblash uchun sodda massiv. */
export function parseReactionCounts(raw: unknown): Array<{ emoji: string; count: number }> {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return [];
  return Object.entries(parsed as Record<string, unknown>)
    .map(([emoji, value]) => ({ emoji, count: Math.max(0, Math.floor(Number(value) || 0)) }))
    .filter((item) => item.emoji.length > 0 && item.count > 0);
}

/** 6 xonali OTP ni teng ehtimollik bilan generatsiya qiladi. */
export function generateOtp(): string {
  const buffer = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / 1_000_000) * 1_000_000;
  let value = 0;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);
  return String(value % 1_000_000).padStart(6, '0');
}

export function randomHex(bytes: number): string {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Mutlaq http(s) URL yoki ichki /... yo'li. */
export function isUrlOrPath(value: string): boolean {
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function clampText(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

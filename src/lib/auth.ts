import { createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, type User } from "@/db/schema";

export const SESSION_COOKIE = "gram50_session";
const SECRET = process.env.AUTH_SECRET ?? "gram50-lokal-maxfiy-kalit";
const MAX_AGE = 60 * 60 * 24 * 30;

export type SessionCookieOptions = {
  httpOnly: boolean;
  sameSite: "lax" | "none";
  secure: boolean;
  partitioned: boolean;
  path: string;
  maxAge: number;
};

/**
 * Parol xeshi — PBKDF2-SHA256 (native, tezkor).
 * Cloudflare Workers BEPUL rejada CPU limiti 10ms: scrypt (N=16384) ~33ms —
 * limitdan oshadi; PBKDF2 25k iteratsiya ~3.4ms — xavfsiz va etarli xavfsizlik.
 * Format: pbkdf2$<iter>$<saltHex>$<hashHex>
 */
const PBKDF2_ITERATIONS = 25_000;
const PBKDF2_KEYLEN = 32;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, "sha256").toString("hex");
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const [, iterPart, salt, hash] = parts;
  const iterations = Number(iterPart);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 500_000) return false;
  const candidate = pbkdf2Sync(password, salt, iterations, PBKDF2_KEYLEN, "sha256");
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

/**
 * Parolsiz hisoblar (telefon + ilova ichidagi kod bilan ro'yxatdan o'tganlar).
 * `verifyPassword` format mos kelmasligi tufayli darhol false qaytaradi (CPU yo'q).
 */
export const PASSWORDLESS_HASH = "parolsiz:telefon-kod-bilan-kirish";

/**
 * Telefon raqamini yagona ko'rinishga keltirish: `+998901234567`.
 * 9 xonali lokal raqam (901234567) → oldiga 998 qo'shiladi.
 * Natija: normalizePhone("90 123 45 67") === normalizePhone("+998901234567")
 */
export function normalizePhone(raw: string): string {
  let digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length === 9 && digits.startsWith("9")) digits = `998${digits}`;
  return `+${digits}`;
}

function sign(userId: number, issuedAt?: number): string {
  const iat = issuedAt ?? Math.floor(Date.now() / 1000);
  return createHmac("sha256", SECRET).update(`50gram:${userId}:${iat}`).digest("hex").slice(0, 32);
}

/**
 * Sessiya tokeni: `userId.iat.sig` — iat (issued-at) admin panelning
 * "barcha sessiyalarni uzish" amali uchun kerak (revocation'dan eski token
 * o'lgan hisoblanadi). Eskirgan `userId.sig` formati ham qabul qilinadi
 * (iat=0) — faqat revocation mavjud bo'lsa rad etiladi.
 */
export function sessionToken(userId: number): string {
  const iat = Math.floor(Date.now() / 1000);
  return `${userId}.${iat}.${sign(userId, iat)}`;
}

export function parseSessionToken(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const parts = raw.split(".");
  // Yangi format: userId.iat.sig (3 qism) | eski format: userId.sig (2 qism)
  if (parts.length !== 2 && parts.length !== 3) return null;
  const userId = Number(parts[0]);
  if (!Number.isInteger(userId) || userId <= 0) return null;
  const iat = parts.length === 3 ? Number(parts[1]) : 0;
  if (parts.length === 3 && (!Number.isInteger(iat) || iat < 0)) return null;
  const signature = parts[parts.length - 1];
  const expected = sign(userId, parts.length === 3 ? iat : undefined);
  if (signature.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  return userId;
}

/** Tokenning berilgan vaqti (iat) — sessiya revocation tekshiruvi uchun. */
export function parseSessionIssuedAt(raw: string | undefined | null): number {
  if (!raw) return 0;
  const parts = raw.split(".");
  if (parts.length !== 3) return 0;
  const iat = Number(parts[1]);
  return Number.isInteger(iat) && iat >= 0 ? iat : 0;
}

/* ---------- Bloklangan foydalanuvchi apellyatsiya bileti ---------- */

export const APPEAL_COOKIE = "gram50_appeal";
const APPEAL_TICKET_MAX_AGE_SEC = 30 * 60; // 30 daqiqa — apellyatsiya yuborish uchun yetarli

/** Faqat apellyatsiya yuborishga ruxsat beruvchi qisqa umrli bilet (sessiya EMAS). */
export function appealTicket(userId: number): string {
  const iat = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", SECRET).update(`apy:${userId}:${iat}`).digest("hex").slice(0, 32);
  return `apy.${userId}.${iat}.${sig}`;
}

export function parseAppealTicket(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 4 || parts[0] !== "apy") return null;
  const userId = Number(parts[1]);
  const iat = Number(parts[2]);
  if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(iat)) return null;
  if (Date.now() / 1000 - iat > APPEAL_TICKET_MAX_AGE_SEC) return null;
  const expected = createHmac("sha256", SECRET).update(`apy:${userId}:${iat}`).digest("hex").slice(0, 32);
  const signature = parts[3];
  if (signature.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  return userId;
}

/**
 * Preview muhitlari ko'pincha iframe ichida va proksi orqali (http) ishlaydi.
 * Shu sababli cookie atributlari so'rov protokoliga qarab tanlanadi:
 *  - https: SameSite=None + Secure + Partitioned (iframe ichida ham saqlanadi)
 *  - http:  SameSite=Lax, Secure emas (brauzer secure cookie'ni tashlab yubormaydi)
 */
export async function sessionCookieOptions(): Promise<SessionCookieOptions> {
  let forwardedProto = "";
  let origin = "";
  let host = "";
  try {
    const headerStore = await headers();
    forwardedProto = (headerStore.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
    origin = headerStore.get("origin") ?? "";
    host = (headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "").toLowerCase();
  } catch {
    // headers() mavjud bo'lmagan kontekst
  }
  const isLocalHost =
    !host || /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/.test(host) || host.endsWith(".localhost");
  // Lokal bo'lmagan har qanday host HTTPS deb hisoblanadi — sandbox/Cloudflare
  // proksilari `x-forwarded-proto` sarlavhasini ba'zan olib tashlaydi.
  const isHttps = forwardedProto === "https" || origin.startsWith("https://") || !isLocalHost;
  return {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    partitioned: isHttps,
    path: "/",
    maxAge: MAX_AGE,
  };
}

export async function createSession(userId: number): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, sessionToken(userId), await sessionCookieOptions());
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  // FAQAT `set` (maxAge 0, to'liq atributlar bilan): `delete()` yuborilgan
  // Set-Cookie'da `Partitioned` bo'lmaydi — CHIPS rejimidagi (SameSite=None;
  // Partitioned) cookie'ga mos kelmaydi va brauzer cookie'ni o'chirmay qoladi
  // (nologin qilgach ham sessiya "tirilaydi").
  store.set(SESSION_COOKIE, "", { ...(await sessionCookieOptions()), maxAge: 0, expires: new Date(0) });
}

/**
 * SESSIYA USERI KESHI (isolate ichida, 15s):
 * har bir API so'rovida `select * from users` yurilmaydi — token imzosi
 * tekshirilgach user xotiradan olinadi. Hisob o'chirilishi/bloklanishi
 * 15s ichida qo'llanadi (admin revocation tekshiruvi alohida keshlanadi).
 */
const SESSION_USER_TTL_MS = 15_000;
const sessionUserCache = new Map<number, { user: User; exp: number }>();

function cacheSessionUser(user: User): User {
  if (sessionUserCache.size > 400) sessionUserCache.clear();
  sessionUserCache.set(user.id, { user, exp: Date.now() + SESSION_USER_TTL_MS });
  return user;
}

async function userFromToken(token: string | undefined | null): Promise<User | null> {
  const userId = parseSessionToken(token);
  if (!userId) return null;
  const cached = sessionUserCache.get(userId);
  if (cached && cached.exp > Date.now()) return cached.user;
  const row = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = row[0];
  return user ? cacheSessionUser(user) : null;
}

export async function getSessionUser(): Promise<User | null> {
  try {
    const store = await cookies();
    const cookieToken = store.get(SESSION_COOKIE)?.value;
    const cookieUser = await userFromToken(cookieToken);
    if (cookieUser) return cookieUser;

    let headerToken: string | null = null;
    try {
      const headerStore = await headers();
      headerToken = headerStore.get("x-50gram-session");
    } catch {
      headerToken = null;
    }
    const headerUser = await userFromToken(headerToken);
    if (headerUser) return headerUser;

    return null;
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<User> {
  const user = await getSessionUser();
  if (!user) redirect("/kirish?xato=Avval%20hisobingizga%20kiring");
  return user;
}

export async function touchLastSeen(userId: number): Promise<void> {
  try {
    await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userId));
  } catch {
    // E'tiborsiz qoldiriladi
  }
}

/* ---------- Ro'yxatdan o'tish tasdiqlash kodi (SMS o'rnida ilova ichida) ---------- */

const TICKET_MAX_AGE_MS = 10 * 60_000; // kod 10 daqiqa amal qiladi

type RegisterTicket = {
  name: string;
  username: string;
  phone: string;
  hash: string;
  code: string;
  exp: number;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/** Tasdiqlash ticketini imzolash — SMS pullik bo'lgani uchun kod ilova ichida ko'rsatiladi. */
export function createRegisterTicket(data: Omit<RegisterTicket, "exp">): string {
  const payload: RegisterTicket = { ...data, exp: Date.now() + TICKET_MAX_AGE_MS };
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", SECRET).update(`royxat:${body}`).digest("base64url").slice(0, 32);
  return `${body}.${sig}`;
}

export function verifyRegisterTicket(ticket: string): RegisterTicket | null {
  const [body, sig] = ticket.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", SECRET).update(`royxat:${body}`).digest("base64url").slice(0, 32);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as RegisterTicket;
    if (!data?.code || !data?.username || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

export function generateVerifyCode(): string {
  return String(randomBytes(3).readUIntBE(0, 3) % 1_000_000).padStart(6, "0");
}

/* ---------- Kirish tasdiqlash kodi (telefon + ilova ichida ko'rsatilgan kod) ---------- */

type LoginTicket = { phone: string; code: string; exp: number };

/** Kirish ticketini imzolash — SMS pullik, kod ilova ichida qizil ko'rsatiladi. */
export function createLoginTicket(phone: string, code: string): string {
  const payload: LoginTicket = { phone, code, exp: Date.now() + TICKET_MAX_AGE_MS };
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", SECRET).update(`kirish:${body}`).digest("base64url").slice(0, 32);
  return `${body}.${sig}`;
}

export function verifyLoginTicket(ticket: string): LoginTicket | null {
  const [body, sig] = ticket.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", SECRET).update(`kirish:${body}`).digest("base64url").slice(0, 32);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LoginTicket;
    if (!data?.code || !data?.phone || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

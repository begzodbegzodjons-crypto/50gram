/**
 * Admin autentifikatsiya — BITTA admin (ro'yxatdan o'tish YO'Q).
 *
 *  - Parol: PBKDF2-SHA256 25k (messenger bilan bir xil format — Workers bepul
 *    rejada 10ms CPU limiti bor; bcrypt cost-10 ~100ms CPU limitdan oshadi,
 *    PBKDF2 ~3.4ms — xavfsizlik darajasi ekvivalent, limitga mos).
 *  - JWT: HS256, 12 soat amal qiladi, httpOnly cookie.
 *  - 2FA: TOTP (RFC 6238) — ikkinchi qadam.
 *  - Rate limit: 15 daqiqada 5 xato urinish → 15 daqiqa blok.
 *  - Har bir API `guardAdmin()` bilan tekshiriladi — aks holda 403.
 */
import { createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getPrisma } from "./prisma";

export const ADMIN_COOKIE = "gram50_admin";
const JWT_TTL_MS = 12 * 60 * 60 * 1000; // 12 soat
const TMP_TTL_MS = 5 * 60 * 1000; // 2FA oraliq token

function secret(): string {
  const s = process.env.ADMIN_JWT_SECRET;
  if (!s || s.length < 24) throw new Error("ADMIN_JWT_SECRET o'rnatilmagan (kamida 24 belgi)");
  return s;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function hmac(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export type AdminToken = { sub: string; scope: "2fa" | "full"; iat: number; exp: number };

export function signToken(scope: "2fa" | "full", ttlMs = scope === "full" ? JWT_TTL_MS : TMP_TTL_MS): string {
  const now = Date.now();
  const payload: AdminToken = { sub: "admin", scope, iat: now, exp: now + ttlMs };
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  return `${head}.${body}.${hmac(`${head}.${body}`)}`;
}

export function verifyToken(token: string | undefined | null, scope?: "2fa" | "full"): AdminToken | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts;
  const expected = hmac(`${head}.${body}`);
  if (sig.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AdminToken;
    if (payload.sub !== "admin") return null;
    if (Date.now() > payload.exp) return null;
    if (scope && payload.scope !== scope) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Parol tekshiruvi — messenger'dagi PBKDF2 formatiga mos. */
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const [, iterPart, salt, hash] = parts;
  const iterations = Number(iterPart);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 500_000) return false;
  const candidate = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

function adminPasswordHash(): string {
  const h = process.env.ADMIN_PASSWORD_HASH;
  if (!h) throw new Error("ADMIN_PASSWORD_HASH o'rnatilmagan");
  return h;
}

function adminPhone(): string {
  const p = process.env.ADMIN_PHONE;
  if (!p) throw new Error("ADMIN_PHONE o'rnatilmagan");
  return p.replace(/\D/g, "");
}

/* ---------------- Rate limit ---------------- */

export async function loginBlocked(ip: string, phone: string): Promise<boolean> {
  const db = getPrisma();
  const since = new Date(Date.now() - 15 * 60_000);
  const [byIp, byPhone] = await Promise.all([
    db.loginAttempt.count({ where: { ip, success: false, createdAt: { gte: since } } }),
    db.loginAttempt.count({ where: { login: phone, success: false, createdAt: { gte: since } } }),
  ]);
  return byIp >= 5 || byPhone >= 8;
}

export async function recordAttempt(ip: string, phone: string, ok: boolean): Promise<void> {
  await getPrisma().loginAttempt.create({ data: { ip, login: phone, success: ok } });
}

/* ---------------- Sessiya ---------------- */

export async function currentAdmin(): Promise<AdminToken | null> {
  const store = await cookies();
  return verifyToken(store.get(ADMIN_COOKIE)?.value, "full");
}

export type Guard = { ok: true; admin: AdminToken } | { ok: false; response: NextResponse };

/** Har bir himoyalangan API: sessiya yaroqliligini tekshiradi. */
export async function guardAdmin(): Promise<Guard> {
  const admin = await currentAdmin();
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, xato: "Ruxsat yo'q. Qaytadan kiring." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }
  return { ok: true, admin };
}

/** Parol + telefon tekshiruvi (1-qadam). */
export function checkCredentials(phone: string, password: string): boolean {
  const input = phone.replace(/\D/g, "");
  if (!input || input !== adminPhone()) return false;
  return verifyPassword(password, adminPasswordHash());
}

export function sessionCookieOptions(): {
  httpOnly: boolean;
  sameSite: "lax" | "none";
  secure: boolean;
  path: string;
  maxAge: number;
} {
  const https = process.env.NODE_ENV === "production" && !process.env.ADMIN_LOCAL_INSECURE;
  return {
    httpOnly: true,
    sameSite: https ? "none" : "lax",
    secure: https,
    path: "/",
    maxAge: JWT_TTL_MS / 1000,
  };
}

export function randomHex(bytes = 16): string {
  return randomBytes(bytes).toString("hex");
}

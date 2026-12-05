import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { authCodes, users } from "@/db/schema";
import { randomToken, sha256 } from "@/lib/crypto";

/* ================================================================== */
/*  Telefon + tasdiqlash kodi autentifikatsiyasi                       */
/*  Kod HAR DOIM ilova ichida ko'rsatiladi. Tashqi SMS provayderi,     */
/*  gateway yoki SMS xabari ishlatilmaydi.                             */
/* ================================================================== */

export const CODE_TTL_MS = 5 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;
export const RATE_LIMIT_WINDOW_MS = 10 * 60_000;
export const RATE_LIMIT_MAX = 4;
export const REGISTER_TOKEN_TTL_MS = 20 * 60_000;

/** +998 90 123 45 67 → +998901234567 */
export function normalizePhone(raw: string | null | undefined): string | null {
  let p = String(raw ?? "").replace(/[^\d+]/g, "");
  if (!p) return null;
  if (p.startsWith("8") && p.length === 10) p = `+998${p.slice(1)}`;
  if (p.startsWith("9") && p.length === 9) p = `+998${p}`;
  if (!p.startsWith("+")) p = `+${p}`;
  if (p === "+998" || p.length < 8) return null;
  if (!/^\+\d{7,15}$/.test(p)) return null;
  return p;
}

export function prettyPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("998") && d.length === 12) return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  return phone;
}

export type SendResult = { sent: true; channel: "in-app"; provider: "in-app"; code: string };

/**
 * Tasdiqlash kodi HAR DOIM ilova ichida beriladi.
 * Tashqi SMS provayderi ishlatilmaydi, SMS yuborilmaydi, hech qanday gateway sozlamasi kerak emas.
 * Kod bazada SHA-256 hash ko'rinishida saqlanadi, foydalanuvchiga esa ilova ichida ko'rsatiladi.
 */
export function deliverCode(code: string): SendResult {
  return { sent: true, channel: "in-app", provider: "in-app", code };
}

export async function rateLimited(phone: string) {
  const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS);
  const rows = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(authCodes)
    .where(and(eq(authCodes.phone, phone), gt(authCodes.createdAt, since)));
  return (rows[0]?.c ?? 0) >= RATE_LIMIT_MAX;
}

export function generateCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function issueCode(phone: string, purpose: "login" | "register" = "login") {
  if (await rateLimited(phone)) return { ok: false as const, error: "Juda ko'p urinish — 10 daqiqadan so'ng qayta urinib ko'ring" };
  const code = generateCode();
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await db.insert(authCodes).values({ phone, codeHash: sha256(`${phone}:${code}`), purpose, channel: "in-app", expiresAt });
  const delivery = deliverCode(code);
  return { ok: true as const, code, expiresAt, delivery };
}

export async function verifyCode(phone: string, code: string, purpose: "login" | "register" = "login") {
  const rows = await db
    .select()
    .from(authCodes)
    .where(and(eq(authCodes.phone, phone), eq(authCodes.purpose, purpose), eq(authCodes.consumed, false), gt(authCodes.expiresAt, new Date())))
    .orderBy(desc(authCodes.createdAt))
    .limit(1);
  const row = rows[0];
  if (!row) return { ok: false as const, error: "Kod muddati tugagan yoki topilmadi — yangi kod so'rang" };
  if (row.attempts >= CODE_MAX_ATTEMPTS) {
    await db.update(authCodes).set({ consumed: true }).where(eq(authCodes.id, row.id));
    return { ok: false as const, error: "Urinishlar tugadi — yangi kod so'rang" };
  }
  if (row.codeHash !== sha256(`${phone}:${code}`)) {
    await db.update(authCodes).set({ attempts: sql`${authCodes.attempts} + 1` }).where(eq(authCodes.id, row.id));
    return { ok: false as const, error: "Kod noto'g'ri", attemptsLeft: CODE_MAX_ATTEMPTS - row.attempts - 1 };
  }
  await db.update(authCodes).set({ consumed: true }).where(eq(authCodes.id, row.id));
  return { ok: true as const, expiresAt: row.expiresAt };
}

/** Profilni to'ldirish uchun bir martalik token (kod tasdiqlangandan keyin). */
export async function createRegisterToken(phone: string) {
  const token = randomToken(18);
  await db.insert(authCodes).values({
    phone,
    codeHash: sha256(`reg:${phone}:${token}`),
    purpose: "register",
    channel: "in-app",
    expiresAt: new Date(Date.now() + REGISTER_TOKEN_TTL_MS),
  });
  return token;
}

export async function consumeRegisterToken(phone: string, token: string) {
  const rows = await db
    .select()
    .from(authCodes)
    .where(and(eq(authCodes.phone, phone), eq(authCodes.purpose, "register"), eq(authCodes.consumed, false), gt(authCodes.expiresAt, new Date())))
    .orderBy(desc(authCodes.createdAt))
    .limit(1);
  const row = rows[0];
  if (!row || row.codeHash !== sha256(`reg:${phone}:${token}`)) return false;
  await db.update(authCodes).set({ consumed: true }).where(eq(authCodes.id, row.id));
  return true;
}

export async function userByPhone(phone: string) {
  const rows = await db.select().from(users).where(eq(users.phone, phone)).limit(1);
  return rows[0] ?? null;
}

/** Telefon raqamidan login taklif qilish: +998901234567 → user_901234567 */
export function suggestUsername(phone: string) {
  const digits = phone.replace(/\D/g, "").slice(-9);
  return `u${digits}`;
}

export async function uniqueUsername(base: string) {
  let candidate = base.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20) || "user";
  for (let i = 0; i < 8; i++) {
    const clash = await db.select({ id: users.id }).from(users).where(eq(users.username, candidate)).limit(1);
    if (!clash.length) return candidate;
    candidate = `${base.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16)}${Math.floor(Math.random() * 900 + 100)}`;
  }
  return `${candidate}${Date.now() % 1000}`;
}

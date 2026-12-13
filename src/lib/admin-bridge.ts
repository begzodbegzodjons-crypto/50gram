/**
 * ADMIN PANEL BRIDGE — messenger tomonidagi yozuvlar (FAQAT QO'SHIMCHA).
 *
 * Bu fayl admin panel (admin.50gram.uz) boshqaruv amallarini ilova ichida
 * bajariladigan qiladi: bloklar, ovozsiz, sessiya uzish, IP tarixi, ta'qiqlangan
 * so'zlar, spam avtodeteksiya, texnik ishlar rejimi. Mavjud messenger jadvallari
 * O'ZGARTIRILMAYDI — admin jadvallari (user_bans, user_ip_history, ...) faqat
 * XOM SQL orqali ishlatiladi (drizzle CPU yukiga qo'shilmaydi).
 *
 * CPU-LIMIT: har bir funksiya 1-2 ta indeksli xom SQL — Workers bepul reja
 * 10ms CPU limitiga mos. Keshlar isolate ichida (60s) — so'rov soni minimallashadi.
 */
import { pool } from "@/db";

type Row = Record<string, unknown>;

function num(value: unknown): number {
  return Number(value ?? 0);
}

/* ------------------- IP + GEO (Cloudflare) ------------------- */

export type ClientGeo = {
  ip: string;
  country: string;
  city: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  asn: number | null;
  isp: string;
  userAgent: string;
  device: string;
};

function parseDevice(ua: string): string {
  const s = ua.slice(0, 300);
  const android = /Android ([0-9.]+)/.exec(s);
  if (android) return `Android ${android[1]}`;
  if (/iPhone/.test(s)) return "iPhone";
  if (/iPad/.test(s)) return "iPad";
  if (/Windows/.test(s)) return "Windows";
  if (/Mac OS X/.test(s)) return "macOS";
  if (/Linux/.test(s)) return "Linux";
  return "Brauzer";
}

async function cfData(): Promise<Record<string, unknown>> {
  try {
    const mod = (await import("@opennextjs/cloudflare")) as { getCloudflareContext?: () => { cf?: Record<string, unknown> } };
    const ctx = mod.getCloudflareContext?.();
    return ctx?.cf ?? {};
  } catch {
    return {};
  }
}

/** Haqiqiy IP (CF-Connecting-IP) + geo (request.cf) — soxta bo'lmaydi. */
export async function getClientGeo(request: Request): Promise<ClientGeo> {
  const headers = request.headers;
  const cf = await cfData();
  const ua = headers.get("user-agent") ?? "";
  const lat = cf.latitude ? Number(cf.latitude) : NaN;
  const lon = cf.longitude ? Number(cf.longitude) : NaN;
  return {
    ip:
      headers.get("cf-connecting-ip") ??
      headers.get("x-real-ip") ??
      (headers.get("x-forwarded-for") ?? "").split(",")[0].trim() ??
      "",
    country: String(cf.country ?? headers.get("cf-ipcountry") ?? "").slice(0, 8),
    city: String(cf.city ?? "").slice(0, 80),
    region: String(cf.region ?? "").slice(0, 80),
    latitude: Number.isFinite(lat) ? lat : null,
    longitude: Number.isFinite(lon) ? lon : null,
    asn: typeof cf.asn === "number" ? cf.asn : null,
    isp: String(cf.asOrganization ?? "").slice(0, 120),
    userAgent: ua.slice(0, 400),
    device: parseDevice(ua),
  };
}

/* ------------------- IP TARIXI ------------------- */

let lastIpLog: { userId: number; ip: string; country: string; at: number } | null = null;

/**
 * Kirish/ro'yxatda IP tarixini yozish. Bir IP + bir davlat 1 soat ichida
 * takrorlanmasa yozilmaydi (jadval o'smasligi uchun). Davlat o'zgarsa HAR DOIM
 * yangi yozuv (tarix avtomatik to'planadi).
 */
export async function logIpHistory(userId: number, geo: ClientGeo, appVersion = ""): Promise<void> {
  try {
    if (!geo.ip) return;
    if (lastIpLog && lastIpLog.userId === userId && lastIpLog.ip === geo.ip && lastIpLog.country === geo.country && Date.now() - lastIpLog.at < 3_600_000) {
      return;
    }
    await pool.execute(
      `insert into user_ip_history (user_id, ip, country, city, region, latitude, longitude, asn, isp, user_agent, device, app_version)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, geo.ip.slice(0, 64), geo.country, geo.city, geo.region, geo.latitude, geo.longitude, geo.asn, geo.isp, geo.userAgent, geo.device, appVersion.slice(0, 24)],
    );
    lastIpLog = { userId, ip: geo.ip, country: geo.country, at: Date.now() };
  } catch {
    // Tarix yozilmasa kirish buzilmasin
  }
}

/* ------------------- BLOKLAR (ban / mute) ------------------- */

export type ActiveBan = { kind: string; reason: string; expiresAt: string | null };

export async function getActiveRestriction(userId: number): Promise<ActiveBan | null> {
  try {
    const rows = (await pool.execute(
      `select kind, reason, expires_at from user_bans
       where user_id = ? and active = 1 and (expires_at is null or expires_at > now(3))
       order by id desc limit 1`,
      [userId],
    )) as unknown as Row[];
    const row = rows?.[0];
    if (!row) return null;
    return { kind: String(row.kind), reason: String(row.reason ?? ""), expiresAt: row.expires_at ? String(row.expires_at) : null };
  } catch {
    return null;
  }
}

export async function isIpBlocked(ip: string): Promise<boolean> {
  if (!ip) return false;
  try {
    const rows = (await pool.execute("select ip from blocked_ips where ip = ? limit 1", [ip])) as unknown as Row[];
    return (rows?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/* ------------------- SESSIYA UZISH (revocation) ------------------- */

type RevocationBox = { map: Map<number, number>; at: number };
const g = globalThis as typeof globalThis & { __g50revocations?: RevocationBox };

/** 60s kesh — har sync so'rovida DB yuritmagan bo'ladi. */
async function revocations(): Promise<Map<number, number>> {
  const box = g.__g50revocations;
  if (box && Date.now() - box.at < 60_000) return box.map;
  const map = new Map<number, number>();
  try {
    const rows = (await pool.execute("select user_id, unix_timestamp(revoked_before) ts from session_revocations limit 5000")) as unknown as Row[];
    for (const row of rows ?? []) map.set(num(row.user_id), num(row.ts));
  } catch {
    /* bazada jadval hali yo'q bo'lishi mumkin */
  }
  g.__g50revocations = { map, at: Date.now() };
  return map;
}

/**
 * Token iat (berilgan vaqti) revocation'dan eski bo'lsa sessiya o'lgan hisoblanadi.
 * Eski formatdagi tokenlar (iat yo'q) iat=0 → revocation bo'lsa o'chiriladi.
 */
export async function isSessionRevoked(userId: number, issuedAt: number): Promise<boolean> {
  const map = await revocations();
  const revokedAt = map.get(userId);
  if (revokedAt === undefined) return false;
  return issuedAt < revokedAt;
}

/* ------------------- SOZLAMALAR (app_settings) ------------------- */

type ConfigBox = { values: Record<string, string>; at: number };
const gCfg = globalThis as typeof globalThis & { __g50cfg?: ConfigBox };

export const CONFIG_KEYS = [
  "app_latest_version",
  "app_min_version",
  "app_force_update",
  "reg_phone_required",
  "reg_one_phone_one_account",
  "spam_same_text_limit",
  "maintenance_mode",
  "maintenance_message",
] as const;

export async function appConfig(): Promise<Record<string, string>> {
  const box = gCfg.__g50cfg;
  if (box && Date.now() - box.at < 60_000) return box.values;
  const values: Record<string, string> = {};
  try {
    const rows = (await pool.execute("select k, v from app_settings")) as unknown as Row[];
    for (const row of rows ?? []) values[String(row.k)] = String(row.v ?? "");
  } catch {
    /* jadval bo'lmasa default */
  }
  gCfg.__g50cfg = { values, at: Date.now() };
  return values;
}

export function invalidateConfigCache(): void {
  gCfg.__g50cfg = undefined;
  g.__g50revocations = undefined;
}

/* ------------------- TA'QIQLANGAN SO'ZLAR + SPAM ------------------- */

type RulesBox = { words: string[]; links: string[]; at: number };
const gRules = globalThis as typeof globalThis & { __g50rules?: RulesBox };

async function moderationRules(): Promise<{ words: string[]; links: string[] }> {
  const box = gRules.__g50rules;
  if (box && Date.now() - box.at < 60_000) return box;
  const words: string[] = [];
  const links: string[] = [];
  try {
    const rows = (await pool.execute("select kind, value from moderation_rules limit 1000")) as unknown as Row[];
    for (const row of rows ?? []) {
      const value = String(row.value ?? "").toLowerCase();
      if (!value) continue;
      if (String(row.kind) === "soz") words.push(value);
      else links.push(value);
    }
  } catch {
    /* jadval bo'lmasa */
  }
  gRules.__g50rules = { words, links, at: Date.now() };
  return gRules.__g50rules;
}

export type ModerationResult = { blocked: boolean; reason: string };

/**
 * Xabar yuborishdan oldin: ta'qiqlangan so'z/havola + spam (bir xil matn limiti).
 * Buzilish bo'lsa avtomatik shikoyat yoziladi va xabar RAD etiladi.
 */
export async function checkMessageModeration(userId: number, chatId: number, body: string): Promise<ModerationResult> {
  const text = body.toLowerCase();
  if (text) {
    const { words, links } = await moderationRules();
    const word = words.find((w) => text.includes(w));
    if (word) {
      await autoReport(userId, `Ta'qiqlangan so'z: "${word}"`, `chat:${chatId}`);
      return { blocked: true, reason: `Xabar ta'qiqlangan so'zni o'z ichiga oladi` };
    }
    const link = links.find((l) => text.includes(l));
    if (link) {
      await autoReport(userId, `Ta'qiqlangan havola: "${link}"`, `chat:${chatId}`);
      return { blocked: true, reason: `Xabar ta'qiqlangan havolani o'z ichiga oladi` };
    }
  }

  const cfg = await appConfig();
  const limit = Math.max(1, Number(cfg.spam_same_text_limit ?? "5") || 5);
  if (text.length >= 8) {
    try {
      const rows = (await pool.execute(
        `select count(*) c from messages where sender_id = ? and body = ? and created_at > date_sub(now(3), interval 10 minute)`,
        [userId, body],
      )) as unknown as Row[];
      const count = num(rows?.[0]?.c);
      if (count >= limit) {
        await autoReport(userId, `Spam: bir xil xabar 10 daqiqada ${count} marta`, `chat:${chatId}`);
        return { blocked: true, reason: "Spam himoyasi: bir xil xabarni qayta-qayta yubormang" };
      }
    } catch {
      /* spam tekshiruvi o'tmasa xabar o'tadi */
    }
  }
  return { blocked: false, reason: "" };
}

async function autoReport(targetUserId: number, reason: string, context: string): Promise<void> {
  try {
    await pool.execute(
      `insert into reports (reporter_id, target_type, target_id, reason, details, status) values (null, 'user', ?, ?, ?, 'yangi')`,
      [targetUserId, reason.slice(0, 280), context.slice(0, 500)],
    );
  } catch {
    /* ignore */
  }
}

/* ------------------- OMMVIY XABAR (broadcast) ------------------- */

export type BroadcastRow = { id: number; title: string; body: string; createdAt: string };

/** Foydalanuvchiga ko'rinadigan ommaviy xabarlar (auditoriya + yetkazish yozuvi). */
export async function broadcastsForUser(userId: number, userCreatedAt: Date, isPremium: boolean): Promise<BroadcastRow[]> {
  try {
    const rows = (await pool.execute(
      `select id, title, body, audience, unix_timestamp(created_at) ts from broadcasts
       where (expires_at is null or expires_at > now(3)) and created_at > date_sub(now(3), interval 14 day)
       order by id desc limit 10`,
    )) as unknown as Row[];
    const createdSec = Math.floor(new Date(userCreatedAt).getTime() / 1000);
    const sevenDaysSec = Math.floor(Date.now() / 1000) - 7 * 86_400;
    return (rows ?? [])
      .filter((row) => {
        const audience = String(row.audience ?? "hamma");
        if (audience === "premium") return isPremium;
        if (audience === "yangi") return createdSec >= sevenDaysSec;
        return true;
      })
      .map((row) => ({ id: num(row.id), title: String(row.title ?? ""), body: String(row.body ?? ""), createdAt: String(row.ts ?? "") }));
  } catch {
    return [];
  }
}

/** Yetkazishni belgilash (delivery count uchun). */
export async function recordBroadcastDelivery(userId: number, broadcastIds: number[]): Promise<void> {
  for (const id of broadcastIds) {
    try {
      await pool.execute("insert ignore into broadcast_deliveries (broadcast_id, user_id) values (?, ?)", [id, userId]);
    } catch {
      /* ignore */
    }
  }
}

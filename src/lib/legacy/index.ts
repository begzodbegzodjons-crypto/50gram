/**
 * TASK 7 (perf/system-wide-speed-fix): legacy modulining ARZON darchasi.
 *
 * Oldin: `@/lib/legacy` to'g'ridan-to'g'ri butun generatorni (1000+ foydalanuvchi,
 * xabarlar, postlar massivlari) normal request path'ga, landing/login/register/
 * auth route'larining bundle'iga tortib kirardi.
 *
 * Endi: shu faylda faqat 1 ta keshlangan probe bor. Og'ir migrator
 * (`./importer.ts`) FAQAT bazada ma'lumot bo'lmaganda dynamic import bilan
 * yuklanadi — production bundle'ga legacy generator massivlari kirmaydi,
 * ilova ishga tushish tezligi ta'sir qilmaydi.
 */
import { sql } from "drizzle-orm";
import { db } from "@/db";

export const LEGACY_SOURCE = process.env.LEGACY_SOURCE ?? "tidb://gram50-legacy/v1";

export type LegacyReport = {
  imported: boolean;
  source: string;
  users: number;
  chats: number;
  messages: number;
  posts: number;
  follows: number;
  sealedBlocks: number;
  ms: number;
};

export type LegacyStats = { users: number; migrated: number; chats: number; messages: number; posts: number; follows: number };

/** Bir isolate uchun "ma'lumot allaqachon bor" belgisi — qayta probe QILMAYDI. */
let seededChecked = false;
let lastReport: LegacyReport | null = null;

export async function legacyStats(): Promise<LegacyStats> {
  const [row] = await db
    .select({
      users: sql<number>`(select count(*) from ng_users)`,
      migrated: sql<number>`(select count(*) from ng_users where migrated = true)`,
      chats: sql<number>`(select count(*) from ng_chats)`,
      messages: sql<number>`(select count(*) from ng_messages)`,
      posts: sql<number>`(select count(*) from ng_posts)`,
      follows: sql<number>`(select count(*) from follows)`,
    })
    .from(sql`(select 1) as probe`)
    .limit(1);
  return row ?? { users: 0, migrated: 0, chats: 0, messages: 0, posts: 0, follows: 0 };
}

/**
 * Idempotent gate: bazada 1000+ foydalanuvchi bor bo'lsa — birinchi tekshiruvdan
 * keyin isolate xotirasida belgilanadi va keyingi chaqiruvlar BEPUL (0 DB so'rov).
 * Bazalar bo'sh bo'lsa — og'ir migrator dynamic import bilan yuklanadi
 * (lazy modul: normal request path'da hech qachon baholanmaydi).
 */
export async function ensureLegacyImport(force = false): Promise<LegacyReport> {
  const cached = lastReport;
  if (!force && seededChecked && cached) return cached;
  const stats = await legacyStats();
  if (!force && stats.users >= 1000) {
    seededChecked = true;
    lastReport = { imported: false, source: LEGACY_SOURCE, users: stats.users, chats: stats.chats, messages: stats.messages, posts: stats.posts, follows: stats.follows, sealedBlocks: 0, ms: 0 };
    return lastReport;
  }
  if (!force && stats.users > 0) {
    seededChecked = true;
    lastReport = { imported: false, source: LEGACY_SOURCE, ...stats, sealedBlocks: 0, ms: 0 };
    return lastReport;
  }
  // Faqat bo'sh bazada: og'ir migrator (lazy chunk — bundle'ga alohida modul)
  if (seededChecked && !force) {
    lastReport = { imported: false, source: LEGACY_SOURCE, ...stats, sealedBlocks: 0, ms: 0 };
    return lastReport;
  }
  const mod = await import("./importer");
  const report = await mod.runLegacyImport(force);
  seededChecked = true;
  lastReport = report;
  return report;
}

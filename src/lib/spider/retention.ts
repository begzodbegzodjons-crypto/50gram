/**
 * Spider Mesh — saqlash klasslari va o'chirish siyosati (TASK 4).
 *
 * O'chirish faqat quyidagi shartlar MAJMUYIDA:
 *  1. siyosat o'chirishga ruxsat beradi;
 *  2. havola soni nol yoki muddati tugagan;
 *  3. legal-hold yo'q;
 *  4. tiklash shartlari bajarilgan (story recovery oynasi tugagan);
 *  5. kechiktirilgan o'chirish oynasi o'tgan (tombstone → pending-delete → R2).
 *
 * Hard-delete DARHOL qilinmaydi: avval `pending-delete` belgilanadi, so'ng
 * navbat orqali R2 va peer replikalari tozalanadi (PR 6'da mesh.* joblar).
 */

export const RETENTION_CLASSES = [
  "message", // kichik shifrlangan xabar ilovalari — havola boricha saqlanadi
  "profile", // avatar/profil media — joriy versiya saqlanadi
  "story", // story'lar — muddat + tiklash oynasidan keyin o'chadi
  "reel-hot", // mashhur/yaqin Reels — R2'da saqlanadi
  "reel-cold", // eski past-trafik Reels — mesh yordamida, siyosatga ko'ra tiklash
  "live-segment", // vaqtinchalik efir chunklari — replay muddatidan keyin
  "pinned", // foydalanuvchi aniq saqlagan — avtomatik O'CHIRILMAYDI
  "legal-hold", // moderatsiya/huquqiy — avtomatik tozalash HECH QACHON tegmaydi
] as const;

export type RetentionClass = (typeof RETENTION_CLASSES)[number];

/** Klass → (maksimal peer replika, R2 talabi) — TASK 11 jadvalining boshlanishi. */
export const RETENTION_POLICY: Record<RetentionClass, { replicationTarget: number; r2Required: boolean }> = {
  message: { replicationTarget: 0, r2Required: false },
  profile: { replicationTarget: 1, r2Required: true },
  "chat-attachment": { replicationTarget: 2, r2Required: true },
  story: { replicationTarget: 1, r2Required: true },
  "reel-hot": { replicationTarget: 2, r2Required: true },
  "reel-cold": { replicationTarget: 3, r2Required: false },
  "live-segment": { replicationTarget: 2, r2Required: true },
  pinned: { replicationTarget: 1, r2Required: true },
  "legal-hold": { replicationTarget: 0, r2Required: true },
} as Record<RetentionClass, { replicationTarget: number; r2Required: boolean }>;

/** Klass nomini obyekt turidan aniqlash (upload session'da chaqiriladi). */
export function retentionClassFor(objectType: string): RetentionClass {
  switch (objectType) {
    case "chat-attachment":
    case "message-attachment":
      return "chat-attachment" as RetentionClass;
    case "avatar":
    case "profile":
    case "profile-media":
      return "profile";
    case "story":
      return "story";
    case "reel":
    case "reel-hot":
      return "reel-hot";
    case "reel-cold":
      return "reel-cold";
    case "live-segment":
      return "live-segment";
    case "pinned":
      return "pinned";
    case "legal-hold":
      return "legal-hold";
    default:
      return "chat-attachment" as RetentionClass;
  }
}

export type DeleteGuard = {
  referenceCount: number;
  expired: boolean;
  legalHold: boolean;
  recoveryWindowPassed: boolean;
  delayedDeletionPassed: boolean;
  retentionClass: string;
};

/** Har qanday avtomatik o'chirishdan OLDIN shu tekshiruv MAJMURIY. */
export function canDelete(g: DeleteGuard): { ok: boolean; reason: string } {
  if (g.legalHold) return { ok: false, reason: "legal-hold — avtomatik o'chirish taqiqlangan" };
  if (g.retentionClass === "pinned") return { ok: false, reason: "pinned — faqat foydalanuvchi o'chira oladi" };
  if (!g.delayedDeletionPassed) return { ok: false, reason: "kechiktirilgan o'chirish oynasi hali o'tmagan" };
  if (!g.expired && g.referenceCount > 0) return { ok: false, reason: "havolalar hali mavjud" };
  if (!g.recoveryWindowPassed) return { ok: false, reason: "tiklash oynasi hali tugamagan" };
  return { ok: true, reason: "siyosat bo'yicha o'chirish mumkin" };
}

/** Byudjet bosqichlari (TASK 14): 70% ogohlantirish, 85% ixtiyoriy derivativlar to'xtaydi, 95% faqat muddati o'tganlar. */
export type BudgetStage = "ok" | "warn" | "limit" | "aggressive";

export function budgetStage(usagePercent: number, alertThresholdPercent = 70): BudgetStage {
  if (usagePercent >= 95) return "aggressive";
  if (usagePercent >= 85) return "limit";
  if (usagePercent >= alertThresholdPercent) return "warn";
  return "ok";
}

export type StorageBudgetReport = {
  measuredAt: string;
  estimatedR2Bytes: number;
  hotBudgetBytes: number;
  usagePercent: number;
  byRetentionClass: Record<string, number>;
  expiredBytes: number;
  pendingDeleteBytes: number;
  underReplicatedBytes: number;
};

export function budgetReport(params: {
  estimatedR2Bytes: number;
  hotBudgetBytes: number;
  byRetentionClass: Record<string, number>;
  expiredBytes: number;
  pendingDeleteBytes: number;
  underReplicatedBytes: number;
}): StorageBudgetReport {
  const usagePercent = params.hotBudgetBytes > 0 ? Math.round((params.estimatedR2Bytes / params.hotBudgetBytes) * 1000) / 10 : 0;
  return {
    measuredAt: new Date().toISOString(),
    ...params,
    usagePercent,
  };
}

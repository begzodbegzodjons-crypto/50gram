/**
 * Spider Mesh — feature flaglar (TASK 15).
 *
 * HAMMASI standart holatda O'CHIQ — peer storage production'ga faqat
 * bosqichli rollout (7 kunlik kuzatuv darvozalari) orqali yoqiladi.
 * Flaglar deploy talab qilmaydi — var o'zgarishi yetarli (rollback rejasi).
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";

type EnvLike = Record<string, string | undefined>;

function workerEnv(): EnvLike {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const env = (getCloudflareContext() as unknown as { env?: EnvLike } | null)?.env;
    return env ?? {};
  } catch {
    return {};
  }
}

function bool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined) return fallback;
  return /^(1|true|on)$/i.test(v.trim());
}

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export type SpiderFlags = {
  enabled: boolean;
  peerDownloadEnabled: boolean;
  peerUploadEnabled: boolean;
  reelsEnabled: boolean;
  liveReplayEnabled: boolean;
  /** 0–100: foizli rollout (0 = hech kimga yoqilmagan). */
  percentRollout: number;
  /** R2 hot-byudjet maqsadi (10 GB standart — sozlanadigan, hardcoded EMAS). */
  hotBudgetBytes: number;
  alertThresholdPercent: number;
  storyRecoveryHours: number;
  liveReplayRetentionHours: number;
  meshDefaultQuotaBytes: number;
  meshMaxQuotaBytes: number;
  peerStartupBudgetMs: number;
};

const DEFAULT_HOT_BUDGET = 10 * 1024 * 1024 * 1024; // 10 GiB — OPERATSION maqsad, cheksiz kafolat EMAS
const DEFAULT_MAX_QUOTA = 5 * 1024 * 1024 * 1024; // 5 GiB

export function spiderFlags(): SpiderFlags {
  const env = workerEnv();
  const enabled = bool(env.SPIDER_MESH_ENABLED, false);
  return {
    enabled,
    peerDownloadEnabled: enabled && bool(env.SPIDER_MESH_PEER_DOWNLOAD_ENABLED, false),
    peerUploadEnabled: enabled && bool(env.SPIDER_MESH_PEER_UPLOAD_ENABLED, false),
    reelsEnabled: enabled && bool(env.SPIDER_MESH_REELS_ENABLED, false),
    liveReplayEnabled: enabled && bool(env.SPIDER_MESH_LIVE_REPLAY_ENABLED, false),
    percentRollout: enabled ? Math.min(100, Math.floor(num(env.SPIDER_MESH_PERCENT_ROLLOUT, 0))) : 0,
    hotBudgetBytes: num(env.R2_HOT_BUDGET_BYTES, DEFAULT_HOT_BUDGET),
    alertThresholdPercent: Math.min(100, num(env.R2_ALERT_THRESHOLD_PERCENT, 70)),
    storyRecoveryHours: num(env.STORY_RECOVERY_HOURS, 72),
    liveReplayRetentionHours: num(env.LIVE_REPLAY_RETENTION_HOURS, 24),
    meshDefaultQuotaBytes: num(env.MESH_DEFAULT_QUOTA_BYTES, 512 * 1024 * 1024),
    meshMaxQuotaBytes: num(env.MESH_MAX_QUOTA_BYTES, DEFAULT_MAX_QUOTA),
    peerStartupBudgetMs: num(env.MESH_PEER_STARTUP_BUDGET_MS, 1200),
  };
}

/** Foizli rollout: barqaror hash — foydalanuvchi doim bir xil guruhga tushadi. */
export function userInRollout(userId: string, percent: number): boolean {
  if (percent <= 0) return false;
  if (percent >= 100) return true;
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return h % 100 < percent;
}

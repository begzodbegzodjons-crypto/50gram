/**
 * 50gram — Fon navbatlari (4-bosqich, TASK 8).
 * Request path'dan og'ir/optsional ishlarni Queue'ga chiqarish:
 * ledger append, bildirishnoma fanout, R2 cleanup, statistika.
 * Navbat mavjud bo'lmasa — faqat warn log, request hech qachon yiqilmaydi.
 */

export type Job =
  // TASK 1 (Spider Mesh): "ledger.append" endi FAQAT yuqori riskli audit hodisalari
  // uchun (hisobdan o'chirish, ban/unban, rol o'zgarishi, kalit bekor qilish).
  // Xabar/media/feed/reaksiya/qo'ng'iroq hot path'larida TAQIQLANADI —
  // qarang: docs/ledger-hot-path-audit.md
  | { kind: "ledger.append"; payload: Record<string, unknown> }
  | { kind: "notification.push"; userIds?: string[]; payload: Record<string, unknown> }
  | { kind: "rtc.push"; payload: { userId: string; push: Record<string, unknown>; opts?: Record<string, unknown> } }
  | { kind: "realtime.fanout"; payload: { userIds?: string[]; chatId: string; exclude?: string; event: Record<string, unknown> } }
  | { kind: "ledger.flush" }
  | { kind: "media.cleanup"; keys: string[] }
  | { kind: "media.thumbnail"; key: string; contentType: string }
  | { kind: "stats.increment"; name: string; by?: number; labels?: Record<string, string> };

import { getCloudflareContext } from "@opennextjs/cloudflare";

type QueueLike = { send(body: unknown): Promise<void> };

/** Worker env (binding'lar) — OpenNext kontekstidan. */
function workerEnv(): { JOBS?: QueueLike } | null {
  try {
    const env = (getCloudflareContext() as unknown as { env?: Record<string, unknown> } | null)?.env;
    return (env as { JOBS?: QueueLike }) ?? null;
  } catch {
    return null;
  }
}

export async function enqueueJob(job: Job): Promise<boolean> {
  const q = workerEnv()?.JOBS;
  if (!q) {
    console.warn(JSON.stringify({ level: "warn", kind: "queue_missing", job: job.kind }));
    return false;
  }
  try {
    await q.send(job);
    return true;
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", kind: "queue_send_failed", job: job.kind, error: String(e).slice(0, 120) }));
    return false;
  }
}

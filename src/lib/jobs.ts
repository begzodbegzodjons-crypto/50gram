/**
 * 50gram — Fon navbatlari (4-bosqich, TASK 8).
 * Request path'dan og'ir/optsional ishlarni Queue'ga chiqarish:
 * ledger append, bildirishnoma fanout, R2 cleanup, statistika.
 * Navbat mavjud bo'lmasa — faqat warn log, request hech qachon yiqilmaydi.
 */

export type Job =
  | { kind: "ledger.append"; payload: Record<string, unknown> }
  | { kind: "notification.push"; userIds?: string[]; payload: Record<string, unknown> }
  | { kind: "media.cleanup"; keys: string[] }
  | { kind: "media.thumbnail"; key: string; contentType: string }
  | { kind: "stats.increment"; name: string; by?: number; labels?: Record<string, string> };

import { getCloudflareContext } from "@opennextjs/cloudflare";

type QueueLike = { send(body: unknown): Promise<void> };

/** Worker env (binding'lar) — OpenNext kontekstidan. */
function workerEnv(): { JOBS?: QueueLike } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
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

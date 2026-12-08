/**
 * TASK 3 (perf/system-wide-speed-fix) — server tomondan UserHub DO'ga fanout.
 * Har bir foydalanuvchi o'z UserHub DO'siga ulangan (bir nechta qurilma bo'lishi
 * mumkin). Event'lar /api/internal/jobs (queue) yoki to'g'ridan-to'g'ri hot
 * path'lardan (typing) yuboriladi. Fanout xatosi hech qachon request'ni buzmaydi.
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";

export type RealtimeEvent =
  | { kind: "message"; chatId: string; message: Record<string, unknown>; clientMessageId?: string | null }
  | { kind: "typing"; chatId: string; userId: string; until: number }
  | { kind: "read"; chatId: string; userId: string; messageId: string | null }
  | { kind: "chat-updated"; chatId: string }
  | { kind: "call-incoming"; callId: string };

type UserHubNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(req: Request): Promise<Response> };
};

function userHub(): UserHubNamespace | null {
  try {
    const env = (getCloudflareContext() as unknown as { env?: Record<string, unknown> } | null)?.env;
    return (env?.USER_HUB as UserHubNamespace | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Bitta foydalanuvchining barcha qurilmalariga event yuboradi. */
async function sendToUser(hub: UserHubNamespace, userId: string, raw: string): Promise<void> {
  try {
    const id = hub.idFromName(userId);
    await hub.get(id).fetch(new Request("https://hub/send", { method: "POST", body: raw }));
  } catch {
    /* fanout muvaffaqiyatsiz — polling fallback baribir ishlaydi */
  }
}

/** Bir nechta foydalanuvchiga parallel fanout (await QILINMAYDI — fire-and-forget). */
export function fanoutToUsers(userIds: string[], event: RealtimeEvent): void {
  const hub = userHub();
  if (!hub) return;
  const raw = JSON.stringify(event);
  const uniq = [...new Set(userIds)].filter(Boolean).slice(0, 200);
  void Promise.allSettled(uniq.map((id) => sendToUser(hub, id, raw)));
}

/** waitUntil mavjud bo'lsa orqaga suriladi, aks holda void promise. */
export function fanoutLater(userIds: string[], event: RealtimeEvent): void {
  try {
    const ctx = getCloudflareContext() as unknown as { ctx?: { waitUntil?: (p: Promise<unknown>) => void } } | null;
    if (ctx?.ctx?.waitUntil) {
      const hub = userHub();
      if (!hub) return;
      const raw = JSON.stringify(event);
      const uniq = [...new Set(userIds)].filter(Boolean).slice(0, 200);
      ctx.ctx.waitUntil(Promise.allSettled(uniq.map((id) => sendToUser(hub, id, raw))));
      return;
    }
  } catch {
    /* kontekst yo'q */
  }
  fanoutToUsers(userIds, event);
}

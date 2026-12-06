/**
 * 50gram — Rate limit / flood nazorati (4-bosqich, TASK 9, mustahkamlangan).
 *
 * Ikki qatlam:
 *  1. Izolyat xotirasi (globalThis Map) — KV o'lganda ham ishlaydi,
 *     kunlik yozish limiti yo'q, doim mavjud.
 *  2. KV (CACHE binding) — best-effort: izolyatlar orasida hisobni yaxlitroq
 *     moslashuvchan qiladi. Xato bo'lsa — faqat log, HECH QACHON tashilmaydi.
 *
 * Hard qoida (2026-12-06 prod insidenti): free plan'da "KV put() limit exceeded
 * for the day" xatosi route'lardan 500 sifatida oqib chiqqan — yangi foydalanuvchi
 * ro'yxatdan o'tolmagan. Shu sababli rateLimit xato tashlamaydi: KV quota tugasa
 * limiter izolyat xotirasida davom etadi, request hech qachon 500 bo'lmaydi.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";

type KVLike = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
};

type MemBucket = { count: number; expiresAt: number };

const g = globalThis as typeof globalThis & {
  __g50rl?: Map<string, MemBucket>;
  __g50rlKvWarnAt?: number;
};

function memStore(): Map<string, MemBucket> {
  if (!g.__g50rl) g.__g50rl = new Map();
  return g.__g50rl;
}

/** Muddati o'tgan bucketlarni vaqti-vaqti bilan tozalash (xotira o'smasligi uchun). */
function memSweep(store: Map<string, MemBucket>, nowSec: number) {
  if ((nowSec & 63) !== 0) return; // ~har 64 soniyada bir marta
  for (const [k, b] of store) if (b.expiresAt <= nowSec) store.delete(k);
}

function cacheBinding(): KVLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const env = (getCloudflareContext() as unknown as { env?: { CACHE?: KVLike } } | null)?.env;
    return env?.CACHE ?? null;
  } catch {
    return null;
  }
}

/** KV xatosini daqiqada bir marta logga yozish (log spam'ning oldi olinadi). */
function warnKvOnce(error: unknown) {
  const now = Date.now();
  if (g.__g50rlKvWarnAt && now - g.__g50rlKvWarnAt < 60_000) return;
  g.__g50rlKvWarnAt = now;
  console.warn(
    JSON.stringify({
      level: "warn",
      kind: "rate_limit_kv_unavailable",
      error: String(error).slice(0, 120),
    }),
  );
}

export const RATE_LIMITED_MESSAGE = "Juda ko'p so'rov yuborildi. Birozdan keyin urinib ko'ring.";

export async function rateLimit(
  key: string,
  opts: { limit: number; windowSec: number },
): Promise<{ ok: boolean; remaining: number; resetSec: number }> {
  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / opts.windowSec);
  const resetSec = opts.windowSec - (now % opts.windowSec);
  const rlKey = `rl:${key}:${bucket}`;

  // 1) Izolyat xotirasi — doim ishlaydi (KV o'lsa ham flood nazorati qoladi)
  const store = memStore();
  memSweep(store, now);
  const mem = store.get(rlKey);
  const memCount = mem && mem.expiresAt > now ? mem.count : 0;

  // 2) KV best-effort — o'qish xato bo'lsa 0 deb olinadi
  let kvCount = 0;
  const kv = cacheBinding();
  if (kv) {
    try {
      const parsed = Number((await kv.get(rlKey)) ?? "0");
      kvCount = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch (e) {
      kvCount = 0;
      warnKvOnce(e);
    }
  }

  const count = Math.max(memCount, kvCount);
  if (count >= opts.limit) {
    return { ok: false, remaining: 0, resetSec };
  }

  // Limit ostida: xotiraga doim yozamiz, KV'ga best-effort (xato = faqat log)
  store.set(rlKey, { count: memCount + 1, expiresAt: (bucket + 1) * opts.windowSec });
  if (kv) {
    try {
      await kv.put(rlKey, String(count + 1), { expirationTtl: opts.windowSec + 5 });
    } catch (e) {
      warnKvOnce(e);
    }
  }
  return { ok: true, remaining: opts.limit - count - 1, resetSec };
}

/** 429 javob — bir xil Uzbek xabar + Retry-After. */
export function rateLimitedResponse(res: { resetSec: number }) {
  return Response.json(
    { ok: false, error: RATE_LIMITED_MESSAGE, code: "RATE_LIMITED" },
    { status: 429, headers: { "retry-after": String(Math.max(1, res.resetSec)) } },
  );
}

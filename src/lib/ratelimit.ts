/**
 * 50gram — Rate limit / flood nazorati (4-bosqich, TASK 9).
 * KV (CACHE binding) asosida oddiy fixed-window limiter.
 * CACHE bo'lmasa (lokal dev) — limit o'tkazib yuboriladi, request hech qachon tiqilmaydi.
 */

type KVLike = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
};

function cacheBinding(): KVLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const env = (getCloudflareContext() as unknown as { env?: { CACHE?: KVLike } } | null)?.env;
    return env?.CACHE ?? null;
  } catch {
    return null;
  }
}

import { getCloudflareContext } from "@opennextjs/cloudflare";

export const RATE_LIMITED_MESSAGE = "Juda ko'p so'rov yuborildi. Birozdan keyin urinib ko'ring.";

export async function rateLimit(
  key: string,
  opts: { limit: number; windowSec: number },
): Promise<{ ok: boolean; remaining: number; resetSec: number }> {
  const kv = cacheBinding();
  if (!kv) return { ok: true, remaining: opts.limit, resetSec: opts.windowSec };

  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / opts.windowSec);
  const k = `rl:${key}:${bucket}`;
  const current = Number((await kv.get(k)) ?? "0");
  if (current >= opts.limit) {
    return { ok: false, remaining: 0, resetSec: opts.windowSec - (now % opts.windowSec) };
  }
  await kv.put(k, String(current + 1), { expirationTtl: opts.windowSec + 5 });
  return { ok: true, remaining: opts.limit - current - 1, resetSec: opts.windowSec - (now % opts.windowSec) };
}

/** 429 javob — bir xil Uzbek xabar + Retry-After. */
export function rateLimitedResponse(res: { resetSec: number }) {
  return Response.json(
    { ok: false, error: RATE_LIMITED_MESSAGE, code: "RATE_LIMITED" },
    { status: 429, headers: { "retry-after": String(Math.max(1, res.resetSec)) } },
  );
}

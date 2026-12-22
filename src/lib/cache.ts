/**
 * EDGE KESH QATLAMI — bepul rejadagi hisoblash limitiga qarshi asosiy himoya.
 *
 * G'oya: takroriy so'rovlar UMUMAN hisoblashni boshlamasdan javob oladi.
 * Kesh qatlamlari (tezkordan sekinga):
 *   1) Brauzer keshi — javobdagi Cache-Control sarlavhasi bilan;
 *   2) Isolate xotirasi (Map) — mikrosekundda;
 *   3) PoP edge keshi (caches.default) — bir hududdagi barcha foydalanuvchilar;
 *   4) "Oxirgi yaxshi javob" (stale) — bazada vaqtinchalik xatolik bo'lsa ham
 *      foydalanuvchi ESKI natijani ko'radi, hech qachon "uzilib qolmaydi".
 *
 * XAVFSIZLIK: kalitlar har doim foydalanuvchi doirasida (u=<id>) tuziladi —
 * bir foydalanuvchining javobi boshqa foydalanuvchiga berilmaydi.
 */

type MemEntry = { response: Response; expires: number };

const memCache = new Map<string, MemEntry>();
const staleCache = new Map<string, MemEntry>();
const MEM_MAX = 200;
const STALE_TTL_MS = 10 * 60_000;

function edgeStore(): Cache | null {
  try {
    const c = (globalThis as typeof globalThis & { caches?: { default?: Cache } }).caches;
    return c?.default ?? null;
  } catch {
    return null;
  }
}

/** Javob yuborilgach fon ishini xavfsiz bajarish (Workers waitUntil). */
async function background(promise: Promise<unknown>): Promise<void> {
  try {
    const mod = (await import("@opennextjs/cloudflare")) as unknown as {
      getCloudflareContext?: () => { ctx?: { waitUntil?: (p: Promise<unknown>) => void } };
    };
    const ctx = mod.getCloudflareContext?.().ctx;
    if (ctx?.waitUntil) {
      ctx.waitUntil(promise);
      return;
    }
  } catch {
    /* Workers konteksti yo'q (lokal dev) — oddiy promise */
  }
  void promise;
}

function trimMap(map: Map<string, MemEntry>, max: number): void {
  while (map.size > max) {
    const first = map.keys().next();
    if (first.done) break;
    map.delete(first.value);
  }
}

/** Keshdan javob (yoki null). Hit bo'lsa hisoblash va DB umuman ishga tushmaydi. */
export async function cacheGet(key: string): Promise<Response | null> {
  const mem = memCache.get(key);
  if (mem && mem.expires > Date.now()) {
    try {
      return mem.response.clone();
    } catch {
      memCache.delete(key);
    }
  }
  const edge = edgeStore();
  if (edge) {
    try {
      const hit = await edge.match(key, { ignoreMethod: true });
      if (hit) return hit;
    } catch {
      /* edge kesh xatosi — o'tkazib yuboriladi */
    }
  }
  return null;
}

/** Javobni keshga qo'yish (memory + edge). Faqat 200 javoblar keshlanadi. */
export async function cachePut(key: string, response: Response, ttlSeconds: number): Promise<void> {
  if (!response.ok) return;
  try {
    memCache.set(key, { response: response.clone(), expires: Date.now() + ttlSeconds * 1000 });
    trimMap(memCache, MEM_MAX);
  } catch {
    /* ignore */
  }

  const edge = edgeStore();
  if (!edge) return;
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", `public, max-age=${Math.max(1, Math.floor(ttlSeconds))}`);
  headers.set("X-50-Kesh", "edge");
  const copy = new Response(response.clone().body, { status: response.status, headers });
  await background(edge.put(key, copy).catch(() => undefined));
}

/** Oxirgi yaxshi javobni saqlash — bazadagi vaqtinchalik xatoliklarda qaytarma manba. */
export function staleKeep(key: string, response: Response): void {
  try {
    staleCache.set(key, { response: response.clone(), expires: Date.now() + STALE_TTL_MS });
    trimMap(staleCache, MEM_MAX);
  } catch {
    /* ignore */
  }
}

/** Oxirgi yaxshi javob (10 daqiqa ichida bo'lsa). */
export function staleGet(key: string): Response | null {
  const entry = staleCache.get(key);
  if (!entry || entry.expires <= Date.now()) return null;
  try {
    return entry.response.clone();
  } catch {
    staleCache.delete(key);
    return null;
  }
}

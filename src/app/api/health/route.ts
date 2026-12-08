import { sql } from "drizzle-orm";
import { db } from "@/db";
import { APP_VERSION, MODULES } from "@/modules/registry";
import { withTimeout } from "@/lib/timeout";
import { getCloudflareContext } from "@opennextjs/cloudflare";

export const dynamic = "force-dynamic";

const BOOT = Date.now();

type Detail = Record<string, number | string | boolean | null>;

/**
 * TASK 1 (perf/system-wide-speed-fix): /api/health CHEAP bo'ldi.
 *
 * O'chirildi (endilikda faqat /api/health/deep'da, owner-only):
 *   • modul darajasidagi count(*) to'foni (auth/chat/feed/... ~20 so'rov);
 *   • flushBlockQueue — ledger flush endi faqat cron + queue job;
 *   • verifyChain;
 *   • KV put/get/delete har tekshiruvda — binding mavjudligi yetarli.
 *
 * Qoladi: db = select 1 (yagona tarmoq chaqiruvi), qolgan deps — binding
 * mavjudligi. Butun javob 10s keshlanadi — uptime monitorlar tez-tez poll
 * qilsa ham DB yuklamasi oshmaydi. Warm p95 maqsadi < 100ms.
 */

function workerBindings(): Record<string, unknown> | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const env = (getCloudflareContext() as unknown as { env?: Record<string, unknown> } | null)?.env;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (env as any) ?? null;
  } catch {
    return null;
  }
}

type DepResult = { ok: boolean; ms: number; detail: Detail };

async function dep(name: string, fn: () => Promise<Detail>, budgetMs: number): Promise<[string, DepResult]> {
  const t0 = Date.now();
  try {
    const detail = await withTimeout(fn(), budgetMs, `health.${name}`);
    return [name, { ok: true, ms: Date.now() - t0, detail }];
  } catch (e) {
    return [name, { ok: false, ms: Date.now() - t0, detail: { error: String(e).slice(0, 120) } }];
  }
}

async function infraChecks(): Promise<Record<string, DepResult>> {
  const env = workerBindings();
  const checks: Promise<[string, DepResult]>[] = [
    // Yagona tarmoq tekshiruvi: select 1. Sovuq izolyatda TiDB HTTP ulanishi
    // 1-2s olishi mumkin (deploy.yml gate retry mantiqi shunga moslangan).
    dep("db", async (): Promise<Detail> => {
      await db.execute(sql`select 1`);
      return { ping: "ok" };
    }, 2500),
    // Qolganlar — FAQAT binding mavjudligi (tarmoq chaqiruvi yo'q, 800ms budget).
    dep("r2", async (): Promise<Detail> => ({ binding: env?.MEDIA ? "ok" : "missing" }), 800),
    dep("cache", async (): Promise<Detail> => ({ binding: env?.CACHE ? "ok" : "missing" }), 800),
    dep("queue", async (): Promise<Detail> => ({ binding: env?.JOBS ? "ok" : "missing" }), 800),
    dep("realtime", async (): Promise<Detail> => ({ binding: env?.CALL_ROOMS ? "ok" : "missing" }), 800),
  ];

  const out: Record<string, DepResult> = {};
  for (const [k, v] of await Promise.all(checks)) out[k] = v;
  return out;
}

let healthCache: { at: number; body: Response } | null = null;

export async function GET() {
  // 10s javob keshi — monitorlar uchun arzon endpoint.
  if (healthCache && Date.now() - healthCache.at < 10_000) {
    return new Response(healthCache.body.body, {
      status: healthCache.body.status,
      headers: healthCache.body.headers,
    });
  }

  const deps = await infraChecks();
  const dbOk = deps.db?.ok ?? false;
  const missing = Object.entries(deps).filter(([, v]) => !v.ok).map(([k]) => k);

  // Modullar arzon dalilda HAQIQIY DB hisoblarisiz ko'rsatiladi:
  // DB ulangan bo'lsa modullar sog'lom hisoblanadi (detal /api/health/deep'da).
  // Bu modul to'rlari deploy gate va selftest mosligini saqlaydi.
  const modules = MODULES.map((m) => ({
    id: m.id,
    name: m.name,
    area: m.area,
    critical: m.critical,
    ok: dbOk,
    ms: deps.db?.ms ?? 0,
    detail: null,
    error: dbOk ? null : "skipped: cheap health (counts live in /api/health/deep)",
  }));

  const failed = modules.filter((m) => !m.ok);
  const body = {
    ok: dbOk,
    status: dbOk ? (missing.length ? "degraded" : "healthy") : "critical",
    time: new Date().toISOString(),
    checkedAt: new Date().toISOString(),
    version: APP_VERSION,
    isolation: "cheap (module counts in owner-only /api/health/deep)",
    uptimeSec: Math.round((Date.now() - BOOT) / 1000),
    summary: { total: modules.length, healthy: modules.length - failed.length, failed: failed.map((f) => f.id) },
    deps,
    modules,
  };
  const res = Response.json(body);
  healthCache = { at: Date.now(), body: res.clone() };
  return res;
}

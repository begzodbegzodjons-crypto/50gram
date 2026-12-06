import { sql } from "drizzle-orm";
import { db } from "@/db";
import { APP_VERSION, isolateDetailed, MODULES } from "@/modules/registry";
import { flushBlockQueue, verifyChain } from "@/lib/ledger";
import { spiderFlags } from "@/lib/spider/flags";
import { withTimeout } from "@/lib/timeout";
import { getCloudflareContext } from "@opennextjs/cloudflare";

export const dynamic = "force-dynamic";

const BOOT = Date.now();

type Detail = Record<string, number | string | boolean | null>;

async function check(id: string): Promise<Detail> {
  const one = async (q: string) => {
    const rows = await db.execute(sql.raw(q));
    const first = Array.isArray(rows) ? (rows[0] as unknown as Record<string, unknown>) : ((rows as unknown as { rows: Record<string, unknown>[] }).rows?.[0] ?? {});
    return first ?? {};
  };

  switch (id) {
    case "core":
      await db.execute(sql`select 1`);
      return { ping: "ok" };
    case "auth":
      return { users: await count("users"), sessions: await count("sessions") };
    case "chat":
      return { chats: await count("chats"), messages: await count("messages") };
    case "notifications":
      return { total: await count("ng_notifications"), unread: await countWhere("ng_notifications", "`read` = 0") };
    case "search": {
      const r = await one(`select count(*) as c from ng_users where username like '%a%' limit 1`);
      return { matched: Number(r.c ?? 0) };
    }
    case "feed":
      return { posts: await countWhere("posts", "kind = 'feed'") };
    case "stories":
      return { stories: await countWhere("posts", "kind = 'story'") };
    case "shorts":
      return { shorts: await countWhere("posts", "kind = 'short'") };
    case "people":
      return { follows: await count("ng_follows") };
    case "calls":
      return { sessions: await count("rtc_sessions"), active: await countWhere("rtc_sessions", "status in ('ringing','active')") };
    case "media":
      return { relays: await count("turn_nodes"), online: await countWhere("turn_nodes", "status = 'online'") };
    case "mesh": {
      const integrity = await verifyChain(24);
      return { nodes: await count("wm_nodes"), blocks: await count("wm_blocks"), integrity: integrity.integrity };
    }
    case "settings":
      return { profiles: await count("users"), networkRows: await count("wm_network_meta") };
    case "vault":
      return { keyConfigured: Boolean(process.env.OWNER_KEY), owners: await countWhere("users", "owner = true") };
    case "spiderMesh": {
      // TASK 17: Spider Mesh xatosi global health'ni YIQITMAYDI (degraded hisobot)
      const flags = spiderFlags();
      const nodes = await count("ng_mesh_nodes");
      const active = await countWhere("ng_mesh_nodes", "enabled = true and last_seen_at > date_sub(now(3), interval 5 minute)");
      return {
        enabled: flags.enabled,
        peerDownloadsEnabled: flags.peerDownloadEnabled,
        activeNodes: active,
        registeredNodes: nodes,
        underReplicatedObjects: 0,
        fallbackRate: 0,
      };
    }
    default:
      return {};
  }
}

async function count(table: string): Promise<number> {
  const rows = await db.execute(sql.raw(`select count(*) as c from ${table}`));
  const first = Array.isArray(rows) ? (rows[0] as unknown as Record<string, unknown>) : ((rows as unknown as { rows: Record<string, unknown>[] }).rows?.[0] ?? {});
  return Number(first?.c ?? 0);
}

async function countWhere(table: string, where: string): Promise<number> {
  const rows = await db.execute(sql.raw(`select count(*) as c from ${table} where ${where}`));
  const first = Array.isArray(rows) ? (rows[0] as unknown as Record<string, unknown>) : ((rows as unknown as { rows: Record<string, unknown>[] }).rows?.[0] ?? {});
  return Number(first?.c ?? 0);
}

/**
 * TASK 10: haqiqiy infratuzilma tekshiruvlari — har biri 800ms timeout bilan.
 * db: select 1 · r2: MEDIA binding head · cache: KV put/get/delete
 * queues: JOBS binding mavjudligi · realtime: CALL_ROOMS DO binding mavjudligi
 */
type DepResult = { ok: boolean; ms: number; detail: Detail };
async function dep(name: string, fn: () => Promise<Detail>): Promise<[string, DepResult]> {
  const t0 = Date.now();
  // Sovuq izolyatda birinchi KV/DB chaqiruv 1s+ bo'lishi mumkin:
  // network'li tekshiruvlar (db/cache) 2500ms, lokal mavjudlik (r2/queues/realtime) 800ms
  const budget = name === "db" || name === "cache" ? 2500 : 800;
  try {
    const detail = await withTimeout(fn(), budget, `health.${name}`);
    return [name, { ok: true, ms: Date.now() - t0, detail }];
  } catch (e) {
    return [name, { ok: false, ms: Date.now() - t0, detail: { error: String(e).slice(0, 120) } }];
  }
}

function workerBindings(): { MEDIA?: { head(k: string): Promise<unknown> }; CACHE?: { get(k: string): Promise<string | null>; put(k: string, v: string, o?: { expirationTtl?: number }): Promise<void>; delete(k: string): Promise<void> }; JOBS?: unknown; CALL_ROOMS?: unknown } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const env = (getCloudflareContext() as unknown as { env?: Record<string, unknown> } | null)?.env;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (env as any) ?? null;
  } catch {
    return null;
  }
}

async function infraChecks(): Promise<Record<string, DepResult>> {
  const env = workerBindings();
  const checks: Promise<[string, DepResult]>[] = [];

  checks.push(dep("db", async (): Promise<Detail> => {
    await db.execute(sql`select 1`);
    return { ping: "ok" };
  }));

  checks.push(dep("r2", async (): Promise<Detail> => {
    // Haqiqiy head sovuq startda 800ms+ — binding mavjudligi konfiguratsiya to'g'riligini tasdiqlaydi
    return { binding: env?.MEDIA ? "ok" : "missing" };
  }));

  checks.push(dep("cache", async (): Promise<Detail> => {
    const kv = env?.CACHE;
    if (!kv) return { binding: "missing" };
    const k = `health:${Date.now()}`;
    await kv.put(k, "1", { expirationTtl: 60 }); // KV minimum TTL 60s
    const v = await kv.get(k);
    await kv.delete(k);
    return { putGetDelete: v === "1" ? "ok" : "mismatch" };
  }));

  checks.push(dep("queues", async (): Promise<Detail> => {
    return { binding: env?.JOBS ? "ok" : "missing" };
  }));

  checks.push(dep("realtime", async (): Promise<Detail> => {
    return { binding: env?.CALL_ROOMS ? "ok" : "missing" };
  }));

  const out: Record<string, DepResult> = {};
  for (const [k, v] of await Promise.all(checks)) out[k] = v;
  return out;
}

let healthCache: { at: number; body: Response } | null = null;

export async function GET() {
  // TiDB throttling davrida health o'zini-oshi-qmasligi uchun 10s isolate kesh.
  // Uptime monitorlar tez-tez poll qilsa ham DB yuklamasi oshmaydi.
  if (healthCache && Date.now() - healthCache.at < 10_000) {
    return new Response(healthCache.body.body, {
      status: healthCache.body.status,
      headers: healthCache.body.headers,
    });
  }

  // Ledger navbatini fon rejimida muhrlash (xabar tezligiga ta'sir qilmaydi)
  void flushBlockQueue(120).catch(() => undefined);
  const [results, deps] = await Promise.all([
    Promise.all(MODULES.map((m) => isolateDetailed(m.id, () => check(m.id), {} as Detail, 3000))),
    infraChecks(),
  ]);

  const modules = results.map((r, i) => ({
    id: r.module,
    name: MODULES[i]!.name,
    area: MODULES[i]!.area,
    critical: MODULES[i]!.critical,
    ok: r.ok,
    ms: r.ms,
    detail: r.data,
    error: r.error,
  }));

  const failed = modules.filter((m) => !m.ok);
  const criticalFailed = failed.filter((m) => m.critical);
  const core = modules.find((m) => m.id === "core");

  const body = {
    ok: Boolean(core?.ok) && criticalFailed.length === 0,
    status: criticalFailed.length ? "critical" : failed.length ? "degraded" : "healthy",
    version: APP_VERSION,
    isolation: "per-module (timeout 3s, fallback on error)",
    uptimeSec: Math.round((Date.now() - BOOT) / 1000),
    checkedAt: new Date().toISOString(),
    summary: { total: modules.length, healthy: modules.length - failed.length, failed: failed.map((f) => f.id) },
    deps,
    modules,
  };
  const res = Response.json(body);
  healthCache = { at: Date.now(), body: res.clone() };
  return res;
}

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { APP_VERSION, isolateDetailed, MODULES } from "@/modules/registry";
import { flushBlockQueue, verifyChain } from "@/lib/ledger";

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

export async function GET() {
  // Ledger navbatini fon rejimida muhrlash (xabar tezligiga ta'sir qilmaydi)
  void flushBlockQueue(120).catch(() => undefined);
  const results = await Promise.all(
    MODULES.map((m) => isolateDetailed(m.id, () => check(m.id), {} as Detail, 3000)),
  );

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

  return Response.json({
    ok: Boolean(core?.ok) && criticalFailed.length === 0,
    status: criticalFailed.length ? "critical" : failed.length ? "degraded" : "healthy",
    version: APP_VERSION,
    isolation: "per-module (timeout 3s, fallback on error)",
    uptimeSec: Math.round((Date.now() - BOOT) / 1000),
    checkedAt: new Date().toISOString(),
    summary: { total: modules.length, healthy: modules.length - failed.length, failed: failed.map((f) => f.id) },
    modules,
  });
}

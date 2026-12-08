import { sql } from "drizzle-orm";
import { db } from "@/db";
import { APP_VERSION, isolateDetailed, MODULES } from "@/modules/registry";
import { verifyChain } from "@/lib/ledger";
import { spiderFlags } from "@/lib/spider/flags";
import { requireUser } from "@/lib/auth";
import { isOwner } from "@/lib/vault";

export const dynamic = "force-dynamic";

const BOOT = Date.now();

type Detail = Record<string, number | string | boolean | null>;

/**
 * TASK 1 (perf): /api/health/deep — OWNER-ONLY chuqur salomatlik tekshiruvi.
 *
 * Bu yerda public health'dan ko'chirilgan og'ir ishlar:
 *   • modul darajasidagi count(*) to'liq detallari;
 *   • verifyChain (ledger zanjiri yaxlitligi, 60s kesh).
 * Public uptime monitorlar SHU endpointga urilmaydi — faqat /api/health.
 *
 * Auth: `x-owner-key: <OWNER_KEY>` sarlavhasi YOKI owner sessiyasi
 * (users.owner=true yoki OWNER_USERNAMES). 60s isolate kesh.
 */

async function ownerOk(req: Request): Promise<boolean> {
  const key = process.env.OWNER_KEY ?? "";
  const given = req.headers.get("x-owner-key") ?? "";
  if (key && given && key === given) return true;
  try {
    const user = await requireUser();
    return isOwner({ id: user.id, username: user.username, owner: Boolean((user as unknown as { owner?: boolean }).owner) });
  } catch {
    return false;
  }
}

function rowsFirst(raw: unknown): Record<string, unknown> {
  const x = raw as unknown;
  const first = Array.isArray(x)
    ? (x[0] as unknown as Record<string, unknown>)
    : ((x as unknown as { rows?: Record<string, unknown>[] }).rows?.[0] ?? {});
  return first ?? {};
}

async function count(table: string): Promise<number> {
  const rows = await db.execute(sql.raw(`select count(*) as c from ${table}`));
  return Number(rowsFirst(rows)?.c ?? 0);
}

async function countWhere(table: string, where: string): Promise<number> {
  const rows = await db.execute(sql.raw(`select count(*) as c from ${table} where ${where}`));
  return Number(rowsFirst(rows)?.c ?? 0);
}

async function check(id: string): Promise<Detail> {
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
      const r = rowsFirst(await db.execute(sql.raw(`select count(*) as c from ng_users where username like '%a%' limit 1`)));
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

let deepCache: { at: number; body: Response } | null = null;

export async function GET(req: Request) {
  if (!(await ownerOk(req))) {
    return Response.json({ error: "forbidden — owner-only (x-owner-key yoki owner sessiya)" }, { status: 403 });
  }

  // 60s kesh — owner tez-tez urinsa ham count to'foni har safar ishlamaydi.
  if (deepCache && Date.now() - deepCache.at < 60_000) {
    return new Response(deepCache.body.body, {
      status: deepCache.body.status,
      headers: deepCache.body.headers,
    });
  }

  const results = await Promise.all(MODULES.map((m) => isolateDetailed(m.id, () => check(m.id), {} as Detail, 3000)));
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
  const core = modules.find((m) => m.id === "core");
  const body = {
    ok: Boolean(core?.ok) && failed.length === 0,
    status: failed.length ? "degraded" : "healthy",
    version: APP_VERSION,
    uptimeSec: Math.round((Date.now() - BOOT) / 1000),
    checkedAt: new Date().toISOString(),
    summary: { total: modules.length, healthy: modules.length - failed.length, failed: failed.map((f) => f.id) },
    modules,
  };
  const res = Response.json(body);
  deepCache = { at: Date.now(), body: res.clone() };
  return res;
}

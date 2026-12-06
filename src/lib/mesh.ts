import { eq, sql } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { networkMeta, nodes, users } from "@/db/schema";
import { sha256 } from "@/lib/crypto";
import { relayRole } from "@/lib/rtc";

const REGIONS = [
  { city: "Toshkent", region: "Central Asia", country: "UZ", provider: "cloudflare" },
  { city: "Samarqand", region: "Central Asia", country: "UZ", provider: "tidb" },
  { city: "Buxoro", region: "Central Asia", country: "UZ", provider: "cloudflare" },
  { city: "Nukus", region: "Karakalpakstan", country: "UZ", provider: "github" },
  { city: "Farg'ona", region: "Fergana Valley", country: "UZ", provider: "cloudflare" },
  { city: "Urganch", region: "Khorezm", country: "UZ", provider: "tidb" },
  { city: "Qarshi", region: "Kashkadarya", country: "UZ", provider: "cloudflare" },
  { city: "Termiz", region: "Surkhandarya", country: "UZ", provider: "github" },
  { city: "Andijon", region: "Fergana Valley", country: "UZ", provider: "cloudflare" },
  { city: "Navoiy", region: "Navoiy", country: "UZ", provider: "tidb" },
  { city: "Olmaota", region: "Kazakhstan", country: "KZ", provider: "cloudflare" },
  { city: "Frankfurt", region: "EU-Central", country: "DE", provider: "cloudflare" },
  { city: "Singapur", region: "APAC-Southeast", country: "SG", provider: "tidb" },
  { city: "Dubay", region: "MENA", country: "AE", provider: "github" },
  { city: "Istanbul", region: "TR-West", country: "TR", provider: "cloudflare" },
  { city: "Seul", region: "APAC-North", country: "KR", provider: "tidb" },
  { city: "London", region: "EU-West", country: "GB", provider: "cloudflare" },
  { city: "Nyu-York", region: "US-East", country: "US", provider: "github" },
];

const ROLES = ["core", "relay", "edge", "storage"] as const;

export const USERS_PER_NODE = 250;
export const MIN_NODES = 8;

function goldenAngleLayout(i: number) {
  const angle = i * 2.39996323;
  const radius = 0.1 + 0.4 * Math.sqrt((i + 1) / 24);
  return {
    x: Math.min(0.94, Math.max(0.06, 0.5 + Math.cos(angle) * radius)),
    y: Math.min(0.92, Math.max(0.08, 0.5 + Math.sin(angle) * radius * 0.92)),
  };
}

export async function getMeta() {
  const rows = await db.select().from(networkMeta).where(eq(networkMeta.id, 1)).limit(1);
  if (rows[0]) return rows[0];
  const [row] = await insertReturning(networkMeta, { id: 1, simulatedUsers: 0 });
  return row!;
}

export async function realUserCount(): Promise<number> {
  const rows = await db.select({ c: sql<number>`count(*)` }).from(users);
  return rows[0]?.c ?? 0;
}

export async function networkLoad(): Promise<number> {
  const meta = await getMeta();
  const real = await realUserCount();
  return meta.simulatedUsers + real;
}

/** Foydalanuvchi ko'paygan sari to'r avtomatik kengayadi. */
export async function ensureMeshCapacity(targetUsers?: number) {
  const load = targetUsers ?? (await networkLoad());
  const desired = Math.max(MIN_NODES, Math.ceil(load / USERS_PER_NODE));
  const existing = await db.select().from(nodes).orderBy(sql`${nodes.id}`);
  const created: string[] = [];

  for (let i = existing.length; i < desired; i++) {
    const region = REGIONS[i % REGIONS.length]!;
    const idx = i + 1;
    const role = ROLES[i % ROLES.length]!;
    const id = `web-${role}-${idx.toString().padStart(2, "0")}`;
    const pos = goldenAngleLayout(i);
    const seed = parseInt(sha256(id).slice(0, 8), 16);
    await db.insert(nodes).values({
      id,
      name: `${region.city} ${role.toUpperCase()} ${idx.toString().padStart(2, "0")}`,
      region: region.region,
      city: region.city,
      country: region.country,
      provider: region.provider as "cloudflare" | "tidb" | "github",
      role,
      status: idx <= 3 ? "healthy" : "syncing",
      loadPct: 12 + (seed % 46),
      capacityUsers: role === "core" ? 5000 : role === "storage" ? 9000 : USERS_PER_NODE,
      usersServed: 0,
      shards: [`shard-${(seed % 32).toString().padStart(2, "0")}`, `shard-${(seed % 17).toString().padStart(2, "0")}`],
      latencyMs: 6 + (seed % 34),
      uptimePct: 99.9 + (seed % 9) / 100,
      x: pos.x,
      y: pos.y,
    });
    created.push(id);
  }

  // Yuklamani qayta taqsimlash
  const all = await db.select().from(nodes).orderBy(sql`${nodes.id}`);
  const usable = all.length || 1;
  const perNode = Math.ceil(load / usable);
  for (let i = 0; i < all.length; i++) {
    const node = all[i]!;
    const served = i === all.length - 1 ? Math.max(0, load - perNode * i) : Math.min(perNode, Math.max(0, load - perNode * i));
    const loadPct = node.capacityUsers > 0 ? Math.min(96, (served / node.capacityUsers) * 100) : 0;
    await db
      .update(nodes)
      .set({
        usersServed: served,
        loadPct: Math.round(loadPct * 10) / 10,
        status: loadPct > 92 ? "syncing" : "healthy",
        lastPing: new Date(),
      })
      .where(eq(nodes.id, node.id));
  }

  const meta = await getMeta();
  await db
    .update(networkMeta)
    .set({ epoch: meta.epoch + (created.length > 0 ? 1 : 0), updatedAt: new Date() })
    .where(eq(networkMeta.id, 1));

  return { desired, created, totalNodes: all.length, load };
}

export async function meshSnapshot() {
  const meta = await getMeta();
  const real = await realUserCount();
  const list = await db.select().from(nodes).orderBy(sql`${nodes.id}`);
  const byProvider = { cloudflare: 0, tidb: 0, github: 0 } as Record<string, number>;
  let totalCapacity = 0;
  let totalServed = 0;
  let avgLatency = 0;
  let avgUptime = 0;
  const shardSet = new Set<string>();

  for (const n of list) {
    byProvider[n.provider] = (byProvider[n.provider] ?? 0) + 1;
    totalCapacity += n.capacityUsers;
    totalServed += n.usersServed;
    avgLatency += n.latencyMs;
    avgUptime += n.uptimePct;
    (n.shards ?? []).forEach((s) => shardSet.add(s));
  }

  return {
    meta: { ...meta, realUsers: real, load: meta.simulatedUsers + real },
    // role: display-only tugunlar faqat vizualizatsiya — real media quvvati emas (Vault'da yorliqlanadi)
    nodes: list.map((n) => ({ ...n, mediaRole: relayRole(n.provider) })),
    summary: {
      nodeCount: list.length,
      totalCapacity,
      totalServed,
      avgLatency: list.length ? Math.round((avgLatency / list.length) * 10) / 10 : 0,
      avgUptime: list.length ? Math.round((avgUptime / list.length) * 100) / 100 : 0,
      shardCount: Math.max(shardSet.size, list.length * 3),
      byProvider,
      healthy: list.filter((n) => n.status === "healthy").length,
      syncing: list.filter((n) => n.status === "syncing").length,
    },
  };
}

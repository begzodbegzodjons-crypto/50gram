import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { chats, networkMeta, nodes, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { ledgerStats, recentBlocks, verifyChain } from "@/lib/ledger";
import { ensureMeshCapacity, meshSnapshot, networkLoad, USERS_PER_NODE } from "@/lib/mesh";
import { ensureLegacyImport } from "@/lib/legacy";
import { isOwner, publicHealth } from "@/lib/vault";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await requireUser();
  await ensureLegacyImport().catch(() => null);
  await ensureMeshCapacity().catch(() => null);

  if (!isOwner(me)) return Response.json({ public: true, health: await publicHealth() });

  const [snap, stats, integrity, recent] = await Promise.all([
    meshSnapshot(),
    ledgerStats(),
    verifyChain(300),
    recentBlocks(14),
  ]);

  const totals = await db
    .select({
      users: sql<number>`(select count(*)::int from users)`,
      messages: sql<number>`(select count(*)::int from messages)`,
      posts: sql<number>`(select count(*)::int from posts)`,
      chats: sql<number>`(select count(*)::int from chats)`,
    })
    .from(users)
    .limit(1);

  return Response.json({
    ...snap,
    ledger: { ...stats, size: Number(stats.size) },
    integrity,
    blocks: recent.map((b) => ({ ...b, sealedAt: b.sealedAt.toISOString() })),
    totals: totals[0] ?? { users: 0, messages: 0, posts: 0, chats: 0 },
    rule: `Har ${USERS_PER_NODE} foydalanuvchi → +1 tugun · har tugun 3 shard`,
  });
}

export async function POST(req: Request) {
  const me = await requireUser();
  if (!isOwner(me)) return Response.json({ error: "forbidden" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { action?: string; addUsers?: number };
  const action = body.action ?? "rebalance";

  if (action === "verify") {
    const integrity = await verifyChain(1000);
    return Response.json({ ok: true, integrity });
  }

  if (action === "scale") {
    const meta = await db.select().from(networkMeta).where(eq(networkMeta.id, 1)).limit(1);
    const add = Math.max(0, Math.min(1_000_000, Number(body.addUsers ?? 1000)));
    await db
      .update(networkMeta)
      .set({ simulatedUsers: (meta[0]?.simulatedUsers ?? 0) + add, updatedAt: new Date() })
      .where(eq(networkMeta.id, 1));
    const result = await ensureMeshCapacity();
    const snap = await meshSnapshot();
    return Response.json({ ok: true, added: add, created: result.created, snapshot: snap });
  }

  if (action === "reset") {
    await db.update(networkMeta).set({ simulatedUsers: 0 }).where(eq(networkMeta.id, 1));
    await db.delete(nodes).where(eq(nodes.status, "syncing"));
    const result = await ensureMeshCapacity();
    return Response.json({ ok: true, snapshot: await meshSnapshot(), result });
  }

  // rebalance
  const load = await networkLoad();
  const result = await ensureMeshCapacity(load);
  const all = await db.select().from(nodes);
  for (const n of all) {
    const seed = (n.id.charCodeAt(n.id.length - 1) + Date.now() / 60000) % 17;
    await db
      .update(nodes)
      .set({ latencyMs: 6 + seed * 2, loadPct: Math.min(94, n.loadPct + (seed % 5) - 2), lastPing: new Date(), status: "healthy" })
      .where(eq(nodes.id, n.id));
  }
  const snap = await meshSnapshot();
  const stats = await ledgerStats();
  const recent = await recentBlocks(14);
  return Response.json({ ok: true, snapshot: snap, ledger: { ...stats, size: Number(stats.size) }, blocks: recent, load, result });
}

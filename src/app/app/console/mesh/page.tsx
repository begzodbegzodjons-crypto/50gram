import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { ledgerStats, recentBlocks, verifyChain } from "@/lib/ledger";
import { ensureMeshCapacity, meshSnapshot } from "@/lib/mesh";
import { isOwner } from "@/lib/vault";
import { isolate } from "@/modules/registry";
import { MeshClient } from "@/components/MeshClient";

export const dynamic = "force-dynamic";

/** MAXFIY QUTI: ichki tarmoq konsoli — faqat loyiha egasi uchun. */
export default async function ConsoleMeshPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!isOwner(me)) redirect("/app/mesh");

  await isolate("mesh", () => ensureMeshCapacity(), null);

  let snap: Awaited<ReturnType<typeof meshSnapshot>>;
  let ledger: Awaited<ReturnType<typeof ledgerStats>>;
  let integrity: Awaited<ReturnType<typeof verifyChain>>;
  let blockRows: Awaited<ReturnType<typeof recentBlocks>>;
  let totals: { users: number; messages: number; posts: number; chats: number }[];

  try {
    [snap, ledger, integrity, blockRows, totals] = await Promise.all([
      meshSnapshot(),
      ledgerStats(),
      verifyChain(400),
      recentBlocks(16),
      db
        .select({
          users: sql<number>`(select count(*)::int from users)`,
          messages: sql<number>`(select count(*)::int from messages)`,
          posts: sql<number>`(select count(*)::int from posts)`,
          chats: sql<number>`(select count(*)::int from chats)`,
        })
        .from(users)
        .limit(1),
    ]);
  } catch {
    redirect("/app/mesh");
  }

  return (
    <MeshClient
      initial={{
        meta: snap.meta,
        nodes: snap.nodes.map((n) => ({
          id: n.id,
          name: n.name,
          region: n.region,
          city: n.city,
          country: n.country,
          provider: n.provider,
          role: n.role,
          status: n.status,
          loadPct: n.loadPct,
          capacityUsers: n.capacityUsers,
          usersServed: n.usersServed,
          shards: n.shards,
          latencyMs: n.latencyMs,
          uptimePct: n.uptimePct,
          x: n.x,
          y: n.y,
        })),
        summary: snap.summary,
        ledger: { ...ledger, size: Number(ledger.size) },
        integrity: { checked: integrity.checked, total: integrity.total, integrity: integrity.integrity, brokenAt: integrity.brokenAt },
        blocks: blockRows.map((b) => ({ ...b, sealedAt: b.sealedAt.toISOString() })),
        totals: totals[0] ?? { users: 0, messages: 0, posts: 0, chats: 0 },
        rule: "Har 250 foydalanuvchi → +1 tugun · har tugun 3 shard",
      }}
    />
  );
}

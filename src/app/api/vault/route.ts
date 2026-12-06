import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { publicUser, requireUser } from "@/lib/auth";
import { ledgerStats, recentBlocks, verifyChain } from "@/lib/ledger";
import { meshSnapshot } from "@/lib/mesh";
import { relaySnapshot } from "@/lib/rtc";
import { ARCHITECTURE, isOwner, requireOwnerKey } from "@/lib/vault";
import { ensureLegacyImport, legacyStats } from "@/lib/legacy";
import { bootstrapAll, bootstrapStage, type Stage } from "@/lib/tidb-bootstrap";

export const dynamic = "force-dynamic";

async function vaultPayload() {
  const [mesh, turn, ledger, integrity, blocks] = await Promise.all([
    meshSnapshot(),
    relaySnapshot(),
    ledgerStats(),
    verifyChain(400),
    recentBlocks(20),
  ]);
  return {
    owner: true,
    architecture: ARCHITECTURE,
    mesh: {
      meta: mesh.meta,
      summary: mesh.summary,
      nodes: mesh.nodes,
    },
    turn: {
      summary: turn.summary,
      relays: turn.relays,
      sessions: turn.sessions,
    },
    ledger: { ...ledger, size: Number(ledger.size) },
    integrity: { checked: integrity.checked, total: integrity.total, integrity: integrity.integrity, brokenAt: integrity.brokenAt },
    blocks: blocks.map((b) => ({ ...b, sealedAt: b.sealedAt.toISOString() })),
    legacy: await legacyStats(),
  };
}

export async function GET() {
  const me = await requireUser();
  if (!isOwner({ id: me.id, username: me.username, owner: me.owner })) {
    return Response.json({ owner: false, hint: "Bu bo'lim faqat loyiha egasi uchun. Maxfiy kalitni kiriting." });
  }
  return Response.json({ ...(await vaultPayload()), user: publicUser(me) });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { action?: string; key?: string; stage?: string };

  // BOOTSTRAP: jadvallar hali mavjud emasligi mumkin → sessiyasiz, faqat maxfiy kalit bilan
  if (body.action === "bootstrap" && typeof body.key === "string" && body.key === requireOwnerKey()) {
    const st = ["ddl", "alter", "relax", "migrate", "verify", "inspect", "all"].includes(String(body.stage)) ? String(body.stage) : "all";
    const res = await bootstrapStage(st as Stage);
    return Response.json({ ok: true, stage: st, bootstrap: res });
  }

  const me = await requireUser();

  if (body.action === "bootstrap") {
    const res = await bootstrapAll();
    return Response.json({ owner: true, bootstrap: res });
  }

  if (body.action === "import") {
    const report = await ensureLegacyImport(false);
    return Response.json({ owner: true, import: report, legacy: await legacyStats() });
  }

  if (body.action === "lock") {
    await db.update(users).set({ owner: false }).where(eq(users.id, me.id));
    return Response.json({ owner: false });
  }

  const key = String(body.key ?? "").trim();
  if (key !== requireOwnerKey()) {
    return Response.json({ error: "Kalit noto'g'ri. Bu urinish qayd etildi.", owner: false }, { status: 403 });
  }

  await db.update(users).set({ owner: true }).where(eq(users.id, me.id));

  return Response.json({ ...(await vaultPayload()), user: { ...publicUser(me), owner: true } });
}

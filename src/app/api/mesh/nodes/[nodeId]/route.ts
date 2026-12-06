/**
 * Spider Mesh — bitta tugun boshqaruvi (TASK 6).
 * PATCH: kvota/wifiOnly/chargingOnly/enabled (rozilik o'zgarishi).
 * DELETE: tarmoqdan chiqish + bu qurilmaning kaliti/replikalarini bekor qilish.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { meshNodes, meshReplicas } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { apiErrorByCode } from "@/lib/api-error";
import { enqueueJob } from "@/lib/jobs";
import { spiderFlags } from "@/lib/spider/flags";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ nodeId: string }> };
const QUOTA_CHOICES = [0, 536870912, 1073741824, 2147483648, 5368709120];

async function ownNode(nodeId: string, userId: string) {
  const rows = await db.select().from(meshNodes).where(and(eq(meshNodes.id, nodeId), eq(meshNodes.userId, userId))).limit(1);
  return rows[0] ?? null;
}

export async function PATCH(req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { nodeId } = await ctx.params;
  const node = await ownNode(nodeId, user.id);
  if (!node) return apiErrorByCode("Tugun topilmadi", "NOT_FOUND");

  const body = (await req.json().catch(() => ({}))) as {
    enabled?: boolean;
    paused?: boolean;
    quotaBytes?: number;
    wifiOnly?: boolean;
    chargingOnly?: boolean;
  };
  const patch: Partial<typeof meshNodes.$inferInsert> = {};

  if (typeof body.enabled === "boolean") {
    // Rozilik o'zgarishi: yoqilganda kvota 0 bo'lsa — dafolt kvota taklif qilinadi
    patch.enabled = body.enabled;
    if (!body.enabled) patch.disabledAt = new Date();
    else patch.disabledAt = null;
  }
  if (body.quotaBytes !== undefined) {
    const q = Number(body.quotaBytes);
    if (!QUOTA_CHOICES.includes(q) || q > spiderFlags().meshMaxQuotaBytes) {
      return apiErrorByCode("Kvota tanlovi noto'g'ri", "VALIDATION_ERROR");
    }
    patch.quotaBytes = q;
  }
  if (typeof body.wifiOnly === "boolean") patch.wifiOnly = body.wifiOnly;
  if (typeof body.chargingOnly === "boolean") patch.chargingOnly = body.chargingOnly;
  // paused — mijoz tomonda darhol ishlatiladi; serverda enabled bilan sinonim emas:
  // pause vaqtinchalik, revoke (enabled=false) doimiy.
  if (typeof body.paused === "boolean" && body.paused) patch.enabled = false;

  if (Object.keys(patch).length) {
    await db.update(meshNodes).set(patch).where(eq(meshNodes.id, nodeId));
  }
  console.info(JSON.stringify({ level: "info", domain: "spider-mesh", event: "node.updated", nodeId, userId: user.id, keys: Object.keys(patch) }));
  return Response.json({ ok: true, paused: body.paused === true ? true : false });
}

/** DELETE — tarmoqdan chiqish: kalit bekor qilinadi, replikalar olib tashlanadi. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { nodeId } = await ctx.params;
  const node = await ownNode(nodeId, user.id);
  if (!node) return apiErrorByCode("Tugun topilmadi", "NOT_FOUND");

  // Replikalar darhol o'chirilmaydi — navbat orqali (mesh.withdraw-node, PR 6'da consumer)
  await enqueueJob({ kind: "ledger.append", payload: { kind: "system", refId: nodeId, event: "mesh.node.revoked", platform: node.platform } });
  await db.update(meshReplicas).set({ state: "stale" }).where(eq(meshReplicas.nodeId, nodeId));
  await db.delete(meshNodes).where(eq(meshNodes.id, nodeId));

  console.info(JSON.stringify({ level: "info", domain: "spider-mesh", event: "node.revoked", nodeId, userId: user.id }));
  return Response.json({ ok: true, revoked: nodeId });
}

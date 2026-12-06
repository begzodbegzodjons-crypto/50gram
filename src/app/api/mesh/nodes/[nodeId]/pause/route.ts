/**
 * Spider Mesh — tugunni VAQTINCHA to'xtatish (pause).
 * Pause ≠ revoke: holat saqlanadi, faqat enabled=false; qayta ishga tushirish
 * PATCH { enabled: true } bilan. Yangi replika berilishi darhol to'xtaydi.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { meshNodes } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { apiErrorByCode } from "@/lib/api-error";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ nodeId: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { nodeId } = await ctx.params;
  const rows = await db.select().from(meshNodes).where(and(eq(meshNodes.id, nodeId), eq(meshNodes.userId, user.id))).limit(1);
  if (!rows[0]) return apiErrorByCode("Tugun topilmadi", "NOT_FOUND");

  await db.update(meshNodes).set({ enabled: false, disabledAt: new Date() }).where(eq(meshNodes.id, nodeId));
  console.info(JSON.stringify({ level: "info", domain: "spider-mesh", event: "node.paused", nodeId, userId: user.id }));
  return Response.json({ ok: true, paused: true });
}

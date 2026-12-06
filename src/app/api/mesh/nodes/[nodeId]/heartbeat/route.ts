/**
 * Spider Mesh — tugun heartbeat (60–120 s da yuboriladi).
 * TiDB yozuvi kamida 5 daqiqa interval bilan (master-prompt qoidasi):
 * yangi heartbeat'lar faqat javob qaytaradi — DB yozilmaydi.
 * PR 5'da DO ichida to'planadi (har beat TiDB'ga yozilmaydi).
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { meshNodes } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { apiErrorByCode } from "@/lib/api-error";
import { rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ nodeId: string }> };
const WRITE_INTERVAL_MS = 5 * 60 * 1000; // 5 daqiqa

export async function POST(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { nodeId } = await ctx.params;
  const rl = await rateLimit(`mesh-hb:${user.id}:${nodeId}`, { limit: 6, windowSec: 120 });
  if (!rl.ok) return Response.json({ error: "Heartbeat juda tez-tez" }, { status: 429, headers: { "retry-after": String(rl.resetSec) } });

  const rows = await db.select().from(meshNodes).where(and(eq(meshNodes.id, nodeId), eq(meshNodes.userId, user.id))).limit(1);
  const node = rows[0];
  if (!node) return apiErrorByCode("Tugun topilmadi", "NOT_FOUND");
  if (!node.enabled) return Response.json({ ok: true, nodeActive: false, reason: "paused-or-disabled" });

  const lastSeen = node.lastSeenAt ? new Date(node.lastSeenAt).getTime() : 0;
  const shouldWrite = Date.now() - lastSeen >= WRITE_INTERVAL_MS;
  if (shouldWrite) {
    await db.update(meshNodes).set({ lastSeenAt: new Date() }).where(eq(meshNodes.id, nodeId));
  }
  return Response.json({ ok: true, nodeActive: true, recorded: shouldWrite, nextWriteInMs: Math.max(0, WRITE_INTERVAL_MS - (Date.now() - lastSeen)) });
}

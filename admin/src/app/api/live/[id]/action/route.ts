import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Jonli efirni to'xtatish. */
export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const streamId = Number(id);
  let body: { op?: string; reason?: string };
  try {
    body = (await request.json()) as { op?: string; reason?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  if (String(body.op ?? "") !== "toxtatish") return fail("Noma'lum amal");
  const reason = String(body.reason ?? "").slice(0, 280);
  try {
    const stream = await prisma.liveStream.findUnique({ where: { id: streamId }, select: { id: true, chatId: true, hostId: true, status: true } });
    if (!stream) return fail("Efir topilmadi", 404);
    if (stream.status !== "jonli") return fail("Bu efir allaqachon tugagan");
    await prisma.liveStream.update({ where: { id: streamId }, data: { status: "tugadi", endedAt: new Date() } });
    await prisma.chat.update({ where: { id: stream.chatId }, data: { isLive: false, liveTitle: null } }).catch(() => undefined);
    await audit({ action: "live_toxtatish", targetType: "live", targetId: streamId, reason, details: { hostId: stream.hostId }, request });
    return ok({ done: true });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

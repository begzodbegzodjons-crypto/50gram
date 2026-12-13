import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Xabar amallari: o'chirish (deleted=true — messenger ko'rsatmaydi) yoki yuboruvchini ogohlantirish. */
export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const messageId = Number(id);
  if (!Number.isInteger(messageId)) return fail("Noto'g'ri ID");

  let body: { op?: string; reason?: string; reportId?: number };
  try {
    body = (await request.json()) as { op?: string; reason?: string; reportId?: number };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const op = String(body.op ?? "");
  const reason = String(body.reason ?? "").slice(0, 280);

  try {
    const message = await prisma.message.findUnique({ where: { id: messageId }, select: { id: true, senderId: true, chatId: true, body: true } });
    if (!message) return fail("Xabar topilmadi", 404);

    if (op === "ochirish") {
      await prisma.message.update({ where: { id: messageId }, data: { deleted: true } });
      if (body.reportId) {
        await prisma.report.update({
          where: { id: Number(body.reportId) },
          data: { status: "yechilgan", resolution: `Xabar o'chirildi${reason ? ": " + reason : ""}`, resolvedAt: new Date() },
        }).catch(() => undefined);
      }
    } else if (op === "ogohlantirish") {
      if (!message.senderId) return fail("Tizim xabariga ogohlantirish berilmaydi");
      if (!reason) return fail("REASON_REQUIRED");
      await prisma.userWarning.create({ data: { userId: message.senderId, reason: `Xabar #${messageId}: ${reason}` } });
      if (body.reportId) {
        await prisma.report.update({
          where: { id: Number(body.reportId) },
          data: { status: "yechilgan", resolution: `Yuboruvchi ogohlantirildi${reason ? ": " + reason : ""}`, resolvedAt: new Date() },
        }).catch(() => undefined);
      }
    } else {
      return fail("Noma'lum amal");
    }

    await audit({
      action: `message_${op}`,
      targetType: "message",
      targetId: messageId,
      reason,
      details: { chatId: message.chatId, senderId: message.senderId },
      request,
    });
    return ok({ done: true, op });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Apellyatsiyaga javob yoki yopish. Javob foydalanuvchining blok ekranida ko'rinadi. */
export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const appealId = Number(id);
  if (!Number.isInteger(appealId)) return fail("Noto'g'ri ID");

  let body: { op?: string; reply?: string };
  try {
    body = (await request.json()) as { op?: string; reply?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const op = String(body.op ?? "");
  const reply = String(body.reply ?? "").slice(0, 2000);

  try {
    const appeal = await prisma.appeal.findUnique({ where: { id: appealId }, select: { id: true, userId: true } });
    if (!appeal) return fail("Apellyatsiya topilmadi", 404);
    if (op === "javob") {
      if (reply.length < 2) return fail("Javob matnini kiriting");
      await prisma.appeal.update({ where: { id: appealId }, data: { reply, status: "javob", repliedAt: new Date() } });
    } else if (op === "yopish") {
      await prisma.appeal.update({ where: { id: appealId }, data: { status: "yopiq" } });
    } else {
      return fail("Noma'lum amal");
    }
    await audit({ action: `appeal_${op}`, targetType: "appeal", targetId: appealId, reason: reply.slice(0, 280), details: { userId: appeal.userId }, request });
    return ok({ done: true, op });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

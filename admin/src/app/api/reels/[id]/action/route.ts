import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Reels amallari: ko'rib chiqish (holat) va o'chirish. */
export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const reelId = Number(id);
  let body: { op?: string; reason?: string };
  try {
    body = (await request.json()) as { op?: string; reason?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const op = String(body.op ?? "");
  const reason = String(body.reason ?? "").slice(0, 280);

  try {
    const reel = await prisma.reel.findUnique({ where: { id: reelId }, select: { id: true, userId: true, caption: true } });
    if (!reel) return fail("Reels topilmadi", 404);
    if (op === "ochirish") {
      await prisma.reel.update({ where: { id: reelId }, data: { status: "ochirilgan" } });
    } else {
      return fail("Noma'lum amal");
    }
    await audit({ action: "reel_ochirish", targetType: "reel", targetId: reelId, reason, details: { authorId: reel.userId }, request });
    return ok({ done: true });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

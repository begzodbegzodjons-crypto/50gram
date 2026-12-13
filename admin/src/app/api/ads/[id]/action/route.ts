import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Reklama amallari: to'xtatish, davom ettirish, o'chirish (media bilan birga). */
export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const adId = Number(id);
  let body: { op?: string };
  try {
    body = (await request.json()) as { op?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const op = String(body.op ?? "");
  try {
    const ad = await prisma.ad.findUnique({ where: { id: adId }, select: { id: true, name: true, status: true } });
    if (!ad) return fail("Reklama topilmadi", 404);
    if (op === "toxtatish") {
      if (ad.status !== "faol") return fail("Faol emas");
      await prisma.ad.update({ where: { id: adId }, data: { status: "toxtatilgan" } });
    } else if (op === "davom") {
      if (ad.status !== "toxtatilgan") return fail("To'xtatilgan holatda emas");
      await prisma.ad.update({ where: { id: adId }, data: { status: "faol" } });
    } else if (op === "ochirish") {
      await prisma.ad.update({ where: { id: adId }, data: { status: "ochirilgan", mediaUrl: null } });
    } else {
      return fail("Noma'lum amal");
    }
    await audit({ action: `ad_${op}`, targetType: "ad", targetId: adId, details: { name: ad.name }, request });
    return ok({ done: true });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const storyId = Number(id);
  let body: { op?: string; reason?: string };
  try {
    body = (await request.json()) as { op?: string; reason?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const op = String(body.op ?? "");
  const reason = String(body.reason ?? "").slice(0, 280);
  try {
    const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, userId: true } });
    if (!story) return fail("Hikoya topilmadi", 404);
    if (op !== "ochirish") return fail("Noma'lum amal");
    await prisma.story.update({ where: { id: storyId }, data: { status: "ochirilgan" } });
    await audit({ action: "story_ochirish", targetType: "story", targetId: storyId, reason, details: { authorId: story.userId }, request });
    return ok({ done: true });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

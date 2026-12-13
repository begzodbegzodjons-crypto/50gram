import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok, qsParam } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Ta'qiqlangan so'z va havolalar (messenger xabar yuborishda tekshiradi). */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const rows = await prisma.moderationRule.findMany({ orderBy: { id: "desc" }, take: 2000 });
  return ok({
    words: rows.filter((r) => r.kind === "soz").map((r) => ({ id: r.id, value: r.value, createdAt: new Date(r.createdAt).toISOString() })),
    links: rows.filter((r) => r.kind === "havola").map((r) => ({ id: r.id, value: r.value, createdAt: new Date(r.createdAt).toISOString() })),
  });
}

export async function POST(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  let body: { kind?: string; value?: string };
  try {
    body = (await request.json()) as { kind?: string; value?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const kind = String(body.kind ?? "");
  const value = String(body.value ?? "").trim().slice(0, 300);
  if (kind !== "soz" && kind !== "havola") return fail("Turi noto'g'ri");
  if (value.length < 2) return fail("Qiymat kamida 2 belgi");
  try {
    await prisma.moderationRule.upsert({ where: { kind_value: { kind, value } }, create: { kind, value }, update: {} });
    await audit({ action: kind === "soz" ? "soz_qoshish" : "havola_qoshish", targetType: kind, targetId: value, request });
    return ok({ done: true });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

export async function DELETE(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const value = qsParam(request, "value");
  const kind = qsParam(request, "kind");
  if (!value || !kind) return fail("kind va value kerak");
  try {
    await prisma.moderationRule.deleteMany({ where: { kind, value } });
    await audit({ action: kind === "soz" ? "soz_ochirish" : "havola_ochirish", targetType: kind, targetId: value, request });
    return ok({ done: true });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

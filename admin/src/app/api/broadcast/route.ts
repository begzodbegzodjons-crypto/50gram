import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok, parsePaging, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Ommaviy xabar: tarix + yuborish. Yetkazilish soni broadcast_deliveries'dan olinadi. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  try {
    const [rows, total] = await Promise.all([
      withRetry(() => prisma.broadcast.findMany({ orderBy: { id: "desc" }, skip: offset, take: limit })),
      withRetry(() => prisma.broadcast.count()),
    ]);
    const ids = rows.map((r) => r.id);
    const deliveries = ids.length > 0 ? await prisma.broadcastDelivery.groupBy({ by: ["broadcastId"], where: { broadcastId: { in: ids } }, _count: { _all: true } }) : [];
    const dMap = new Map(deliveries.map((d) => [d.broadcastId, d._count._all]));
    const audienceTotals = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } } }),
    ]);
    return ok({
      page,
      limit,
      total,
      audienceSizes: { all: audienceTotals[0], new: audienceTotals[1] },
      rows: rows.map((b) => ({
        id: b.id,
        title: b.title,
        body: b.body,
        audience: b.audience,
        createdBy: b.createdBy,
        createdAt: new Date(b.createdAt).toISOString(),
        expiresAt: b.expiresAt ? new Date(b.expiresAt).toISOString() : null,
        delivered: dMap.get(b.id) ?? 0,
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

export async function POST(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  let body: { title?: string; body?: string; audience?: string; expiresInDays?: number };
  try {
    body = (await request.json()) as { title?: string; body?: string; audience?: string; expiresInDays?: number };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const title = String(body.title ?? "").trim().slice(0, 160);
  const text = String(body.body ?? "").trim().slice(0, 4000);
  const audience = ["hamma", "premium", "yangi"].includes(String(body.audience)) ? String(body.audience) : "hamma";
  const expiresInDays = Number(body.expiresInDays ?? 0);
  if (text.length < 2) return fail("Xabar matnini kiriting");
  try {
    const created = await prisma.broadcast.create({
      data: {
        title,
        body: text,
        audience,
        createdBy: "admin",
        expiresAt: expiresInDays > 0 ? new Date(Date.now() + Math.min(60, expiresInDays) * 86_400_000) : null,
      },
      select: { id: true },
    });
    await audit({ action: "broadcast_yuborish", targetType: "broadcast", targetId: created.id, details: { audience, title }, request });
    return ok({ done: true, id: created.id });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

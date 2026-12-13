import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** To'lovlar: ro'yxat + premium obunalar + yulduzlar balansi + umumiy tushum. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const q = qsParam(request, "q");
  const purpose = qsParam(request, "purpose");

  try {
    let userFilter: number[] | null = null;
    if (q) {
      const users = await prisma.user.findMany({
        where: { OR: [{ name: { contains: q } }, { username: { contains: q.toLowerCase() } }, { phone: { contains: q.replace(/\D/g, "") } }] },
        select: { id: true },
        take: 50,
      });
      userFilter = users.map((u) => u.id);
    }
    const where: Record<string, unknown> = {};
    if (userFilter) where.userId = { in: userFilter.length > 0 ? userFilter : [-1] };
    if (["premium", "stars", "reklama"].includes(purpose)) where.purpose = purpose;

    const [rows, total, totals] = await Promise.all([
      withRetry(() => prisma.payment.findMany({ where, orderBy: { id: "desc" }, skip: offset, take: limit })),
      withRetry(() => prisma.payment.count(where as never)),
      Promise.all([
        prisma.payment.aggregate({ where: { status: "tolangan" }, _sum: { amount: true } }),
        prisma.payment.aggregate({ where: { status: "tolangan", purpose: "stars" }, _sum: { amount: true } }),
        prisma.payment.count({ where: { purpose: "premium", status: "tolangan" } }),
        prisma.payment.count({ where: { purpose: "stars", status: "tolangan" } }),
      ]),
    ]);
    const userIds = [...new Set(rows.map((r) => r.userId).filter((v): v is number => !!v))];
    const users = userIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, username: true } }) : [];
    const uMap = new Map(users.map((u) => [u.id, u]));

    return ok({
      page,
      limit,
      total,
      totals: {
        revenue: Number(totals[0]._sum.amount ?? 0),
        starsSum: Number(totals[1]._sum.amount ?? 0),
        premiumCount: totals[2],
        starsCount: totals[3],
      },
      rows: rows.map((p) => {
        const meta = (p.meta ?? {}) as { months?: number; stars?: number; spent?: number; cancelled?: boolean };
        const months = Number(meta.months ?? 0);
        return {
          id: p.id,
          amount: Number(p.amount),
          currency: p.currency,
          method: p.method,
          purpose: p.purpose,
          status: p.status,
          createdAt: new Date(p.createdAt).toISOString(),
          user: p.userId ? (uMap.get(p.userId)?.name ?? "(o'chirilgan)") : "tizim",
          username: p.userId ? (uMap.get(p.userId)?.username ?? "—") : "—",
          subEnd: p.purpose === "premium" && months > 0 ? new Date(new Date(p.createdAt).getTime() + months * 30 * 86_400_000).toISOString() : null,
          cancelled: !!meta.cancelled,
          stars: Number(meta.stars ?? 0),
        };
      }),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

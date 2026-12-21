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

    const [rows, total, totals, recent] = await Promise.all([
      withRetry(() => prisma.payment.findMany({ where, orderBy: { id: "desc" }, skip: offset, take: limit })),
      withRetry(() => prisma.payment.count(where as never)),
      Promise.all([
        prisma.payment.aggregate({ where: { status: "tolangan" }, _sum: { amount: true } }),
        prisma.payment.aggregate({ where: { status: "tolangan", purpose: "stars" }, _sum: { amount: true } }),
        prisma.payment.count({ where: { purpose: "premium", status: "tolangan" } }),
        prisma.payment.count({ where: { purpose: "stars", status: "tolangan" } }),
      ]),
      // Oxirgi 30 kun: tushum dinamikasi uchun (JS'da guruhlanadi — TiDB bepul tarifda DATE() sekin)
      prisma.payment.findMany({
        where: { status: "tolangan", createdAt: { gte: new Date(Date.now() - 31 * 86_400_000) } },
        select: { amount: true, purpose: true, createdAt: true },
      }),
    ]);
    const userIds = [...new Set(rows.map((r) => r.userId).filter((v): v is number => !!v))];
    const users = userIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, username: true } }) : [];
    const uMap = new Map(users.map((u) => [u.id, u]));

    // Kunlik tushum qatori (Tashkent, UTC+5): 30 kun — bo'sh kunlar 0 bilan to'ldiriladi
    const dayKey = (iso: Date): string => {
      const t = new Date(iso.getTime() + 5 * 60 * 60 * 1000);
      return t.toISOString().slice(0, 10);
    };
    const buckets = new Map<string, number>();
    const byPurposeMap = new Map<string, number>();
    for (let i = 30; i >= 0; i -= 1) {
      const day = new Date(Date.now() - i * 86_400_000 + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
      buckets.set(day, 0);
    }
    for (const p of recent) {
      const key = dayKey(p.createdAt);
      if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + Number(p.amount));
      const purpose = ["premium", "stars", "reklama"].includes(p.purpose) ? p.purpose : "boshqa";
      byPurposeMap.set(purpose, (byPurposeMap.get(purpose) ?? 0) + Number(p.amount));
    }
    const series = [...buckets.entries()].map(([d, c]) => ({ d: d.slice(5), c }));
    const byPurpose = [...byPurposeMap.entries()].map(([p, v]) => ({ p, v }));
    const revenue = Number(totals[0]._sum.amount ?? 0);

    return ok({
      page,
      limit,
      total,
      totals: {
        revenue,
        starsSum: Number(totals[1]._sum.amount ?? 0),
        premiumCount: totals[2],
        starsCount: totals[3],
      },
      analytics: {
        series,
        byPurpose,
        paidTotal: revenue > 0 ? Math.round((revenue / Math.max(1, recent.length)) * 100) / 100 : 0,
        paidCount30: recent.length,
        bestDay: series.reduce((acc, cur) => (cur.c > acc.c ? cur : acc), { d: "—", c: 0 }),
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

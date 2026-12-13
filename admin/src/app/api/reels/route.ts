import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Reels ro'yxati: ko'rishlar, yoqqanliklar, shikoyatlar, muallif. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const q = qsParam(request, "q");

  try {
    const where: Record<string, unknown> = {};
    if (q) where.caption = { contains: q };
    const [rows, total] = await Promise.all([
      withRetry(() =>
        prisma.reel.findMany({
          where,
          orderBy: { id: "desc" },
          skip: offset,
          take: limit,
          select: { id: true, userId: true, caption: true, views: true, likes: true, reports: true, status: true, createdAt: true },
        }),
      ),
      withRetry(() => prisma.reel.count({ where })),
    ]);
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const authors = userIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, username: true } }) : [];
    const aMap = new Map(authors.map((a) => [a.id, a]));
    return ok({
      page,
      limit,
      total,
      rows: rows.map((r) => ({
        id: r.id,
        caption: r.caption ?? "",
        views: r.views,
        likes: r.likes,
        reports: r.reports,
        status: r.status,
        createdAt: new Date(r.createdAt).toISOString(),
        author: aMap.get(r.userId)?.name ?? "(o'chirilgan)",
        authorUsername: aMap.get(r.userId)?.username ?? "—",
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

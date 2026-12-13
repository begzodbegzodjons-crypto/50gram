import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Hikoyalar: faol / muddati o'tgan / shikoyat qilingan. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const filter = qsParam(request, "filter");
  const now = new Date();

  try {
    const where: Record<string, unknown> = {};
    if (filter === "active") where.status = "faol";
    if (filter === "expired") where.OR = [{ status: { not: "faol" } }, { expiresAt: { lt: now } }];
    if (filter === "reported") where.reports = { gte: 1 };

    const [rows, total] = await Promise.all([
      withRetry(() =>
        prisma.story.findMany({
          where,
          orderBy: { id: "desc" },
          skip: offset,
          take: limit,
          select: { id: true, userId: true, caption: true, kind: true, reports: true, status: true, expiresAt: true, createdAt: true },
        }),
      ),
      withRetry(() => prisma.story.count({ where })),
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
        kind: r.kind,
        reports: r.reports,
        status: r.status,
        expired: r.expiresAt ? new Date(r.expiresAt) < now : false,
        createdAt: new Date(r.createdAt).toISOString(),
        author: aMap.get(r.userId)?.name ?? "(o'chirilgan)",
        authorUsername: aMap.get(r.userId)?.username ?? "—",
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

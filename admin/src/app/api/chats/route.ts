import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Guruh va kanallar: qidiruv, filtrlar (katta/faol/shikoyat/yangi), sahifalash. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;

  const { page, limit, offset } = parsePaging(request);
  const q = qsParam(request, "q");
  const kind = qsParam(request, "kind"); // guruh | kanal
  const sort = qsParam(request, "sort"); // biggest | active | reported | newest

  const now = new Date();
  const d7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  try {
    let orderedIds: number[] | null = null;
    if (sort === "reported") {
      const grouped = await prisma.report.groupBy({
        by: ["targetId"],
        where: { targetType: "chat" },
        _count: { _all: true },
        orderBy: { _count: { targetId: "desc" } },
        take: 200,
      });
      orderedIds = grouped.map((g) => g.targetId);
    } else if (sort === "active" || sort === "biggest") {
      const grouped = await prisma.message.groupBy({
        by: ["chatId"],
        where: { createdAt: { gte: d7 } },
        _count: { _all: true },
        orderBy: { _count: { chatId: "desc" } },
        take: 200,
      });
      orderedIds = grouped.map((g) => g.chatId);
    }

    const where: Record<string, unknown> = {
      kind: kind === "guruh" || kind === "kanal" ? kind : { in: ["guruh", "kanal"] },
    };
    if (q) where.title = { contains: q };
    if (orderedIds) where.id = { in: orderedIds.length > 0 ? orderedIds : [-1] };

    const orderBy = sort === "newest" ? { createdAt: "desc" as const } : { id: "desc" as const };
    const [rows, total] = await Promise.all([
      withRetry(() =>
        prisma.chat.findMany({
          where,
          orderBy: orderedIds || sort !== "newest" ? undefined : orderBy,
          skip: orderedIds ? 0 : offset,
          take: orderedIds ? 200 : limit,
          select: { id: true, kind: true, title: true, username: true, emoji: true, avatarColor: true, avatarUrl: true, ownerId: true, verified: true, isLive: true, createdAt: true },
        }),
      ),
      withRetry(() => prisma.chat.count({ where })),
    ]);

    const ids = rows.map((r) => r.id);
    const [memberCounts, msgCounts, reportCounts, owners] = await Promise.all([
      ids.length > 0 ? prisma.chatMember.groupBy({ by: ["chatId"], where: { chatId: { in: ids } }, _count: { _all: true } }) : Promise.resolve([]),
      ids.length > 0
        ? prisma.message.groupBy({ by: ["chatId"], where: { chatId: { in: ids }, createdAt: { gte: d7 }, deleted: false }, _count: { _all: true } })
        : Promise.resolve([]),
      ids.length > 0 ? prisma.report.groupBy({ by: ["targetId"], where: { targetType: "chat", targetId: { in: ids } }, _count: { _all: true } }) : Promise.resolve([]),
      rows.some((r) => r.ownerId) ? prisma.user.findMany({ where: { id: { in: rows.map((r) => r.ownerId).filter((v): v is number => !!v) } }, select: { id: true, name: true } }) : Promise.resolve([]),
    ]);
    const memberMap = new Map(memberCounts.map((m) => [m.chatId, m._count._all]));
    const msgMap = new Map(msgCounts.map((m) => [m.chatId, m._count._all]));
    const reportMap = new Map(reportCounts.map((m) => [m.targetId, m._count._all]));
    const ownerMap = new Map(owners.map((o) => [o.id, o.name]));

    let list = rows.map((c) => ({
      id: c.id,
      kind: c.kind,
      title: c.title,
      username: c.username,
      emoji: c.emoji,
      avatarColor: c.avatarColor,
      avatarUrl: c.avatarUrl,
      verified: c.verified,
      isLive: c.isLive,
      createdAt: new Date(c.createdAt).toISOString(),
      ownerId: c.ownerId,
      ownerName: c.ownerId ? (ownerMap.get(c.ownerId) ?? "—") : "—",
      members: memberMap.get(c.id) ?? 0,
      msgs7: msgMap.get(c.id) ?? 0,
      reports: reportMap.get(c.id) ?? 0,
      public: !!c.username,
    }));

    if (sort === "biggest") list = list.sort((a, b) => b.members - a.members);
    else if (sort === "active") list = list.sort((a, b) => b.msgs7 - a.msgs7);
    else if (sort === "reported") list = list.sort((a, b) => b.reports - a.reports);

    const totalAll = orderedIds ? list.length : total;
    const pageList = orderedIds ? list.slice(offset, offset + limit) : list;
    return ok({ page, limit, total: totalAll, rows: pageList });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

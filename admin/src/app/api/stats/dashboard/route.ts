import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { dayStartTashkent, daysAgo, ok, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

type DayPoint = { d: string; c: number };

/** Kunlik agregat: avval xom SQL (tezkor), xatolik bo'lsa JS bucketlash. */
async function dailyCounts(table: "users" | "messages" | "calls", column: string, days: number): Promise<DayPoint[]> {
  const since = daysAgo(days);
  const sinceSql = since.toISOString().slice(0, 19).replace("T", " ");
  try {
    const rows = (await prisma.$queryRawUnsafe(
      `select date_format(${column}, '%Y-%m-%d') as d, count(*) as c from ${table} where ${column} >= '${sinceSql}' group by d order by d asc`,
    )) as unknown as Array<{ d: string; c: number | bigint }>;
    return rows.map((r) => ({ d: String(r.d), c: Number(r.c) }));
  } catch {
    // Fallback: faqat sana ustunini o'qib JS'da bucketlash
    const where = table === "calls" ? { startedAt: { gte: since } } : { createdAt: { gte: since } };
    const map = new Map<string, number>();
    if (table === "users") {
      const rows = await prisma.user.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true }, take: 50_000 });
      for (const row of rows) bucket(map, row.createdAt);
    } else if (table === "messages") {
      const rows = await prisma.message.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true }, take: 50_000 });
      for (const row of rows) bucket(map, row.createdAt);
    } else {
      const rows = await prisma.call.findMany({ where: { startedAt: { gte: since } }, select: { startedAt: true }, take: 50_000 });
      for (const row of rows) bucket(map, row.startedAt);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, c]) => ({ d, c }));
  }
}

function bucket(map: Map<string, number>, raw: Date): void {
  const tash = new Date(new Date(raw).getTime() + 5 * 60 * 60 * 1000);
  const key = tash.toISOString().slice(0, 10);
  map.set(key, (map.get(key) ?? 0) + 1);
}

async function topChats(kind: string, since: Date): Promise<Array<{ id: number; title: string; members: number; msgs: number; emoji: string }>> {
  const chatRows = await withRetry(() => prisma.chat.findMany({ where: { kind }, select: { id: true, title: true, emoji: true }, take: 5000 }));
  const ids = chatRows.map((c) => c.id);
  if (ids.length === 0) return [];
  const byChat = await prisma.message.groupBy({
    by: ["chatId"],
    where: { chatId: { in: ids }, createdAt: { gte: since }, deleted: false },
    _count: { _all: true },
    orderBy: { _count: { chatId: "desc" } },
    take: 10,
  });
  if (byChat.length === 0) return [];
  const topIds = byChat.map((b) => b.chatId);
  const memberCounts = await prisma.chatMember.groupBy({
    by: ["chatId"],
    where: { chatId: { in: topIds } },
    _count: { _all: true },
  });
  const memberMap = new Map(memberCounts.map((m) => [m.chatId, m._count._all]));
  const titleMap = new Map(chatRows.map((c) => [c.id, c]));
  return byChat.map((b) => ({
    id: b.chatId,
    title: titleMap.get(b.chatId)?.title ?? "—",
    emoji: titleMap.get(b.chatId)?.emoji ?? "💬",
    members: memberMap.get(b.chatId) ?? 0,
    msgs: b._count._all,
  }));
}

export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;

  const now = new Date();
  const today = dayStartTashkent(now);
  const d7 = daysAgo(7, now);
  const onlineSince = new Date(now.getTime() - 5 * 60_000);
  const db = prisma;

  const [
    newUsersToday,
    activeToday,
    messagesToday,
    callsToday,
    onlineNow,
    newReports,
    openAppeals,
    activeBans,
    activeAds,
    broadcastCount,
    liveNow,
    usersChart,
    messagesChart,
    topGroups,
    topChannels,
  ] = await Promise.all([
    withRetry(() => db.user.count({ where: { createdAt: { gte: today } } })),
    withRetry(() => db.user.count({ where: { lastSeenAt: { gte: today } } })),
    withRetry(() => db.message.count({ where: { createdAt: { gte: today } } })),
    withRetry(() => db.call.count({ where: { startedAt: { gte: today } } })),
    withRetry(() => db.user.count({ where: { lastSeenAt: { gte: onlineSince } } })),
    withRetry(() => db.report.count({ where: { status: "yangi" } })),
    withRetry(() => db.appeal.count({ where: { status: "ochiq" } })),
    withRetry(() =>
      db.userBan.count({ where: { active: true, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } }),
    ),
    withRetry(() => db.ad.count({ where: { status: "faol", startDate: { lte: now }, endDate: { gte: now } } })),
    withRetry(() => db.broadcast.count()),
    withRetry(() => db.liveStream.count({ where: { status: "jonli" } })),
    dailyCounts("users", "created_at", 30),
    dailyCounts("messages", "created_at", 30),
    topChats("guruh", d7),
    topChats("kanal", d7),
  ]);

  // TOP 5 eng ko'p shikoyat qilingan hisoblar
  let topReported: Array<{ userId: number; name: string; username: string; reports: number }> = [];
  try {
    const grouped = await db.report.groupBy({
      by: ["targetId"],
      where: { targetType: "user" },
      _count: { _all: true },
      orderBy: { _count: { targetId: "desc" } },
      take: 5,
    });
    const ids = grouped.map((g) => g.targetId);
    const users = ids.length > 0 ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, username: true } }) : [];
    const uMap = new Map(users.map((u) => [u.id, u]));
    topReported = grouped.map((g) => ({
      userId: g.targetId,
      name: uMap.get(g.targetId)?.name ?? "—",
      username: uMap.get(g.targetId)?.username ?? "—",
      reports: g._count._all,
    }));
  } catch {
    topReported = [];
  }

  return ok({
    today: { users: newUsersToday, active: activeToday, messages: messagesToday, calls: callsToday },
    online: onlineNow,
    queues: { reports: newReports, appeals: openAppeals, bans: activeBans },
    more: { activeAds, broadcasts: broadcastCount, liveNow },
    charts: { users: usersChart, messages: messagesChart },
    topGroups,
    topChannels,
    topReported,
  });
}

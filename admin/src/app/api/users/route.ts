import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/**
 * Foydalanuvchilar ro'yxati: qidiruv (telefon/login/ism/ID), filtrlar, sahifalash.
 * Har bir qator: asosiy ma'lumot + blok holati + shikoyat soni + oxirgi davlat.
 */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;

  const { page, limit, offset } = parsePaging(request);
  const q = qsParam(request, "q");
  const filter = qsParam(request, "filter");

  const where: Record<string, unknown> = {};
  if (q) {
    const digits = q.replace(/\D/g, "");
    const asId = Number(q);
    const OR: Array<Record<string, unknown>> = [
      { username: { contains: q.toLowerCase() } },
      { name: { contains: q } },
    ];
    if (digits.length >= 4) OR.push({ phone: { contains: digits } });
    if (Number.isInteger(asId) && asId > 0 && String(asId) === q) OR.push({ id: asId });
    where.OR = OR;
  }
  const now = new Date();
  const d7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  if (filter === "new") where.createdAt = { gte: d7 };
  if (filter === "active") where.lastSeenAt = { gte: d7 };

  if (filter === "banned" || filter === "premium" || filter === "suspicious") {
    let ids: number[] = [];
    if (filter === "banned") {
      const bans = await withRetry(() =>
        prisma.userBan.findMany({
          where: { active: true, kind: "ban", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          select: { userId: true },
          take: 10000,
        }),
      );
      ids = [...new Set(bans.map((b) => b.userId))];
    } else if (filter === "premium") {
      const pays = await withRetry(() => prisma.payment.findMany({ where: { purpose: "premium", status: "tolangan" }, select: { userId: true }, take: 10000 }));
      ids = [...new Set(pays.map((p) => p.userId).filter((v): v is number => typeof v === "number"))];
    } else {
      const grouped = await withRetry(() =>
        prisma.report.groupBy({ by: ["targetId"], where: { targetType: "user" }, _count: { _all: true }, orderBy: { _count: { targetId: "desc" } }, having: { targetId: { _count: { gte: 3 } } }, take: 10000 }),
      );
      ids = grouped.map((g) => g.targetId);
    }
    where.id = { in: ids.length > 0 ? ids : [-1] };
  }

  try {
    const [rows, total] = await Promise.all([
      withRetry(() =>
        prisma.user.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: offset,
          take: limit,
          select: { id: true, name: true, username: true, phone: true, emoji: true, avatarColor: true, avatarUrl: true, verified: true, createdAt: true, lastSeenAt: true },
        }),
      ),
      withRetry(() => prisma.user.count({ where })),
    ]);

    const ids = rows.map((r) => r.id);
    const [bans, warns, reports, ips] = await Promise.all([
      ids.length > 0
        ? prisma.userBan.findMany({
            where: { userId: { in: ids }, active: true },
            select: { userId: true, kind: true, expiresAt: true, reason: true },
          })
        : Promise.resolve([]),
      ids.length > 0 ? prisma.userWarning.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _count: { _all: true } }) : Promise.resolve([]),
      ids.length > 0 ? prisma.report.groupBy({ by: ["targetId"], where: { targetType: "user", targetId: { in: ids } }, _count: { _all: true } }) : Promise.resolve([]),
      ids.length > 0 ? prisma.userIpHistory.findMany({ where: { userId: { in: ids } }, orderBy: { id: "desc" }, take: 2000, select: { userId: true, country: true, city: true, ip: true, createdAt: true } }) : Promise.resolve([]),
    ]);

    const banMap = new Map<number, { kind: string; expiresAt: string | null; reason: string }>();
    for (const b of bans) if (!banMap.has(b.userId)) banMap.set(b.userId, { kind: b.kind, expiresAt: b.expiresAt ? new Date(b.expiresAt).toISOString() : null, reason: b.reason });
    const warnMap = new Map(warns.map((w) => [w.userId, w._count._all]));
    const reportMap = new Map(reports.map((r) => [r.targetId, r._count._all]));
    const ipMap = new Map<number, { country: string | null; city: string | null; ip: string }>();
    for (const ip of ips) if (!ipMap.has(ip.userId)) ipMap.set(ip.userId, { country: ip.country, city: ip.city, ip: ip.ip });

    return ok({
      page,
      limit,
      total,
      rows: rows.map((u) => ({
        id: u.id,
        name: u.name,
        username: u.username,
        phone: u.phone,
        emoji: u.emoji,
        avatarColor: u.avatarColor,
        avatarUrl: u.avatarUrl,
        verified: u.verified,
        createdAt: new Date(u.createdAt).toISOString(),
        lastSeenAt: new Date(u.lastSeenAt).toISOString(),
        online: new Date(u.lastSeenAt).getTime() > now.getTime() - 5 * 60_000,
        ban: banMap.get(u.id) ?? null,
        muted: bans.some((b) => b.userId === u.id && b.kind === "mute" && (!b.expiresAt || new Date(b.expiresAt) > now)),
        warnings: warnMap.get(u.id) ?? 0,
        reports: reportMap.get(u.id) ?? 0,
        lastCountry: ipMap.get(u.id)?.country ?? null,
        lastCity: ipMap.get(u.id)?.city ?? null,
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

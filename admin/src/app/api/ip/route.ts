import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam } from "@/lib/paging";

export const dynamic = "force-dynamic";

/**
 * IP markazi:
 *  ?mode=ip&q=84.54.0.1  → bir IP'dan kirgan hisoblar + geo
 *  ?mode=countries       → davlatlar bo'yicha hisoblar statistikasi
 *  (default)             → so'nggi IP faolligi jadvali
 */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const mode = qsParam(request, "mode") || "recent";
  const q = qsParam(request, "q");

  try {
    if (mode === "countries") {
      const grouped = await prisma.userIpHistory.groupBy({
        by: ["country"],
        where: { country: { not: null } },
        _count: { _all: true },
        orderBy: { _count: { country: "desc" } },
        take: 50,
      });
      // Har davlat uchun UNIQAL foydalanuvchilar sonini ham hisoblaymiz (oxirgi 5k yozuv ichida)
      const rows: Array<{ country: string; events: number }> = grouped
        .filter((g) => g.country)
        .map((g) => ({ country: String(g.country), events: g._count._all }));
      const countryUserRows = await prisma.$queryRawUnsafe(
        `select country, count(distinct user_id) users from user_ip_history where country is not null and country <> '' group by country order by users desc limit 50`,
      );
      const byCountry = (countryUserRows as Array<{ country: string; users: number | bigint }>).map((r) => ({
        country: String(r.country),
        users: Number(r.users),
        events: rows.find((x) => x.country === r.country)?.events ?? 0,
      }));
      return ok({ countries: byCountry });
    }

    if (mode === "ip") {
      const ip = q;
      if (!ip) return fail("IP ko'rsatilmagan");
      const [history, blocked] = await Promise.all([
        prisma.userIpHistory.findMany({ where: { ip }, orderBy: { id: "desc" }, take: 300 }),
        prisma.blockedIp.findUnique({ where: { ip } }),
      ]);
      const userIds = [...new Set(history.map((h) => h.userId))];
      const users = userIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, username: true, emoji: true, avatarColor: true } }) : [];
      const uMap = new Map(users.map((u) => [u.id, u]));
      const latest = history[0];
      return ok({
        ip,
        blocked: !!blocked,
        blockReason: blocked?.reason ?? null,
        geo: latest ? { country: latest.country, city: latest.city, region: latest.region, isp: latest.isp, asn: latest.asn, latitude: latest.latitude ? Number(latest.latitude) : null, longitude: latest.longitude ? Number(latest.longitude) : null } : null,
        accounts: userIds.map((uid) => ({
          userId: uid,
          name: uMap.get(uid)?.name ?? "(o'chirilgan)",
          username: uMap.get(uid)?.username ?? "—",
          emoji: uMap.get(uid)?.emoji ?? "👤",
          avatarColor: uMap.get(uid)?.avatarColor ?? "#3b82f6",
          logins: history.filter((h) => h.userId === uid).length,
          lastSeen: history.find((h) => h.userId === uid) ? new Date(history.find((h) => h.userId === uid)!.createdAt).toISOString() : null,
        })),
      });
    }

    // mode=recent — so'nggi IP faolligi (har qator: IP + foydalanuvchi)
    const { page, limit, offset } = parsePaging(request, 30);
    const [rows, total, blockedIps] = await Promise.all([
      prisma.userIpHistory.findMany({
        where: q ? { ip: { contains: q } } : {},
        orderBy: { id: "desc" },
        skip: offset,
        take: limit,
        select: { id: true, userId: true, ip: true, country: true, city: true, isp: true, device: true, createdAt: true },
      }),
      prisma.userIpHistory.count({ where: q ? { ip: { contains: q } } : {} }),
      prisma.blockedIp.findMany({ take: 5000, select: { ip: true } }),
    ]);
    const blockedSet = new Set(blockedIps.map((b) => b.ip));
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const users = userIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, username: true } }) : [];
    const uMap = new Map(users.map((u) => [u.id, u]));
    return ok({
      page,
      limit,
      total,
      blocked: [...blockedSet],
      rows: rows.map((r) => ({
        ...r,
        createdAt: new Date(r.createdAt).toISOString(),
        userName: uMap.get(r.userId)?.name ?? "(o'chirilgan)",
        username: uMap.get(r.userId)?.username ?? "—",
        isBlocked: blockedSet.has(r.ip),
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

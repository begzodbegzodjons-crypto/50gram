import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, withRetry } from "@/lib/paging";
import { getGeo } from "@/lib/geo";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Foydalanuvchi profili: asosiy ma'lumot + hisob-kitoblar + oxirgi IP/qurilma. */
export async function GET(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0) return fail("Noto'g'ri ID");

  try {
    const user = await withRetry(() =>
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, username: true, phone: true, bio: true, emoji: true, avatarColor: true, avatarUrl: true, verified: true, createdAt: true, lastSeenAt: true },
      }),
    );
    if (!user) return fail("Foydalanuvchi topilmadi", 404);

    const [groupsCount, messagesCount, callsCount, reportsCount, warningsCount, activeBan, activeMute, lastIp, geo] = await Promise.all([
      prisma.chatMember.count({ where: { userId } }),
      prisma.message.count({ where: { senderId: userId, deleted: false } }),
      prisma.call.count({ where: { initiatorId: userId } }),
      prisma.report.count({ where: { targetType: "user", targetId: userId } }),
      prisma.userWarning.count({ where: { userId } }),
      prisma.userBan.findFirst({ where: { userId, active: true, kind: "ban", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { id: "desc" } }),
      prisma.userBan.findFirst({ where: { userId, active: true, kind: "mute", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { id: "desc" } }),
      prisma.userIpHistory.findFirst({ where: { userId }, orderBy: { id: "desc" } }),
      getGeo(request),
    ]);

    return ok({
      user: {
        ...user,
        createdAt: new Date(user.createdAt).toISOString(),
        lastSeenAt: new Date(user.lastSeenAt).toISOString(),
        online: new Date(user.lastSeenAt).getTime() > Date.now() - 5 * 60_000,
      },
      counts: { groups: groupsCount, messages: messagesCount, calls: callsCount, reports: reportsCount, warnings: warningsCount },
      ban: activeBan ? { reason: activeBan.reason, expiresAt: activeBan.expiresAt ? new Date(activeBan.expiresAt).toISOString() : null, createdAt: new Date(activeBan.createdAt).toISOString() } : null,
      mute: activeMute ? { reason: activeMute.reason, expiresAt: activeMute.expiresAt ? new Date(activeMute.expiresAt).toISOString() : null } : null,
      lastIp: lastIp
        ? {
            ip: lastIp.ip,
            country: lastIp.country,
            city: lastIp.city,
            region: lastIp.region,
            isp: lastIp.isp,
            asn: lastIp.asn,
            device: lastIp.device,
            appVersion: lastIp.appVersion,
            latitude: lastIp.latitude ? Number(lastIp.latitude) : null,
            longitude: lastIp.longitude ? Number(lastIp.longitude) : null,
            createdAt: new Date(lastIp.createdAt).toISOString(),
          }
        : null,
      adminGeo: { ip: geo.ip, country: geo.country },
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

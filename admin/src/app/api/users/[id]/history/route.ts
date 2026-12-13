import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** To'liq shaxsiy tarix: ogohlantirishlar, bloklar, shikoyatlar, IP/kirish tarixi. Hech narsa o'chirilmaydi. */
export async function GET(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0) return fail("Noto'g'ri ID");

  try {
    const [warnings, bans, reports, ipHistory] = await Promise.all([
      prisma.userWarning.findMany({ where: { userId }, orderBy: { id: "desc" }, take: 200 }),
      prisma.userBan.findMany({ where: { userId }, orderBy: { id: "desc" }, take: 200 }),
      prisma.report.findMany({ where: { targetType: "user", targetId: userId }, orderBy: { id: "desc" }, take: 200 }),
      prisma.userIpHistory.findMany({ where: { userId }, orderBy: { id: "desc" }, take: 300 }),
    ]);

    const reporterIds = [...new Set(reports.map((r) => r.reporterId).filter((v): v is number => typeof v === "number"))];
    const reporters = reporterIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: reporterIds } }, select: { id: true, name: true } }) : [];
    const reporterMap = new Map(reporters.map((r) => [r.id, r.name]));

    return ok({
      warnings: warnings.map((w) => ({ id: w.id, reason: w.reason, createdAt: new Date(w.createdAt).toISOString() })),
      bans: bans.map((b) => ({
        id: b.id,
        kind: b.kind,
        reason: b.reason,
        expiresAt: b.expiresAt ? new Date(b.expiresAt).toISOString() : null,
        active: b.active,
        liftedAt: b.liftedAt ? new Date(b.liftedAt).toISOString() : null,
        createdAt: new Date(b.createdAt).toISOString(),
      })),
      reports: reports.map((r) => ({
        id: r.id,
        reason: r.reason,
        status: r.status,
        resolution: r.resolution,
        reporter: r.reporterId ? (reporterMap.get(r.reporterId) ?? `#${r.reporterId}`) : "avto-detect",
        createdAt: new Date(r.createdAt).toISOString(),
      })),
      ipHistory: ipHistory.map((ip) => ({
        id: ip.id,
        ip: ip.ip,
        country: ip.country,
        city: ip.city,
        region: ip.region,
        isp: ip.isp,
        asn: ip.asn,
        device: ip.device,
        appVersion: ip.appVersion,
        latitude: ip.latitude ? Number(ip.latitude) : null,
        longitude: ip.longitude ? Number(ip.longitude) : null,
        createdAt: new Date(ip.createdAt).toISOString(),
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

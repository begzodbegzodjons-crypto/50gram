import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/**
 * Admin jurnali: har bir amal (ob'ekt, sabab, IP, joylashuv, vaqt).
 * O'CHIRISH endpoint'i ATAYLAB YO'Q — jurnal hech qachon o'chirilmaydin.
 * ?mode=logins — panelga kirish tarixi (admin_logs kirish + login_attempts).
 */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const q = qsParam(request, "q");
  const mode = qsParam(request, "mode");

  try {
    if (mode === "logins") {
      const attempts = await withRetry(() => prisma.loginAttempt.findMany({ orderBy: { id: "desc" }, take: 200 }));
      const logs = await withRetry(() => prisma.adminLog.findMany({ where: { action: { in: ["kirish", "chiqish", "parol_xato", "kod_xato", "kirish_bloklandi"] } }, orderBy: { id: "desc" }, take: 100 }));
      return ok({
        attempts: attempts.map((a) => ({ id: a.id, ip: a.ip, login: a.login.replace(/\d(?=\d{7})/g, "*"), success: a.success, createdAt: new Date(a.createdAt).toISOString() })),
        logs: logs.map((l) => ({ id: l.id, action: l.action, ip: l.ip, country: l.country, city: l.city, createdAt: new Date(l.createdAt).toISOString() })),
      });
    }

    const where: Record<string, unknown> = {};
    if (q) {
      where.OR = [
        { action: { contains: q.toLowerCase() } },
        { targetType: { contains: q.toLowerCase() } },
        { targetId: { contains: q } },
        { reason: { contains: q } },
        { ip: { contains: q } },
      ];
    }
    const [rows, total] = await Promise.all([
      withRetry(() => prisma.adminLog.findMany({ where, orderBy: { id: "desc" }, skip: offset, take: limit })),
      withRetry(() => prisma.adminLog.count({ where })),
    ]);
    return ok({
      page,
      limit,
      total,
      rows: rows.map((l) => ({
        id: l.id,
        action: l.action,
        targetType: l.targetType,
        targetId: l.targetId,
        reason: l.reason,
        details: l.details,
        ip: l.ip,
        country: l.country,
        city: l.city,
        createdAt: new Date(l.createdAt).toISOString(),
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

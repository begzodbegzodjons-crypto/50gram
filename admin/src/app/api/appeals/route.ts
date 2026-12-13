import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Apellyatsiyalar: bloklangan foydalanuvchilar murojaati. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const status = qsParam(request, "status");

  try {
    const where: Record<string, unknown> = {};
    if (["ochiq", "javob", "yopiq"].includes(status)) where.status = status;
    const [rows, total, counts] = await Promise.all([
      withRetry(() => prisma.appeal.findMany({ where, orderBy: { id: "desc" }, skip: offset, take: limit })),
      withRetry(() => prisma.appeal.count({ where })),
      Promise.all([prisma.appeal.count({ where: { status: "ochiq" } }), prisma.appeal.count({ where: { status: "javob" } }), prisma.appeal.count({ where: { status: "yopiq" } })]),
    ]);
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const users = userIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, username: true, phone: true } }) : [];
    const uMap = new Map(users.map((u) => [u.id, u]));
    const now = new Date();
    const bans = userIds.length > 0 ? await prisma.userBan.findMany({ where: { userId: { in: userIds }, active: true }, take: 100 }) : [];
    const banMap = new Map<number, { reason: string; expiresAt: Date | null }>();
    for (const b of bans) if (!banMap.has(b.userId)) banMap.set(b.userId, { reason: b.reason, expiresAt: b.expiresAt });

    return ok({
      page,
      limit,
      total,
      counts: { ochiq: counts[0], javob: counts[1], yopiq: counts[2] },
      rows: rows.map((r) => ({
        id: r.id,
        message: r.message,
        reply: r.reply,
        status: r.status,
        createdAt: new Date(r.createdAt).toISOString(),
        repliedAt: r.repliedAt ? new Date(r.repliedAt).toISOString() : null,
        user: uMap.get(r.userId)
          ? { id: r.userId, name: uMap.get(r.userId)!.name, username: uMap.get(r.userId)!.username, phone: uMap.get(r.userId)!.phone }
          : { id: r.userId, name: "(o'chirilgan)", username: "—", phone: "—" },
        ban: banMap.get(r.userId) ? { reason: banMap.get(r.userId)!.reason, expiresAt: banMap.get(r.userId)!.expiresAt ? new Date(banMap.get(r.userId)!.expiresAt!).toISOString() : null, active: banMap.get(r.userId)!.expiresAt ? new Date(banMap.get(r.userId)!.expiresAt!) > now : true } : null,
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

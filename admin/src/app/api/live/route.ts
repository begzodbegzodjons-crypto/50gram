import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Jonli efirlar: hozirgi (jonli) va tugagan, tomoshabinlar soni bilan. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const status = qsParam(request, "status"); // jonli | tugadi

  try {
    const where: Record<string, unknown> = {};
    if (status === "jonli" || status === "tugadi") where.status = status;
    const [rows, total] = await Promise.all([
      withRetry(() =>
        prisma.liveStream.findMany({
          where,
          orderBy: { startedAt: "desc" },
          skip: offset,
          take: limit,
          select: { id: true, chatId: true, hostId: true, title: true, status: true, quality: true, peakViewers: true, startedAt: true, endedAt: true },
        }),
      ),
      withRetry(() => prisma.liveStream.count({ where })),
    ]);

    const ids = rows.map((r) => r.id);
    const [viewerCounts, hosts, chatRows] = await Promise.all([
      ids.length > 0 ? prisma.liveViewer.groupBy({ by: ["streamId"], where: { streamId: { in: ids } }, _count: { _all: true } }) : Promise.resolve([]),
      rows.length > 0 ? prisma.user.findMany({ where: { id: { in: rows.map((r) => r.hostId) } }, select: { id: true, name: true, username: true } }) : Promise.resolve([]),
      rows.length > 0 ? prisma.chat.findMany({ where: { id: { in: rows.map((r) => r.chatId) } }, select: { id: true, title: true } }) : Promise.resolve([]),
    ]);
    const viewerMap = new Map(viewerCounts.map((v) => [v.streamId, v._count._all]));
    const hostMap = new Map(hosts.map((h) => [h.id, h]));
    const chatMap = new Map(chatRows.map((c) => [c.id, c]));

    return ok({
      page,
      limit,
      total,
      rows: rows.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        quality: r.quality,
        peakViewers: r.peakViewers,
        viewers: viewerMap.get(r.id) ?? 0,
        startedAt: new Date(r.startedAt).toISOString(),
        endedAt: r.endedAt ? new Date(r.endedAt).toISOString() : null,
        host: hostMap.get(r.hostId)?.name ?? "(o'chirilgan)",
        hostUsername: hostMap.get(r.hostId)?.username ?? "—",
        chatTitle: chatMap.get(r.chatId)?.title ?? `#${r.chatId}`,
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

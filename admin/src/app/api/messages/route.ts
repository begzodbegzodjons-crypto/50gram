import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

const KINDS = ["matn", "rasm", "fayl", "ovoz", "video", "kvitansiya"] as const;

/**
 * Xabarlar qidiruvi: ID / matn / yuboruvchi bo'yicha, tur bo'yicha filtr.
 * MEDIA URL list'da qaytmaydi (data URL juda katta) — faqat belgisi.
 * ?reported=1 — faqat shikoyat qilingan xabarlar (shikoyat konteksti bilan).
 */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;

  const { page, limit, offset } = parsePaging(request);
  const q = qsParam(request, "q");
  const kind = qsParam(request, "kind");
  const chatId = Number(qsParam(request, "chatId") ?? "0");
  const reported = qsParam(request, "reported") === "1";

  try {
    let reportedIds: number[] | null = null;
    if (reported) {
      const reps = await prisma.report.findMany({ where: { targetType: "message" }, orderBy: { id: "desc" }, take: 300, select: { targetId: true, id: true } });
      reportedIds = [...new Set(reps.map((r) => r.targetId))];
    }

    const where: Record<string, unknown> = {};
    if (reportedIds) where.id = { in: reportedIds.length > 0 ? reportedIds : [-1] };
    if (kind && KINDS.includes(kind as (typeof KINDS)[number])) where.kind = kind;
    if (Number.isInteger(chatId) && chatId > 0) where.chatId = chatId;
    if (q) {
      const asId = Number(q);
      if (Number.isInteger(asId) && asId > 0 && String(asId) === q) {
        where.id = asId;
      } else {
        where.body = { contains: q };
        // Yuboruvchi ismi/login bo'yicha ham topamiz
        const users = await prisma.user.findMany({
          where: { OR: [{ name: { contains: q } }, { username: { contains: q.toLowerCase() } }] },
          select: { id: true },
          take: 50,
        });
        if (users.length > 0) {
          delete where.body;
          where.OR = [{ body: { contains: q } }, { senderId: { in: users.map((u) => u.id) } }];
        }
      }
    }

    const [rows, total] = await Promise.all([
      withRetry(() =>
        prisma.message.findMany({
          where,
          orderBy: { id: "desc" },
          skip: offset,
          take: limit,
          select: { id: true, chatId: true, senderId: true, body: true, kind: true, fileName: true, fileSize: true, deleted: true, createdAt: true },
        }),
      ),
      withRetry(() => prisma.message.count({ where })),
    ]);

    const chatIds = [...new Set(rows.map((r) => r.chatId))];
    const senderIds = [...new Set(rows.map((r) => r.senderId).filter((v): v is number => !!v))];
    const [chats, senders, reportRows] = await Promise.all([
      chatIds.length > 0 ? prisma.chat.findMany({ where: { id: { in: chatIds } }, select: { id: true, title: true, kind: true, emoji: true } }) : Promise.resolve([]),
      senderIds.length > 0 ? prisma.user.findMany({ where: { id: { in: senderIds } }, select: { id: true, name: true, username: true } }) : Promise.resolve([]),
      reported
        ? prisma.report.findMany({ where: { targetType: "message" }, orderBy: { id: "desc" }, take: 300, select: { targetId: true, reason: true, reporterId: true, status: true } })
        : Promise.resolve([]),
    ]);
    const chatMap = new Map(chats.map((c) => [c.id, c]));
    const senderMap = new Map(senders.map((s) => [s.id, s]));
    const reportMap = new Map<number, { reason: string; reporterId: number | null; status: string }>();
    for (const r of reportRows) if (!reportMap.has(r.targetId)) reportMap.set(r.targetId, { reason: r.reason, reporterId: r.reporterId, status: r.status });

    const reporterIds = [...new Set([...reportMap.values()].map((v) => v.reporterId).filter((v): v is number => !!v))];
    const reporters = reporterIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: reporterIds } }, select: { id: true, name: true } }) : [];
    const reporterMap = new Map(reporters.map((r) => [r.id, r.name]));

    return ok({
      page,
      limit,
      total,
      rows: rows.map((m) => ({
        id: m.id,
        chatId: m.chatId,
        chatTitle: chatMap.get(m.chatId)?.title ?? `#${m.chatId}`,
        chatKind: chatMap.get(m.chatId)?.kind ?? "—",
        senderId: m.senderId,
        senderName: m.senderId ? (senderMap.get(m.senderId)?.name ?? "(o'chirilgan)") : "tizim",
        senderUsername: m.senderId ? (senderMap.get(m.senderId)?.username ?? "—") : "—",
        body: m.kind === "rasm" || m.kind === "ovoz" || m.kind === "fayl" || m.kind === "video" ? `[${m.kind}] ${m.fileName ?? ""} ${m.fileSize ?? ""}`.trim() : m.body.slice(0, 300),
        kind: m.kind,
        deleted: m.deleted,
        createdAt: new Date(m.createdAt).toISOString(),
        report: reportMap.get(m.id)
          ? {
              reason: reportMap.get(m.id)!.reason,
              reporter: reportMap.get(m.id)!.reporterId ? (reporterMap.get(reportMap.get(m.id)!.reporterId!) ?? `#${reportMap.get(m.id)!.reporterId}`) : "avto",
              status: reportMap.get(m.id)!.status,
            }
          : null,
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

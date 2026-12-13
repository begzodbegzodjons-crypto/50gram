import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Qo'ng'iroq jurnali: kim kim bilan, davomiylik, holat (uzilish sababi). Ovoz yozuvi SAQLANMAYDI. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const q = qsParam(request, "q");

  try {
    let userIdFilter: number[] | null = null;
    if (q) {
      const users = await prisma.user.findMany({
        where: { OR: [{ name: { contains: q } }, { username: { contains: q.toLowerCase() } }] },
        select: { id: true },
        take: 50,
      });
      userIdFilter = users.map((u) => u.id);
    }
    const where: Record<string, unknown> = {};
    if (userIdFilter) where.initiatorId = { in: userIdFilter.length > 0 ? userIdFilter : [-1] };

    const [rows, total] = await Promise.all([
      withRetry(() =>
        prisma.call.findMany({
          where,
          orderBy: { startedAt: "desc" },
          skip: offset,
          take: limit,
          select: { id: true, chatId: true, initiatorId: true, kind: true, status: true, duration: true, startedAt: true, endedAt: true },
        }),
      ),
      withRetry(() => prisma.call.count(where as never)),
    ]);

    const chatIds = [...new Set(rows.map((r) => r.chatId))];
    const [chats, users, participants] = await Promise.all([
      chatIds.length > 0 ? prisma.chat.findMany({ where: { id: { in: chatIds } }, select: { id: true, kind: true, title: true, emoji: true } }) : Promise.resolve([]),
      rows.length > 0 ? prisma.user.findMany({ where: { id: { in: rows.map((r) => r.initiatorId) } }, select: { id: true, name: true, username: true } }) : Promise.resolve([]),
      rows.length > 0 ? prisma.callParticipant.findMany({ where: { callId: { in: rows.map((r) => r.id) } }, select: { callId: true, userId: true } }) : Promise.resolve([]),
    ]);
    const chatMap = new Map(chats.map((c) => [c.id, c]));
    const userMap = new Map(users.map((u) => [u.id, u]));

    // Qabul qilgan tomon: qo'ng'iroq qilgan bo'lmagan ishtirokchi
    const receiverByCall = new Map<number, number>();
    for (const p of participants) if (p.userId !== rows.find((r) => r.id === p.callId)?.initiatorId) receiverByCall.set(p.callId, p.userId);
    const receiverIds = [...new Set(receiverByCall.values())];
    const receivers = receiverIds.length > 0 ? await prisma.user.findMany({ where: { id: { in: receiverIds } }, select: { id: true, name: true, username: true } }) : [];
    const receiverMap = new Map(receivers.map((u) => [u.id, u]));

    return ok({
      page,
      limit,
      total,
      rows: rows.map((r) => {
        const chat = chatMap.get(r.chatId);
        const receiverId = receiverByCall.get(r.id);
        return {
          id: r.id,
          kind: r.kind,
          status: r.status,
          duration: r.duration,
          startedAt: new Date(r.startedAt).toISOString(),
          endedAt: r.endedAt ? new Date(r.endedAt).toISOString() : null,
          caller: userMap.get(r.initiatorId)?.name ?? "(o'chirilgan)",
          callerUsername: userMap.get(r.initiatorId)?.username ?? "—",
          receiver: receiverId ? (receiverMap.get(receiverId)?.name ?? `#${receiverId}`) : "—",
          receiverUsername: receiverId ? (receiverMap.get(receiverId)?.username ?? "—") : "—",
          chat: chat ? (chat.kind === "dm" ? "Shaxsiy suhbat" : chat.title) : `#${r.chatId}`,
          quality: "—",
        };
      }),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

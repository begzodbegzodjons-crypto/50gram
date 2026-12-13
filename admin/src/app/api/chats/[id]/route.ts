import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Guruh/kanal batafsil: a'zolar, adminlar, oxirgi xabarlar, buzishlar, statistika. */
export async function GET(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const chatId = Number(id);
  if (!Number.isInteger(chatId)) return fail("Noto'g'ri ID");

  const now = new Date();
  const d7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const memberPage = Math.max(1, Number(new URL(request.url).searchParams.get("memberPage") ?? "1") || 1);

  try {
    const chat = await withRetry(() => prisma.chat.findUnique({ where: { id: chatId } }));
    if (!chat) return fail("Topilmadi", 404);

    const [members, memberTotal, moderation, reports, joined7, chatMsgs7, recentMessages] = await Promise.all([
      prisma.chatMember.findMany({
        where: { chatId },
        orderBy: { id: "asc" },
        skip: (memberPage - 1) * 50,
        take: 50,
        select: { userId: true, role: true, joinedAt: true },
      }),
      prisma.chatMember.count({ where: { chatId } }),
      prisma.chatModeration.findUnique({ where: { chatId } }),
      prisma.report.findMany({ where: { targetType: "chat", targetId: chatId }, orderBy: { id: "desc" }, take: 50 }),
      prisma.chatMember.count({ where: { chatId, joinedAt: { gte: d7 } } }),
      prisma.message.count({ where: { chatId, createdAt: { gte: d7 }, deleted: false } }),
      prisma.message.findMany({
        where: { chatId },
        orderBy: { id: "desc" },
        take: 30,
        select: { id: true, senderId: true, body: true, kind: true, deleted: true, createdAt: true },
      }),
    ]);

    const memberUserIds = members.map((m) => m.userId);
    const recentSenderIds = [...new Set(recentMessages.map((m) => m.senderId).filter((v): v is number => !!v))];
    const users = [...new Set([...memberUserIds, ...recentSenderIds, ...(chat.ownerId ? [chat.ownerId] : [])])];
    const userRows = users.length > 0 ? await prisma.user.findMany({ where: { id: { in: users } }, select: { id: true, name: true, username: true, emoji: true, avatarColor: true } }) : [];
    const uMap = new Map(userRows.map((u) => [u.id, u]));

    return ok({
      chat: { ...chat, createdAt: new Date(chat.createdAt).toISOString() },
      members: members.map((m) => ({
        userId: m.userId,
        role: m.role,
        joinedAt: new Date(m.joinedAt).toISOString(),
        name: uMap.get(m.userId)?.name ?? "(o'chirilgan)",
        username: uMap.get(m.userId)?.username ?? "—",
        emoji: uMap.get(m.userId)?.emoji ?? "👤",
        avatarColor: uMap.get(m.userId)?.avatarColor ?? "#3b82f6",
      })),
      memberTotal,
      memberPage,
      moderation: moderation ? { state: moderation.state, reason: moderation.reason, updatedAt: new Date(moderation.updatedAt).toISOString() } : { state: "erkin", reason: null, updatedAt: null },
      violations: reports.map((r) => ({ id: r.id, reason: r.reason, status: r.status, createdAt: new Date(r.createdAt).toISOString() })),
      stats: { joined7, msgs7: chatMsgs7 },
      recentMessages: recentMessages.map((m) => ({
        id: m.id,
        sender: m.senderId ? (uMap.get(m.senderId)?.name ?? `#${m.senderId}`) : "tizim",
        body: m.body.slice(0, 200),
        kind: m.kind,
        deleted: m.deleted,
        createdAt: new Date(m.createdAt).toISOString(),
      })),
      owner: chat.ownerId ? { id: chat.ownerId, name: uMap.get(chat.ownerId)?.name ?? "—", username: uMap.get(chat.ownerId)?.username ?? "—" } : null,
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}


import { and, eq, sql } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { chatMembers, chats, follows, messages, notifications, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { fetchChatMessages } from "@/lib/dto";
import { appendBlock } from "@/lib/ledger";
import { isBlockedBetween } from "@/lib/blocks";
import { invalidate } from "@/lib/dto";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ chatId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { chatId } = await ctx.params;
  const member = await db
    .select()
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)))
    .limit(1);
  if (!member.length) return Response.json({ error: "forbidden" }, { status: 403 });

  const url = new URL(req.url);
  const since = url.searchParams.get("since") ?? undefined;
  const before = url.searchParams.get("before") ?? undefined;

  const list = await fetchChatMessages(chatId, user.id, { since, before, limit: 80 });

  if (list.length) {
    await db.update(chatMembers).set({ lastReadAt: new Date() }).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)));
  }

  const [chat] = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
  const typing = await db
    .select({ userId: chatMembers.userId, typingUntil: chatMembers.typingUntil })
    .from(chatMembers)
    .where(eq(chatMembers.chatId, chatId));

  return Response.json({
    messages: list,
    chat: chat ? { id: chat.id, type: chat.type, title: chat.title, about: chat.about, membersCount: chat.membersCount } : null,
    typing: typing.some((t) => t.userId !== user.id && t.typingUntil && t.typingUntil.getTime() > Date.now()),
    sealed: list.filter((m) => m.blockHash).length,
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { chatId } = await ctx.params;
  const member = await db
    .select()
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)))
    .limit(1);
  if (!member.length) return Response.json({ error: "forbidden" }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as {
    text?: string;
    kind?: string;
    mediaUrl?: string;
    replyToId?: string;
    forwardedFrom?: string;
    typing?: boolean;
  };

  if (body.typing) {
    await db
      .update(chatMembers)
      .set({ typingUntil: new Date(Date.now() + 4000) })
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)));
    return Response.json({ ok: true, typing: true });
  }

  const text = (body.text ?? "").trim();
  const kind = body.kind ?? "text";
  if (!text && !body.mediaUrl) return Response.json({ error: "Bo'sh xabar yuborib bo'lmaydi" }, { status: 400 });

  const [chatRowEarly] = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);

  // Maxfiylik siyosati: qabul qiluvchi kim yoza olishini belgilagan
  const [chatRow] = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
  if (chatRow?.type === "direct") {
    const other = await db
      .select({ userId: chatMembers.userId })
      .from(chatMembers)
      .where(and(eq(chatMembers.chatId, chatId), sql`${chatMembers.userId} <> ${user.id}`))
      .limit(1);
    if (other.length) {
      const [peer] = await db.select({ settings: users.settings, name: users.name }).from(users).where(eq(users.id, other[0]!.userId)).limit(1);
      const pref = ((peer?.settings ?? {}) as Record<string, unknown>).whoCanMessage ?? "everyone";
      if (pref === "nobody") {
        return Response.json({ error: `${peer?.name ?? "Foydalanuvchi"} shaxsiy xabarlarni qabul qilmaydi` }, { status: 403 });
      }
      if (pref === "contacts") {
        const followsBack = await db
          .select({ id: follows.id })
          .from(follows)
          .where(and(eq(follows.followerId, other[0]!.userId), eq(follows.followingId, user.id)))
          .limit(1);
        if (!followsBack.length) {
          return Response.json({ error: `${peer?.name ?? "Foydalanuvchi"} faqat kuzatuvchilaridan xabar qabul qiladi` }, { status: 403 });
        }
      }
    }
  }

  const [row] = await insertReturning(messages, {
      chatId,
      senderId: user.id,
      kind,
      body: text || null,
      mediaUrl: body.mediaUrl ?? null,
      replyToId: body.replyToId ?? null,
      forwardedFrom: body.forwardedFrom ?? null,
    });

  await db.update(chats).set({ lastMessageAt: new Date() }).where(eq(chats.id, chatId));

  // Zanjirga muhrlash
  const block = await appendBlock({
    kind: "chat",
    refId: row!.id,
    payload: { chatId, senderId: user.id, kind, len: text.length, at: Date.now() },
  }).catch(() => null);

  if (block) {
    await db.update(messages).set({ blockHeight: block.height, blockHash: block.hash }).where(eq(messages.id, row!.id));
  }

  // Boshqa a'zolarga bildirishnoma
  const others = await db.select({ userId: chatMembers.userId }).from(chatMembers).where(eq(chatMembers.chatId, chatId));
  for (const o of others) {
    if (o.userId === user.id) continue;
    await db.insert(notifications).values({
      userId: o.userId,
      type: "message",
      title: user.name,
      body: text.slice(0, 90) || (kind === "image" ? "📷 rasm" : "🎬 video"),
      refId: chatId,
    });
  }

  invalidate("chats:");
  const serialized = await fetchChatMessages(chatId, user.id, { since: new Date(row!.createdAt.getTime() - 1000).toISOString(), limit: 5 });
  return Response.json({ message: serialized[serialized.length - 1] ?? null, block });
}

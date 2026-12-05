import { and, eq, sql } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { chatMembers, chats, follows, messages, notifications, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { newId } from "@/lib/crypto";
import { fetchChatMessages } from "@/lib/dto";
import { queueBlock } from "@/lib/ledger";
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

  const [chatRow] = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);

  // Bloklash + maxfiylik: direct chat uchun BITTA JOIN so'rov (oldin 4-5 ta ketma-ket edi)
  if (chatRow?.type === "direct") {
    const peerRows = await db
      .select({ peerId: chatMembers.userId, settings: users.settings, name: users.name })
      .from(chatMembers)
      .innerJoin(users, eq(users.id, chatMembers.userId))
      .where(and(eq(chatMembers.chatId, chatId), sql`${chatMembers.userId} <> ${user.id}`))
      .limit(1);
    const peer = peerRows[0];
    if (peer) {
      if (await isBlockedBetween(user.id, peer.peerId)) {
        return Response.json({ error: "Bu foydalanuvchi bilan aloqa bloklangan" }, { status: 403 });
      }
      const pref = ((peer.settings ?? {}) as Record<string, unknown>).whoCanMessage ?? "everyone";
      if (pref === "nobody") {
        return Response.json({ error: `${peer.name ?? "Foydalanuvchi"} shaxsiy xabarlarni qabul qilmaydi` }, { status: 403 });
      }
      if (pref === "contacts") {
        const followsBack = await db
          .select({ id: follows.id })
          .from(follows)
          .where(and(eq(follows.followerId, peer.peerId), eq(follows.followingId, user.id)))
          .limit(1);
        if (!followsBack.length) {
          return Response.json({ error: `${peer.name ?? "Foydalanuvchi"} faqat kuzatuvchilaridan xabar qabul qiladi` }, { status: 403 });
        }
      }
    }
  }

  const msgId = newId();
  const [row] = await insertReturning(messages, {
      id: msgId,
      chatId,
      senderId: user.id,
      kind,
      body: text || null,
      mediaUrl: body.mediaUrl ?? null,
      replyToId: body.replyToId ?? null,
      forwardedFrom: body.forwardedFrom ?? null,
    });

  await db.update(chats).set({ lastMessageAt: new Date() }).where(eq(chats.id, chatId));

  // Ledger navbatiga (tez): muhrlash fon rejimida bajariladi
  await queueBlock({ kind: "chat", refId: row!.id, payload: { chatId, senderId: user.id, kind, len: text.length, at: Date.now() } }).catch(() => undefined);

  // Boshqa a'zolarga bildirishnoma
  const others = await db.select({ userId: chatMembers.userId }).from(chatMembers).where(eq(chatMembers.chatId, chatId));
  const noteRows = others
    .filter((o) => o.userId !== user.id)
    .map((o) => ({ userId: o.userId, type: "message", title: user.name, body: text.slice(0, 90) || (kind === "image" ? "📷 rasm" : "🎬 video"), refId: chatId }));
  if (noteRows.length) await db.insert(notifications).values(noteRows).catch(() => undefined);

  invalidate("chats:");
  // Javobda qayta o'qish YO'Q (mijozda optimistic message bor, polling yangilaydi) — 2-3 so'rov tejaldi
  return Response.json({
    message: {
      id: msgId,
      chatId,
      senderId: user.id,
      sender: { id: user.id, username: user.username, name: user.name, avatarUrl: user.avatarUrl, verified: user.verified, premium: user.premium, status: user.status },
      kind,
      body: text || null,
      mediaUrl: body.mediaUrl ?? null,
      replyToId: body.replyToId ?? null,
      replyPreview: null,
      forwardedFrom: null,
      views: 0,
      edited: false,
      deleted: false,
      blockHeight: null,
      blockHash: null,
      reactions: [],
      createdAt: new Date().toISOString(),
    },
    sealed: "queued",
  });
}

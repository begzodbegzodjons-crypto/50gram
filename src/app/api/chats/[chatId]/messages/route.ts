import { and, eq, sql } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { chatMembers, chats, follows, messages, notifications, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { newId } from "@/lib/crypto";
import { fetchChatMessages } from "@/lib/dto";
import { isBlockedBetween } from "@/lib/blocks";
import { invalidate, invalidateChatCache, serializeMessages } from "@/lib/dto";
import { enqueueJob } from "@/lib/jobs";
import { fanoutLater } from "@/lib/realtime-server";
import { applyPerfDebugHeaders, createPerf, logRequestDone, timed } from "@/lib/observability";
import { rateLimit, rateLimitedResponse } from "@/lib/ratelimit";
import { apiErrorByCode } from "@/lib/api-error";

function perfRes(perf: ReturnType<typeof createPerf>, req: Request, res: Response): Response {
  logRequestDone(perf, res.status);
  const h = new Headers(res.headers);
  h.set("x-request-id", perf.requestId);
  const res2 = new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  // TASK 11: PERF_DEBUG=1 + owner kaliti — x-perf-* sarlavhalari
  return applyPerfDebugHeaders(res2, perf, req);
}

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ chatId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const perf = createPerf(req);
  try {
  const user = await timed(perf, "auth", () => requireUser());
  const { chatId } = await ctx.params;
  const member = await db
    .select()
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)))
    .limit(1);
  if (!member.length) return apiErrorByCode("Bu chat sizga tegishli emas", "FORBIDDEN");

  const url = new URL(req.url);
  const since = url.searchParams.get("since") ?? undefined;
  const before = url.searchParams.get("before") ?? undefined;
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50), 1), 100);

  const { messages: list, nextCursor } = await timed(perf, "db.messages", () => fetchChatMessages(chatId, user.id, { since, before, limit }));

  if (list.length) {
    await db.update(chatMembers).set({ lastReadAt: new Date() }).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)));
    // TASK 3: o'qilganlik event'i a'zolarga real-time fanout (badge 0'ga tushadi).
    const others = await db
      .select({ userId: chatMembers.userId })
      .from(chatMembers)
      .where(and(eq(chatMembers.chatId, chatId), sql`${chatMembers.userId} <> ${user.id}`))
      .limit(200);
    fanoutLater(others.map((o) => o.userId), { kind: "read", chatId, userId: user.id, messageId: list[list.length - 1]!.id });
  }

  const [chat] = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
  const typing = await db
    .select({ userId: chatMembers.userId, typingUntil: chatMembers.typingUntil })
    .from(chatMembers)
    .where(eq(chatMembers.chatId, chatId));

  return perfRes(perf, req, Response.json({
    messages: list,
    chat: chat ? { id: chat.id, type: chat.type, title: chat.title, about: chat.about, membersCount: chat.membersCount } : null,
    typing: typing.some((t) => t.userId !== user.id && t.typingUntil && t.typingUntil.getTime() > Date.now()),
    sealed: list.filter((m) => m.blockHash).length,
    nextCursor,
  }));
  } catch (e) { logRequestDone(perf, 500); throw e; }
}

export async function POST(req: Request, ctx: Ctx) {
  const perf = createPerf(req);
  try {
  const user = await timed(perf, "auth", () => requireUser());
  const { chatId } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as {
    text?: string;
    kind?: string;
    mediaUrl?: string;
    replyToId?: string;
    forwardedFrom?: string;
    typing?: boolean;
    clientMessageId?: string;
  };

  if (body.typing) {
    const until = Date.now() + 4000;
    await db
      .update(chatMembers)
      .set({ typingUntil: new Date(until) })
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)));
    // TASK 3: typing event'ini WS orqali darhol fanout (queue kechikishiga o'rmaymiz).
    const members = await db
      .select({ userId: chatMembers.userId })
      .from(chatMembers)
      .where(and(eq(chatMembers.chatId, chatId), sql`${chatMembers.userId} <> ${user.id}`))
      .limit(200);
    fanoutLater(
      members.map((m) => m.userId),
      { kind: "typing", chatId, userId: user.id, until },
    );
    return Response.json({ ok: true, typing: true });
  }

  const text = (body.text ?? "").trim();
  const kind = body.kind ?? "text";
  if (!text && !body.mediaUrl) return apiErrorByCode("Bo'sh xabar yuborib bo'lmaydi", "VALIDATION_ERROR");

  // TASK 9: flood nazorati — 120/min/user (QALQON shield 240/min ustida qatlam; guruh chatlarida tez yozish cheklanmaydi)
  const rl = await rateLimit(`msg:${user.id}`, { limit: 120, windowSec: 60 });
  if (!rl.ok) return rateLimitedResponse(rl);

  // RAUND 1: a'zoligim+chat turi VA peer sozlamalari PARALLEL
  const [checkRows, peerRows] = await timed(perf, "db.check", () => Promise.all([
    db
      .select({ myRole: chatMembers.role, chatType: chats.type })
      .from(chatMembers)
      .innerJoin(chats, eq(chats.id, chatMembers.chatId))
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)))
      .limit(1),
    db
      .select({ peerId: chatMembers.userId, settings: users.settings, name: users.name })
      .from(chatMembers)
      .innerJoin(users, eq(users.id, chatMembers.userId))
      .where(and(eq(chatMembers.chatId, chatId), sql`${chatMembers.userId} <> ${user.id}`))
      .limit(1),
  ]));
  if (!checkRows[0]) return apiErrorByCode("Bu chat sizga tegishli emas", "FORBIDDEN");
  const chatType = checkRows[0]!.chatType;

  // Bloklash + maxfiylik (direct chat)
  if (chatType === "direct") {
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

  // TASK 13: idempotency — mobil tarmoqlar retry qiladi; clientMessageId bilan dedupe
  const clientMessageId = typeof body.clientMessageId === "string" && body.clientMessageId.length <= 80 ? body.clientMessageId : null;
  if (clientMessageId) {
    const existing = await db
      .select()
      .from(messages)
      .where(and(eq(messages.chatId, chatId), eq(messages.senderId, user.id), eq(messages.clientMessageId, clientMessageId)))
      .limit(1);
    if (existing[0]) {
      const [dto] = await serializeMessages(existing, user.id);
      return perfRes(perf, req, Response.json({ message: dto, deduplicated: true, sealed: "queued" }));
    }
  }

  const msgId = newId();

  // RAUND 2: barcha yozuvlar PARALLEL (insert, chat update, bildirishnoma) — ledger YO'Q (TASK 1)
  await timed(perf, "db.write", () => Promise.all([
    db.insert(messages).values({
      id: msgId,
      chatId,
      senderId: user.id,
      kind,
      body: text || null,
      mediaUrl: body.mediaUrl ?? null,
      replyToId: body.replyToId ?? null,
      forwardedFrom: body.forwardedFrom ?? null,
      clientMessageId,
      createdAt: new Date(),
    }),
    db.update(chats).set({
      lastMessageAt: new Date(),
      lastMessageId: msgId,
      lastMessagePreview: (text.slice(0, 180) || (kind === "image" ? "📷 rasm" : kind === "video" ? "🎬 video" : "📎 fayl")).slice(0, 200),
    }).where(eq(chats.id, chatId)),
    enqueueJob({ kind: "notification.push", payload: { chatId, senderId: user.id, senderName: user.name, text: text.slice(0, 90) || (kind === "image" ? "📷 rasm" : "🎬 video") } }),
  ]));

  // TASK 3: WS fanout — xabar a'zolarga real-time yetkaziladi (sender'ning boshqa
  // qurilmalari ham oladi; klient id bilan dedupe qiladi). Navbat orqali —
  // fanout muvaffaqiyatsiz bo'lsa ham yuborish muvaffaqiyatli qoladi.
  void enqueueJob({
    kind: "realtime.fanout",
    payload: {
      chatId,
      event: {
        kind: "message",
        chatId,
        clientMessageId,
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
      },
    },
  });

  invalidateChatCache([user.id], chatId);
  invalidate("chats:");
  // Javobda qayta o'qish YO'Q (mijozda optimistic message bor, polling yangilaydi) — 2-3 so'rov tejaldi
  return perfRes(perf, req, Response.json({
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
  }));
  } catch (e) { logRequestDone(perf, 500); throw e; }
}

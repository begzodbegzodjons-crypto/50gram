import { and, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  chatMembers,
  chats,
  comments,
  follows,
  likes,
  messages,
  posts,
  reactions as reactionsTable,
  users,
} from "@/db/schema";
import type { ChatDTO, CommentDTO, MessageDTO, PostDTO, UserLite } from "@/lib/types";

type UserRow = typeof users.$inferSelect;

const memCache = new Map<string, { at: number; data: unknown }>();

/** Workers izolyatori xotirasida qisqa muddatli kesh — TiDB HTTP so'rovlari sonini kamaytiradi. */
export async function memo<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = memCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data as T;
  const data = await fn();
  memCache.set(key, { at: Date.now(), data });
  if (memCache.size > 400) {
    const oldest = [...memCache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
    for (const [k] of oldest) memCache.delete(k);
  }
  return data;
}

/** Yozuvdan keyin keshni tozalash. */
export function invalidate(prefix: string) {
  for (const k of [...memCache.keys()]) if (k.startsWith(prefix)) memCache.delete(k);
}

/**
 * TASK 7: chat keshini aniq foydalanuvchilar bo'yicha tozalash.
 * Xabar yuborish / o'chirish / a'zo o'zgarishida chaqiriladi.
 * Kesh kaliti shakli: `chats:<userId>:...`
 */
export function invalidateChatCache(userIds: string[], _chatId: string) {
  for (const uid of userIds) {
    invalidate(`chats:${uid}:`);
  }
}

export function userLite(u: UserRow, extra?: Partial<UserLite>): UserLite {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    avatarUrl: u.avatarUrl,
    coverUrl: u.coverUrl,
    phone: u.phoneVerified ? u.phone : null,
    verified: u.verified,
    premium: u.premium,
    status: u.status,
    lastSeen: u.lastSeen?.toISOString() ?? null,
    bio: u.bio,
    city: u.city,
    ...extra,
  };
}

export async function loadUsers(ids: string[]): Promise<Map<string, UserRow>> {
  const uniq = Array.from(new Set(ids.filter(Boolean)));
  if (!uniq.length) return new Map();
  const rows = await db.select().from(users).where(inArray(users.id, uniq));
  return new Map(rows.map((r) => [r.id, r]));
}

export async function serializeMessages(rows: (typeof messages.$inferSelect)[], currentUserId: string): Promise<MessageDTO[]> {
  if (!rows.length) return [];
  const senderMap = await loadUsers(rows.map((r) => r.senderId));
  const replyIds = rows.map((r) => r.replyToId).filter(Boolean) as string[];
  const replyRows = replyIds.length ? await db.select().from(messages).where(inArray(messages.id, replyIds)) : [];
  const replyMap = new Map(replyRows.map((r) => [r.id, r]));
  const msgIds = rows.map((r) => r.id);
  const reactionRows = await db.select().from(reactionsTable).where(inArray(reactionsTable.messageId, msgIds));
  const reactionMap = new Map<string, { emoji: string; count: number; mine: boolean }[]>();
  for (const r of reactionRows) {
    const arr = reactionMap.get(r.messageId) ?? [];
    const found = arr.find((x) => x.emoji === r.emoji);
    if (found) {
      found.count += 1;
      found.mine = found.mine || r.userId === currentUserId;
    } else {
      arr.push({ emoji: r.emoji, count: 1, mine: r.userId === currentUserId });
    }
    reactionMap.set(r.messageId, arr);
  }

  const out: MessageDTO[] = [];
  for (const r of rows) {
    const sender = senderMap.get(r.senderId);
    const reply = r.replyToId ? replyMap.get(r.replyToId) : undefined;
    const replySender = reply ? senderMap.get(reply.senderId) : undefined;
    out.push({
      id: r.id,
      chatId: r.chatId,
      senderId: r.senderId,
      sender: sender ? userLite(sender) : null,
      kind: r.kind,
      body: r.deleted ? null : r.body,
      mediaUrl: r.mediaUrl,
      replyToId: r.replyToId,
      replyPreview: reply
        ? { id: reply.id, name: replySender?.name ?? "Foydalanuvchi", body: (reply.body ?? reply.kind).slice(0, 90) }
        : null,
      forwardedFrom: r.forwardedFrom,
      views: r.views,
      edited: r.edited,
      deleted: r.deleted,
      blockHeight: r.blockHeight,
      blockHash: r.blockHash,
      reactions: reactionMap.get(r.id) ?? [],
      createdAt: (r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()),
    });
  }
  return out;
}

export async function reactionsFor(messageId: string, currentUserId: string) {
  const rows = await db.select().from(reactionsTable).where(eq(reactionsTable.messageId, messageId));
  const grouped = new Map<string, { emoji: string; count: number; mine: boolean }>();
  for (const r of rows) {
    const cur = grouped.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    cur.count += 1;
    cur.mine = cur.mine || r.userId === currentUserId;
    grouped.set(r.emoji, cur);
  }
  return Array.from(grouped.values()).sort((a, b) => b.count - a.count);
}

/** Cursor paginated xabarlar (TASK 5): {messages, nextCursor}; limit default 50, max 100. */
export async function fetchChatMessages(chatId: string, userId: string, opts: { since?: string; before?: string; limit?: number }) {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const conds = [eq(messages.chatId, chatId)];
  if (opts.since) conds.push(gt(messages.createdAt, new Date(opts.since)));
  if (opts.before) conds.push(sql`${messages.createdAt} < ${new Date(opts.before)}`);
  const rows = await db
    .select()
    .from(messages)
    .where(and(...conds))
    .orderBy(desc(messages.createdAt))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  page.reverse();
  const messages_out = await serializeMessages(page, userId);
  const nextCursor = hasMore && page.length ? page[0]!.createdAt.toISOString() : null;
  return { messages: messages_out, nextCursor };
}

export async function fetchChats(userId: string, opts: { before?: string; limit?: number } = {}): Promise<ChatDTO[]> {
  const ttl = 2_000; // TASK 7: real-time faol — 2s fallback kesh
  return memo(`chats:${userId}:${opts.before ?? ""}:${opts.limit ?? 100}`, ttl, () => fetchChatsRaw(userId, opts));
}

function rowsOf(raw: unknown): Record<string, unknown>[] {
  const x = raw as unknown;
  if (Array.isArray(x)) {
    if (Array.isArray((x as unknown[])[0])) return (x as unknown as unknown[][])[0] as Record<string, unknown>[];
    return x as Record<string, unknown>[];
  }
  return (((x as { rows?: unknown[] })?.rows ?? []) as Record<string, unknown>[]);
}

/**
 * TASK 2 (perf): chat ro'yxati — MAKSIMUM 5 DB so'rov:
 *   1) mening memberships (1)
 *   2) ko'rinadigan chat qatorlari (1)
 *   3) a'zolar — FAQAT ko'rinadigan chatlar, guruh/kanal uchun window fn bilan
 *      birinchi 3 a'zo (direct'da peer baribir qamrab olinadi) (1)
 *   4) oxirgi xabar mualliflari — denormalizatsiyalangan lastMessageId orqali (1)
 *   5) unread — FAQAT ko'rinadigan chatlar (1)
 * To'liq a'zo ro'yxati faqat chat info sahifasida (action: "members") yuklanadi.
 */
async function fetchChatsRaw(userId: string, opts: { before?: string; limit?: number } = {}): Promise<ChatDTO[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const memberships = await db.select().from(chatMembers).where(eq(chatMembers.userId, userId));
  if (!memberships.length) return [];
  const membershipByChatId = new Map(memberships.map((m) => [m.chatId, m]));

  const chatConds = [inArray(chats.id, memberships.map((m) => m.chatId))];
  if (opts.before) chatConds.push(sql`${chats.lastMessageAt} < ${new Date(opts.before)}`);
  const chatRows = await db
    .select()
    .from(chats)
    .where(and(...chatConds))
    .orderBy(desc(chats.lastMessageAt))
    .limit(limit);
  const visibleChatIds = chatRows.map((c) => c.id);
  if (!visibleChatIds.length) return [];

  // A'zolar: faqat ko'rinadigan chatlar, guruh/kanal uchun har biridan birinchi 3 a'zo.
  const memberRows = rowsOf(
    await db.execute(sql`
      select chat_id, user_id, username, name, avatar_url, verified, premium, status
      from (
        select cm.chat_id, cm.user_id, u.username, u.name, u.avatar_url, u.verified, u.premium, u.status,
               row_number() over (partition by cm.chat_id order by cm.joined_at, cm.id) as rn
        from ng_chat_members cm
        join users u on u.id = cm.user_id
        where cm.chat_id in (${sql.join(visibleChatIds.map((id) => sql`${id}`), sql`, `)})
      ) t
      where rn <= 3
    `),
  ) as { chat_id: string; user_id: string; username: string; name: string; avatar_url: string | null; verified: number | boolean; premium: number | boolean; status: string }[];

  // TASK 6: oxirgi xabar chats.last_message_id/preview da denormalizatsiya qilingan —
  // 300 xabar olish o'rniga senderlar bitta inArray so'rovi bilan olinadi.
  const lastMsgIds = chatRows.map((c) => c.lastMessageId).filter(Boolean) as string[];
  const lastSenderByChat = new Map<string, UserLite>();
  if (lastMsgIds.length) {
    const rows = await db
      .select({ msgId: messages.id, senderId: messages.senderId, username: users.username, name: users.name, avatarUrl: users.avatarUrl, verified: users.verified, premium: users.premium, status: users.status })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.senderId))
      .where(inArray(messages.id, lastMsgIds));
    for (const r of rows) {
      lastSenderByChat.set(r.msgId, {
        id: r.senderId,
        username: r.username,
        name: r.name,
        avatarUrl: r.avatarUrl,
        verified: r.verified,
        premium: r.premium,
        status: r.status,
      });
    }
  }

  // Unread — FAQAT ko'rinadigan chatlar uchun (barcha chatlar emas).
  const unreadRows = await db
    .select({ chatId: messages.chatId, c: sql<number>`count(*)` })
    .from(messages)
    .innerJoin(chatMembers, and(eq(chatMembers.chatId, messages.chatId), eq(chatMembers.userId, userId)))
    .where(
      and(
        inArray(messages.chatId, visibleChatIds),
        sql`${messages.senderId} <> ${userId}`,
        sql`${messages.createdAt} > coalesce(${chatMembers.lastReadAt}, ${chatMembers.joinedAt})`,
      ),
    )
    .groupBy(messages.chatId);
  const unreadMap = new Map(unreadRows.map((r) => [r.chatId, r.c]));

  // Yengil lastMessage DTO — to'liq serializeMessages o'rniga (reaksiya so'rovlari yo'q)
  const lastMap = new Map<string, MessageDTO>();
  for (const c of chatRows) {
    if (!c.lastMessageId) continue;
    lastMap.set(c.id, {
      id: c.lastMessageId,
      chatId: c.id,
      senderId: lastSenderByChat.get(c.id)?.id ?? null,
      sender: lastSenderByChat.get(c.id) ?? null,
      kind: "text",
      body: c.lastMessagePreview,
      mediaUrl: null,
      replyToId: null,
      replyPreview: null,
      forwardedFrom: null,
      views: 0,
      edited: false,
      deleted: false,
      blockHeight: null,
      blockHash: null,
      reactions: [],
      createdAt: c.lastMessageAt?.toISOString() ?? new Date().toISOString(),
    } as MessageDTO);
  }

  // A'zolarni chat bo'yicha guruhlash (har chat uchun ko'pi bilan 3 qator kelgan)
  const membersByChat = new Map<string, UserLite[]>();
  for (const r of memberRows) {
    const lite: UserLite = {
      id: r.user_id,
      username: r.username,
      name: r.name,
      avatarUrl: r.avatar_url,
      verified: Boolean(r.verified),
      premium: Boolean(r.premium),
      status: r.status,
    };
    const arr = membersByChat.get(r.chat_id) ?? [];
    arr.push(lite);
    membersByChat.set(r.chat_id, arr);
  }

  return chatRows.map((chat) => {
    const all = membersByChat.get(chat.id) ?? [];
    // TASK 2: direct — faqat peer; group/channel — birinchi 3 a'zo
    // (membersCount chat qatoridan keladi; to'liq ro'yxat info sahifasida).
    const members = chat.type === "direct" ? all.filter((m) => m.id !== userId) : all.slice(0, 3);
    const peer = chat.type === "direct" ? (members[0] ?? null) : null;
    const membership = membershipByChatId.get(chat.id);
    const now = Date.now();
    return {
      id: chat.id,
      type: chat.type,
      title: chat.title ?? peer?.name ?? "Chat",
      avatarUrl: chat.avatarUrl ?? peer?.avatarUrl ?? null,
      about: chat.about,
      membersCount: chat.membersCount,
      isPublic: Boolean((chat as unknown as { isPublic?: boolean }).isPublic),
      members,
      peer,
      lastMessage: lastMap.get(chat.id) ?? null,
      unread: unreadMap.get(chat.id) ?? 0,
      pinned: membership?.pinned ?? false,
      muted: membership?.muted ?? false,
      typing: false,
      lastMessageAt: chat.lastMessageAt?.toISOString() ?? null,
      lastActiveAgo: now,
    } as ChatDTO;
  });
}

/** Feed cursor paginatsiyasi (TASK 5): offset o'rniga createdAt cursor.
 *  TASK 9 (perf): short/story seriyalari IZOHLARSIZ; feed — 2 ta izoh preview. */
export async function fetchPostsCursor(
  userId: string,
  kind: "feed" | "short" | "story",
  opts: { before?: string; limit?: number; authorId?: string } = {},
): Promise<{ posts: PostDTO[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  const key = `postcur:${kind}:${userId}:${opts.before ?? ""}:${opts.authorId ?? ""}:${limit}`;
  return memo(key, 10_000, async () => {
    const conds = [eq(posts.kind, kind), eq(posts.deleted, false)];
    if (opts.authorId) conds.push(eq(posts.authorId, opts.authorId));
    if (opts.before) conds.push(sql`${posts.createdAt} < ${new Date(opts.before)}`);
    const rows = await db
      .select()
      .from(posts)
      .where(and(...conds))
      .orderBy(desc(posts.createdAt))
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    // TASK 9: feed — izohlar preview (max 2); short/story — izohlar umuman yuklanmaydi
    const serialized = await serializePostsPage(userId, page, { comments: kind === "feed" ? "preview" : "none" });
    return {
      posts: serialized,
      nextCursor: hasMore && page.length ? page[page.length - 1]!.createdAt.toISOString() : null,
    };
  });
}

/** TASK 9 (perf): kuzatuvlar to'plami — foydalanuvchi bo'yicha 30s kesh
 *  (har feed so'rovida follows so'rovi takrorlanmaydi). */
const followSetMemo = new Map<string, { at: number; set: Set<string> }>();
async function followSet(userId: string): Promise<Set<string>> {
  const hit = followSetMemo.get(userId);
  if (hit && Date.now() - hit.at < 30_000) return hit.set;
  const rows = await db.select({ followingId: follows.followingId }).from(follows).where(eq(follows.followerId, userId));
  const set = new Set(rows.map((r) => r.followingId));
  followSetMemo.set(userId, { at: Date.now(), set });
  if (followSetMemo.size > 500) {
    const oldest = [...followSetMemo.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
    for (const [k] of oldest) followSetMemo.delete(k);
  }
  return set;
}

async function serializePostsPage(userId: string, rows: (typeof posts.$inferSelect)[], opts: { comments?: "preview" | "none" } = {}): Promise<PostDTO[]> {
  const mode = opts.comments ?? "preview";
  if (!rows.length) return [];
  const authorMap = await loadUsers(rows.map((r) => r.authorId));
  const postIds = rows.map((r) => r.id);
  const [likeRows, followingSet, commentRows] = await Promise.all([
    db.select().from(likes).where(and(inArray(likes.targetId, postIds), eq(likes.userId, userId), eq(likes.targetType, "post"))),
    followSet(userId),
    // TASK 9: izohlar muallifi bilan BITTA join so'rov (aloqhida loadUsers yo'q);
    // har post uchun eng oxirgi 2 izoh (preview) — JS tomonda kesiladi.
    mode === "none"
      ? Promise.resolve([])
      : db
          .select({ c: comments, username: users.username, name: users.name, avatarUrl: users.avatarUrl, verified: users.verified, premium: users.premium, status: users.status })
          .from(comments)
          .innerJoin(users, eq(users.id, comments.userId))
          .where(inArray(comments.postId, postIds))
          .orderBy(desc(comments.createdAt))
          .limit(postIds.length * 2 + 20),
  ]);
  const likedSet = new Set(likeRows.map((l) => l.targetId));
  const commentMap = new Map<string, CommentDTO[]>();
  if (mode !== "none") {
    for (const r of commentRows) {
      const c = r.c;
      const arr = commentMap.get(c.postId) ?? [];
      if (arr.length >= 2) continue; // preview: max 2
      const dto: CommentDTO = {
        id: c.id,
        postId: c.postId,
        body: c.body,
        likesCount: c.likesCount,
        liked: false,
        createdAt: c.createdAt.toISOString(),
        user: { id: c.userId, username: r.username, name: r.name, avatarUrl: r.avatarUrl, verified: Boolean(r.verified), premium: Boolean(r.premium), status: r.status },
      };
      arr.unshift(dto);
      commentMap.set(c.postId, arr);
    }
  }
  return rows.map<PostDTO>((p) => {
    const author = authorMap.get(p.authorId);
    return {
      id: p.id,
      kind: p.kind,
      caption: p.caption,
      mediaUrl: p.mediaUrl,
      thumbUrl: p.thumbUrl,
      mediaType: p.mediaType,
      location: p.location,
      music: p.music,
      hashtags: p.hashtags ?? [],
      durationSec: p.durationSec,
      views: p.views,
      likesCount: p.likesCount,
      commentsCount: p.commentsCount,
      sharesCount: p.sharesCount,
      liked: likedSet.has(p.id),
      saved: false,
      author: author
        ? userLite(author, { isFollowing: followingSet.has(author.id) })
        : { id: p.authorId, username: "user", name: "Foydalanuvchi", avatarUrl: null, verified: false, premium: false, status: "offline" },
      comments: commentMap.get(p.id) ?? [],
      blockHash: p.blockHash,
      createdAt: p.createdAt.toISOString(),
    };
  });
}

export async function fetchPosts(userId: string, kind: "feed" | "short" | "story", opts: { limit?: number; offset?: number; authorId?: string } = {}) {
  const key = `posts:${kind}:${userId}:${opts.limit ?? 24}:${opts.offset ?? 0}:${opts.authorId ?? ""}`;
  return memo(key, kind === "story" ? 25_000 : 10_000, () => fetchPostsRaw(userId, kind, opts));
}

async function fetchPostsRaw(userId: string, kind: "feed" | "short" | "story", opts: { limit?: number; offset?: number; authorId?: string } = {}) {
  const conds = [eq(posts.kind, kind)];
  if (opts.authorId) conds.push(eq(posts.authorId, opts.authorId));
  if (kind === "story") conds.push(or(sql`${posts.expiresAt} is null`, gt(posts.expiresAt, new Date()))!);
  const rows = await db
    .select()
    .from(posts)
    .where(and(...conds))
    .orderBy(desc(posts.createdAt))
    .limit(opts.limit ?? 24)
    .offset(opts.offset ?? 0);
  if (!rows.length) return [] as PostDTO[];

  // TASK 9: story — yengil serializer (2 so'rov: posts + mualliflar);
  // feed — izoh preview; short — izohsiz (3 so'rov).
  if (kind === "story") return serializePostsStory(rows);
  return serializePostsPage(userId, rows, { comments: kind === "feed" ? "preview" : "none" });
}

/**
 * TASK 9 (perf): bir postning TO'LIQ izohlari (izoh oynasi uchun).
 * Mualliflar bitta join bilan — alohida loadUsers yo'q.
 */
export async function serializePostComments(postId: string, currentUserId: string): Promise<CommentDTO[]> {
  const rows = await db
    .select({ c: comments, u: users })
    .from(comments)
    .innerJoin(users, eq(users.id, comments.userId))
    .where(eq(comments.postId, postId))
    .orderBy(desc(comments.createdAt))
    .limit(200);
  return rows
    .reverse()
    .map<CommentDTO>((r) => ({
      id: r.c.id,
      postId: r.c.postId,
      body: r.c.body,
      likesCount: r.c.likesCount,
      liked: false,
      createdAt: r.c.createdAt.toISOString(),
      user: userLite(r.u),
    }));
}

/**
 * TASK 9 (perf): story uchun yengil seriyalizator.
 * Story kartalarida izoh/layk ko'rsatilmaydi — comments/likes/follows so'rovlari
 * umuman ishlamaydi. Jami: posts(1) + mualliflar(1) = 2 DB so'rov.
 */
async function serializePostsStory(rows: (typeof posts.$inferSelect)[]): Promise<PostDTO[]> {
  const authorMap = await loadUsers(rows.map((r) => r.authorId));
  return rows.map<PostDTO>((p) => {
    const author = authorMap.get(p.authorId);
    return {
      id: p.id,
      kind: p.kind,
      caption: p.caption,
      mediaUrl: p.mediaUrl,
      thumbUrl: p.thumbUrl,
      mediaType: p.mediaType,
      location: p.location,
      music: p.music,
      hashtags: p.hashtags ?? [],
      durationSec: p.durationSec,
      views: p.views,
      likesCount: p.likesCount,
      commentsCount: p.commentsCount,
      sharesCount: p.sharesCount,
      liked: false,
      saved: false,
      author: author
        ? userLite(author)
        : { id: p.authorId, username: "user", name: "Foydalanuvchi", avatarUrl: null, verified: false, premium: false, status: "offline" },
      comments: [],
      blockHash: p.blockHash,
      createdAt: p.createdAt.toISOString(),
    };
  });
}

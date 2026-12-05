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

export async function fetchChatMessages(chatId: string, userId: string, opts: { since?: string; before?: string; limit?: number }) {
  const conds = [eq(messages.chatId, chatId)];
  if (opts.since) conds.push(gt(messages.createdAt, new Date(opts.since)));
  if (opts.before) conds.push(sql`${messages.createdAt} < ${new Date(opts.before)}`);
  const rows = await db
    .select()
    .from(messages)
    .where(and(...conds))
    .orderBy(desc(messages.createdAt))
    .limit(opts.limit ?? 60);
  rows.reverse();
  return serializeMessages(rows, userId);
}

export async function fetchChats(userId: string): Promise<ChatDTO[]> {
  return memo(`chats:${userId}`, 8_000, () => fetchChatsRaw(userId));
}

async function fetchChatsRaw(userId: string): Promise<ChatDTO[]> {
  const memberships = await db.select().from(chatMembers).where(eq(chatMembers.userId, userId));
  if (!memberships.length) return [];
  const chatIds = memberships.map((m) => m.chatId);
  const chatRows = await db
    .select()
    .from(chats)
    .where(inArray(chats.id, chatIds))
    .orderBy(desc(chats.lastMessageAt));

  const memberRows = await db
    .select({ m: chatMembers, u: users })
    .from(chatMembers)
    .innerJoin(users, eq(users.id, chatMembers.userId))
    .where(inArray(chatMembers.chatId, chatIds));

  const recent = await db
    .select()
    .from(messages)
    .where(inArray(messages.chatId, chatIds))
    .orderBy(desc(messages.createdAt))
    .limit(300);

  const lastByChat = new Map<string, (typeof messages.$inferSelect)[]>();
  for (const m of recent) {
    const arr = lastByChat.get(m.chatId) ?? [];
    if (arr.length < 6) arr.push(m);
    lastByChat.set(m.chatId, arr);
  }

  const unreadRows = await db
    .select({ chatId: messages.chatId, c: sql<number>`count(*)` })
    .from(messages)
    .innerJoin(chatMembers, and(eq(chatMembers.chatId, messages.chatId), eq(chatMembers.userId, userId)))
    .where(
      and(
        inArray(messages.chatId, chatIds),
        sql`${messages.senderId} <> ${userId}`,
        sql`${messages.createdAt} > coalesce(${chatMembers.lastReadAt}, ${chatMembers.joinedAt})`,
      ),
    )
    .groupBy(messages.chatId);
  const unreadMap = new Map(unreadRows.map((r) => [r.chatId, r.c]));

  const lastSerialized = await serializeMessages(
    chatRows.map((c) => lastByChat.get(c.id)?.[0]).filter(Boolean) as (typeof messages.$inferSelect)[],
    userId,
  );
  const lastMap = new Map(lastSerialized.map((m) => [m.chatId, m]));

  return chatRows.map((chat) => {
    const members = memberRows.filter((r) => r.m.chatId === chat.id).map((r) => userLite(r.u));
    const peer = members.find((m) => m.id !== userId) ?? null;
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
      pinned: memberships.find((m) => m.chatId === chat.id)?.pinned ?? false,
      muted: memberships.find((m) => m.chatId === chat.id)?.muted ?? false,
      typing: false,
      lastMessageAt: chat.lastMessageAt?.toISOString() ?? null,
      lastActiveAgo: now,
    } as ChatDTO;
  });
}

export async function fetchPosts(userId: string, kind: "feed" | "short" | "story", opts: { limit?: number; offset?: number; authorId?: string } = {}) {
  const key = `posts:${kind}:${userId}:${opts.limit ?? 24}:${opts.offset ?? 0}:${opts.authorId ?? ""}`;
  return memo(key, kind === "story" ? 25_000 : 15_000, () => fetchPostsRaw(userId, kind, opts));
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

  const authorMap = await loadUsers(rows.map((r) => r.authorId));
  const postIds = rows.map((r) => r.id);

  const [likeRows, followRows, commentRows] = await Promise.all([
    db.select().from(likes).where(and(inArray(likes.targetId, postIds), eq(likes.userId, userId), eq(likes.targetType, "post"))),
    db.select().from(follows).where(eq(follows.followerId, userId)),
    db.select().from(comments).where(inArray(comments.postId, postIds)).orderBy(desc(comments.createdAt)),
  ]);
  const likedSet = new Set(likeRows.map((l) => l.targetId));
  const followingSet = new Set(followRows.map((f) => f.followingId));
  const commentUsers = await loadUsers(commentRows.map((c) => c.userId));
  const commentMap = new Map<string, CommentDTO[]>();
  for (const c of commentRows) {
    const u = commentUsers.get(c.userId);
    const dto: CommentDTO = {
      id: c.id,
      postId: c.postId,
      body: c.body,
      likesCount: c.likesCount,
      liked: false,
      createdAt: c.createdAt.toISOString(),
      user: u ? userLite(u) : { id: c.userId, username: "user", name: "Foydalanuvchi", avatarUrl: null, verified: false, premium: false, status: "offline" },
    };
    const arr = commentMap.get(c.postId) ?? [];
    arr.unshift(dto);
    commentMap.set(c.postId, arr);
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

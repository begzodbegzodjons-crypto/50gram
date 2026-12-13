import { and, asc, count, desc, eq, gt, inArray, like, max, ne, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { insertReturningId } from "@/db/tidb";
import {
  callParticipants,
  calls,
  chatMembers,
  chats,
  contacts,
  liveStreams,
  liveViewers,
  messages,
  reactions,
  userSettings,
  users,
  type Chat,
  type Message,
  type User,
  type UserSettings,
} from "@/db/schema";
import { messagePreview } from "./format";

export type ChatSummary = {
  id: number;
  kind: string;
  title: string;
  username: string | null;
  description: string;
  emoji: string;
  avatarColor: string;
  avatarUrl: string | null;
  verified: boolean;
  isLive: boolean;
  liveTitle: string | null;
  unread: number;
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  role: string;
  at: number;
  preview: string;
  previewKind: string;
  ownLast: boolean;
  readLast: boolean;
  peerId: number | null;
  peerOnline: boolean;
  peerLastSeen: number | null;
};

export type ReactionView = { emoji: string; count: number; mine: boolean };

type MessageLite = {
  id: number;
  chatId: number;
  senderId: number | null;
  body: string;
  kind: string;
  mediaUrl: string | null;
  fileName: string | null;
  fileSize: string | null;
  meta: Record<string, string | number | boolean> | null;
  replyToId: number | null;
  forwardedFrom: string | null;
  editedAt: Date | null;
  createdAt: Date;
};

/**
 * Yengil xabar ustunlari: data URL (5-9 MB base64) so'rov javobida HECH QACHON
 * to'liq yuborilmaydi — o'rniga /m/<id> havolasi qaytadi (brauzer abadiy keshlaydi).
 * Polling/sync payload'ini 50-100 baravar kichiklashtiradi — TiDB RU tejamkor.
 */
export const messageLiteColumns = {
  id: messages.id,
  chatId: messages.chatId,
  senderId: messages.senderId,
  body: messages.body,
  kind: messages.kind,
  mediaUrl: sql<string | null>`case when ${messages.mediaUrl} is null then null when left(${messages.mediaUrl}, 5) = 'data:' then concat('/m/', ${messages.id}) else ${messages.mediaUrl} end`,
  fileName: messages.fileName,
  fileSize: messages.fileSize,
  meta: messages.meta,
  replyToId: messages.replyToId,
  forwardedFrom: messages.forwardedFrom,
  editedAt: messages.editedAt,
  createdAt: messages.createdAt,
};

export type MessageView = {
  id: number;
  /** Xabar qaysi suhbatga tegishli (sync oqimi uchun) */
  chatId?: number;
  body: string;
  kind: string;
  mediaUrl: string | null;
  fileName: string | null;
  fileSize: string | null;
  meta: Record<string, string | number | boolean> | null;
  createdAt: number;
  senderId: number | null;
  senderName: string;
  senderEmoji: string;
  senderColor: string;
  own: boolean;
  forwardedFrom: string | null;
  edited: boolean;
  read: boolean;
  replyTo: { name: string; body: string; kind: string } | null;
  reactions: ReactionView[];
};

export type MemberView = {
  userId: number;
  name: string;
  username: string;
  emoji: string;
  avatarColor: string;
  role: string;
  bio: string;
  verified: boolean;
  lastSeenAt: number;
  online: boolean;
};

export type ChatPageData = {
  chat: Chat;
  members: MemberView[];
  myRole: string;
  canPost: boolean;
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  messages: MessageView[];
  liveStreamId: number | null;
  liveSlug: string | null;
};

export type CallSummary = {
  id: number;
  chatId: number;
  title: string;
  emoji: string;
  avatarColor: string;
  kind: string;
  status: string;
  duration: number;
  at: number;
  outgoing: boolean;
  initiatorName: string;
};

export type LiveSummary = {
  id: number;
  slug: string;
  title: string;
  description: string;
  coverUrl: string | null;
  status: string;
  quality: string;
  peakViewers: number;
  viewers: number;
  startedAt: number;
  endedAt: number | null;
  hostId: number;
  hostName: string;
  hostEmoji: string;
  hostColor: string;
  chatId: number;
  chatTitle: string;
};

const DEFAULT_SETTINGS = (userId: number): UserSettings => ({
  userId,
  theme: "dark",
  accent: "moviy",
  wallpaper: "tungi",
  fontSize: 15,
  density: "qulay",
  bubbleRadius: 18,
  animations: true,
  compactSidebar: false,
  sounds: true,
  notifyMessages: true,
  notifyCalls: true,
  notifyLive: true,
  readReceipts: true,
  showLastSeen: "hamma",
  whoCanCall: "hamma",
  whoCanMessage: "hamma",
  autoDownload: true,
  saveToGallery: false,
  twoStep: false,
  translations: true,
  streamQuality: "1080p",
  streamNotify: true,
  streamRecord: false,
  language: "uz",
  updatedAt: new Date(),
});

export async function getSettings(userId: number): Promise<UserSettings> {
  try {
    const rows = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
    if (rows[0]) return rows[0];
    // INSERT IGNORE ekvivalenti (MySQL): dublikat bo'lsa mavjud qator qoladi
    await db
      .insert(userSettings)
      .values({ userId })
      .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
    const created = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
    return created[0] ?? DEFAULT_SETTINGS(userId);
  } catch {
    return DEFAULT_SETTINGS(userId);
  }
}

// Sync har ~8 sekundda lastSeen yangilaydi — 90s oyna aniq "online" holat beradi
const isOnline = (lastSeen: Date | null) => !!lastSeen && Date.now() - new Date(lastSeen).getTime() < 90_000;

export async function getChatSummaries(userId: number): Promise<ChatSummary[]> {
  const rows = await db
    .select({ chat: chats, member: chatMembers })
    .from(chatMembers)
    .innerJoin(chats, eq(chats.id, chatMembers.chatId))
    .where(eq(chatMembers.userId, userId));

  if (rows.length === 0) return [];
  const chatIds = rows.map((row) => row.chat.id);

  // Har suhbatning oxirgi xabari — MAX(id) bilan bitta tez so'rov
  // (avval 800 ta xabar o'qilardi — katta bazada bu juda sekin edi)
  const lastIdRows = await db
    .select({ chatId: sql<number>`messages.chat_id`, mid: max(messages.id) })
    .from(messages)
    .where(and(inArray(messages.chatId, chatIds), eq(messages.deleted, false)))
    .groupBy(messages.chatId);
  const lastIds = lastIdRows.map((row) => Number(row.mid)).filter((id) => id > 0);

  const lastByChat = new Map<number, Pick<MessageLite, "id" | "chatId" | "senderId" | "kind" | "body" | "createdAt">>();
  if (lastIds.length > 0) {
    const lastRows = await db
      .select({ id: messages.id, chatId: messages.chatId, senderId: messages.senderId, kind: messages.kind, body: messages.body, createdAt: messages.createdAt })
      .from(messages)
      .where(inArray(messages.id, lastIds));
    for (const message of lastRows) lastByChat.set(message.chatId, message);
  }

  let unreadByChat = new Map<number, number>();
  let maxReadByChat = new Map<number, number>();
  try {
    const unreadRows = await db
      .select({ chatId: messages.chatId, cnt: count() })
      .from(messages)
      .innerJoin(chatMembers, and(eq(chatMembers.chatId, messages.chatId), eq(chatMembers.userId, userId)))
      .where(and(eq(messages.deleted, false), or(sql`messages.sender_id is null`, ne(messages.senderId, userId)), sql`${messages.createdAt} > ${chatMembers.lastReadAt}`))
      .groupBy(messages.chatId);
    unreadByChat = new Map(unreadRows.map((row) => [Number(row.chatId), Number(row.cnt)]));

    const readRows = await db
      .select({ chatId: chatMembers.chatId, lastRead: max(chatMembers.lastReadAt) })
      .from(chatMembers)
      .where(and(ne(chatMembers.userId, userId), inArray(chatMembers.chatId, chatIds)))
      .groupBy(chatMembers.chatId);
    maxReadByChat = new Map(
      readRows.map((row) => [Number(row.chatId), row.lastRead ? new Date(row.lastRead).getTime() : 0]),
    );
  } catch {
    // statistika mavjud bo'lmasa ham ro'yxat ishlaydi
  }

  const dmChatIds = rows.filter((row) => row.chat.kind === "dm").map((row) => row.chat.id);
  const peerByChat = new Map<number, User>();
  if (dmChatIds.length > 0) {
    const peerRows = await db
      .select({ chatId: chatMembers.chatId, user: users })
      .from(chatMembers)
      .innerJoin(users, eq(users.id, chatMembers.userId))
      .where(and(inArray(chatMembers.chatId, dmChatIds), ne(chatMembers.userId, userId)));
    for (const peer of peerRows) peerByChat.set(peer.chatId, peer.user);
  }

  const summaries = rows.map(({ chat, member }) => {
    const last = lastByChat.get(chat.id);
    const peer = peerByChat.get(chat.id) ?? null;
    const at = last ? new Date(last.createdAt).getTime() : new Date(chat.createdAt).getTime();
    const ownLast = !!last && last.senderId === userId;
    const maxRead = maxReadByChat.get(chat.id) ?? 0;
    return {
      id: chat.id,
      kind: chat.kind,
      title: chat.kind === "dm" && peer ? peer.name : chat.title,
      username: chat.username,
      description: chat.description,
      emoji: chat.kind === "dm" && peer ? peer.emoji : chat.emoji,
      avatarColor: chat.kind === "dm" && peer ? peer.avatarColor : chat.avatarColor,
      avatarUrl: chat.kind === "dm" && peer ? peer.avatarUrl : chat.avatarUrl,
      verified: chat.verified,
      isLive: chat.isLive,
      liveTitle: chat.liveTitle,
      unread: unreadByChat.get(chat.id) ?? 0,
      pinned: member.pinned,
      muted: member.muted,
      archived: member.archived,
      role: member.role,
      at,
      preview: last ? messagePreview(last.kind, last.body) : "Hozircha xabar yo'q",
      previewKind: last?.kind ?? "matn",
      ownLast,
      readLast: ownLast ? maxRead >= at : false,
      peerId: peer?.id ?? null,
      peerOnline: peer ? isOnline(peer.lastSeenAt) : false,
      peerLastSeen: peer ? new Date(peer.lastSeenAt).getTime() : null,
    } satisfies ChatSummary;
  });

  return summaries.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.at - a.at;
  });
}

export async function getUnreadTotal(userId: number): Promise<number> {
  try {
    const summaries = await getChatSummaries(userId);
    return summaries.reduce((total, chat) => total + chat.unread, 0);
  } catch {
    return 0;
  }
}

export type IncrementalMessages = {
  messages: MessageView[];
  canPost: boolean;
  isLive: boolean;
  members: number;
};

/** Polling uchun yengil: faqat `after` id'dan keyingi yangi xabarlar. */
export async function getNewMessages(
  chatId: number,
  userId: number,
  after: number,
): Promise<IncrementalMessages | null> {
  const memberRows = await db
    .select({ member: chatMembers, user: users })
    .from(chatMembers)
    .innerJoin(users, eq(users.id, chatMembers.userId))
    .where(eq(chatMembers.chatId, chatId));
  const mine = memberRows.find((row) => row.user.id === userId);
  if (!mine) return null;

  const chatRows = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
  const chat = chatRows[0];
  if (!chat) return null;

  const newRows =
    after > 0
      ? await db
          .select(messageLiteColumns)
          .from(messages)
          .where(and(eq(messages.chatId, chatId), gt(messages.id, after), eq(messages.deleted, false)))
          .orderBy(asc(messages.id))
          .limit(80)
      : [];

  const ids = newRows.map((message) => message.id);
  const reactionRows = ids.length > 0 ? await db.select().from(reactions).where(inArray(reactions.messageId, ids)) : [];
  const reactionMap = new Map<number, ReactionView[]>();
  for (const reaction of reactionRows) {
    const list = reactionMap.get(reaction.messageId) ?? [];
    const existing = list.find((item) => item.emoji === reaction.emoji);
    if (existing) {
      existing.count += 1;
      existing.mine = existing.mine || reaction.userId === userId;
    } else {
      list.push({ emoji: reaction.emoji, count: 1, mine: reaction.userId === userId });
    }
    reactionMap.set(reaction.messageId, list);
  }

  const replyIds = [...new Set(newRows.map((message) => message.replyToId).filter((id): id is number => !!id))];
  const replyRows = replyIds.length > 0
    ? await db
        .select({ id: messages.id, senderId: messages.senderId, body: messages.body, kind: messages.kind })
        .from(messages)
        .where(inArray(messages.id, replyIds))
    : [];
  const replyMap = new Map(replyRows.map((row) => [row.id, row]));

  const userMap = new Map(memberRows.map((row) => [row.user.id, row.user]));
  const peer = chat.kind === "dm" ? (memberRows.find((row) => row.user.id !== userId)?.user ?? null) : null;

  const views: MessageView[] = newRows.map((message) => {
    const sender = message.senderId ? userMap.get(message.senderId) : null;
    const reply = message.replyToId ? replyMap.get(message.replyToId) : null;
    const replySender = reply?.senderId ? userMap.get(reply.senderId) : null;
    return {
      id: message.id,
      chatId: chat.id,
      body: message.body,
      kind: message.kind,
      mediaUrl: message.mediaUrl,
      fileName: message.fileName,
      fileSize: message.fileSize,
      meta: message.meta ?? null,
      createdAt: new Date(message.createdAt).getTime(),
      senderId: message.senderId,
      senderName: sender?.name ?? (peer?.name ?? chat.title),
      senderEmoji: sender?.emoji ?? "👤",
      senderColor: sender?.avatarColor ?? chat.avatarColor,
      own: message.senderId === userId,
      forwardedFrom: message.forwardedFrom,
      edited: !!message.editedAt,
      read: false,
      replyTo: reply
        ? {
            name: replySender?.name ?? "Xabar",
            body: messagePreview(reply.kind, reply.body),
            kind: reply.kind,
          }
        : null,
      reactions: reactionMap.get(message.id) ?? [],
    };
  });

  const myRole = mine.member.role;
  return {
    messages: views,
    canPost: chat.kind === "kanal" || chat.kind === "xizmat" ? myRole === "egasi" || myRole === "admin" : true,
    isLive: chat.isLive,
    members: memberRows.length,
  };
}

export async function getChatPageData(chatId: number, userId: number): Promise<ChatPageData | null> {
  const chatRows = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
  const chat = chatRows[0];
  if (!chat) return null;

  const memberRows = await db
    .select({ member: chatMembers, user: users })
    .from(chatMembers)
    .innerJoin(users, eq(users.id, chatMembers.userId))
    .where(eq(chatMembers.chatId, chatId));

  const myMembership = memberRows.find((row) => row.user.id === userId);
  if (!myMembership) return null;

  const rawMessages = await db
    .select(messageLiteColumns)
    .from(messages)
    .where(and(eq(messages.chatId, chatId), eq(messages.deleted, false)))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(160);

  const ordered = [...rawMessages].reverse();
  const messageIds = ordered.map((message) => message.id);
  const reactionRows =
    messageIds.length > 0
      ? await db.select().from(reactions).where(inArray(reactions.messageId, messageIds))
      : [];

  const reactionMap = new Map<number, ReactionView[]>();
  for (const reaction of reactionRows) {
    const list = reactionMap.get(reaction.messageId) ?? [];
    const existing = list.find((item) => item.emoji === reaction.emoji);
    if (existing) {
      existing.count += 1;
      existing.mine = existing.mine || reaction.userId === userId;
    } else {
      list.push({ emoji: reaction.emoji, count: 1, mine: reaction.userId === userId });
    }
    reactionMap.set(reaction.messageId, list);
  }

  const replyIds = [...new Set(ordered.map((message) => message.replyToId).filter((id): id is number => !!id))];
  const replyRows =
    replyIds.length > 0
      ? await db
          .select({ id: messages.id, senderId: messages.senderId, body: messages.body, kind: messages.kind })
          .from(messages)
          .where(inArray(messages.id, replyIds))
      : [];
  const replyMap = new Map(replyRows.map((row) => [row.id, row]));

  const userMap = new Map(memberRows.map((row) => [row.user.id, row.user]));
  // Xabar mualliflari bir so'rovda (N+1 so'rov o'rniga — tezlik uchun)
  const missingSenderIds = [
    ...new Set(ordered.map((message) => message.senderId).filter((id): id is number => !!id && !userMap.has(id))),
  ];
  if (missingSenderIds.length > 0) {
    const senderRows = await db.select().from(users).where(inArray(users.id, missingSenderIds));
    for (const sender of senderRows) userMap.set(sender.id, sender);
  }

  const peer = chat.kind === "dm" ? (memberRows.find((row) => row.user.id !== userId)?.user ?? null) : null;
  const otherReads = memberRows
    .filter((row) => row.user.id !== userId)
    .map((row) => new Date(row.member.lastReadAt).getTime());
  const maxOtherRead = otherReads.length > 0 ? Math.max(...otherReads) : 0;

  const views: MessageView[] = ordered.map((message) => {
    const sender = message.senderId ? userMap.get(message.senderId) : null;
    const reply = message.replyToId ? replyMap.get(message.replyToId) : null;
    const replySender = reply?.senderId ? userMap.get(reply.senderId) : null;
    const createdAt = new Date(message.createdAt).getTime();
    const own = message.senderId === userId;
    return {
      id: message.id,
      chatId: chat.id,
      body: message.body,
      kind: message.kind,
      mediaUrl: message.mediaUrl,
      fileName: message.fileName,
      fileSize: message.fileSize,
      meta: message.meta ?? null,
      createdAt,
      senderId: message.senderId,
      senderName: sender?.name ?? (peer?.name ?? chat.title),
      senderEmoji: sender?.emoji ?? "👤",
      senderColor: sender?.avatarColor ?? chat.avatarColor,
      own,
      forwardedFrom: message.forwardedFrom,
      edited: !!message.editedAt,
      read: own ? maxOtherRead >= createdAt : false,
      replyTo: reply
        ? {
            name: replySender?.name ?? "Xabar",
            body: messagePreview(reply.kind, reply.body),
            kind: reply.kind,
          }
        : null,
      reactions: reactionMap.get(message.id) ?? [],
    };
  });

  const myRole = myMembership.member.role;
  const canPost =
    chat.kind === "kanal" || chat.kind === "xizmat" ? myRole === "egasi" || myRole === "admin" : true;

  const liveRow = await db
    .select({ id: liveStreams.id, slug: liveStreams.slug })
    .from(liveStreams)
    .where(and(eq(liveStreams.chatId, chat.id), eq(liveStreams.status, "jonli")))
    .orderBy(desc(liveStreams.startedAt))
    .limit(1);

  return {
    chat,
    members: memberRows.map(({ member, user }) => ({
      userId: user.id,
      name: user.name,
      username: user.username,
      emoji: user.emoji,
      avatarColor: user.avatarColor,
      role: member.role,
      bio: user.bio,
      verified: user.verified,
      lastSeenAt: new Date(user.lastSeenAt).getTime(),
      online: isOnline(user.lastSeenAt),
    })),
    myRole,
    canPost,
    pinned: myMembership.member.pinned,
    muted: myMembership.member.muted,
    archived: myMembership.member.archived,
    messages: views,
    liveStreamId: liveRow[0]?.id ?? null,
    liveSlug: liveRow[0]?.slug ?? null,
  };
}

export async function markChatRead(chatId: number, userId: number): Promise<void> {
  await db
    .update(chatMembers)
    .set({ lastReadAt: new Date() })
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)));
}

export async function getCallsForUser(userId: number): Promise<CallSummary[]> {
  const memberships = await db.select({ chatId: chatMembers.chatId }).from(chatMembers).where(eq(chatMembers.userId, userId));
  const chatIds = memberships.map((row) => row.chatId);
  if (chatIds.length === 0) return [];
  const rows = await db
    .select({ call: calls, chat: chats, initiator: users })
    .from(calls)
    .innerJoin(chats, eq(chats.id, calls.chatId))
    .innerJoin(users, eq(users.id, calls.initiatorId))
    .where(inArray(calls.chatId, chatIds))
    .orderBy(desc(calls.startedAt))
    .limit(50);

  return rows.map(({ call, chat, initiator }) => ({
    id: call.id,
    chatId: call.chatId,
    title: chat.title,
    emoji: chat.emoji,
    avatarColor: chat.avatarColor,
    kind: call.kind,
    status: call.status,
    duration: call.duration,
    at: new Date(call.startedAt).getTime(),
    outgoing: call.initiatorId === userId,
    initiatorName: initiator.name,
  }));
}

export async function getContactsForUser(userId: number): Promise<MemberView[]> {
  const rows = await db
    .select({ user: users })
    .from(contacts)
    .innerJoin(users, eq(users.id, contacts.contactId))
    .where(and(eq(contacts.userId, userId), ne(users.id, userId)))
    .orderBy(asc(users.name));
  return rows.map(({ user }) => ({
    userId: user.id,
    name: user.name,
    username: user.username,
    emoji: user.emoji,
    avatarColor: user.avatarColor,
    role: "aloqa",
    bio: user.bio,
    verified: user.verified,
    lastSeenAt: new Date(user.lastSeenAt).getTime(),
    online: isOnline(user.lastSeenAt),
  }));
}

export async function getDiscoverUsers(userId: number) {
  const rows = await db.select().from(users).where(ne(users.id, userId)).orderBy(asc(users.name));
  const contactRows = await db.select({ contactId: contacts.contactId }).from(contacts).where(eq(contacts.userId, userId));
  const contactIds = new Set(contactRows.map((row) => row.contactId));
  return rows.map((user) => ({
    userId: user.id,
    name: user.name,
    username: user.username,
    emoji: user.emoji,
    avatarColor: user.avatarColor,
    bio: user.bio,
    verified: user.verified,
    online: isOnline(user.lastSeenAt),
    isContact: contactIds.has(user.id),
  }));
}

export async function getMyChatOptions(userId: number) {
  const rows = await db
    .select({ chat: chats, role: chatMembers.role })
    .from(chatMembers)
    .innerJoin(chats, eq(chats.id, chatMembers.chatId))
    .where(and(eq(chatMembers.userId, userId), inArray(chats.kind, ["guruh", "kanal"])))
    .orderBy(asc(chats.title));
  return rows.map(({ chat, role }) => ({ id: chat.id, title: chat.title, kind: chat.kind, emoji: chat.emoji, role }));
}

export async function getLiveStreams(): Promise<LiveSummary[]> {
  const rows = await db
    .select({ stream: liveStreams, host: users, chat: chats })
    .from(liveStreams)
    .innerJoin(users, eq(users.id, liveStreams.hostId))
    .innerJoin(chats, eq(chats.id, liveStreams.chatId))
    .orderBy(desc(liveStreams.startedAt))
    .limit(30);

  const counts = await db
    .select({ streamId: liveViewers.streamId, total: count() })
    .from(liveViewers)
    .groupBy(liveViewers.streamId);
  const countMap = new Map(counts.map((row) => [row.streamId, Number(row.total)]));

  return rows.map(({ stream, host, chat }) => ({
    id: stream.id,
    slug: stream.slug,
    title: stream.title,
    description: stream.description,
    coverUrl: stream.coverUrl,
    status: stream.status,
    quality: stream.quality,
    peakViewers: stream.peakViewers,
    viewers: countMap.get(stream.id) ?? 0,
    startedAt: new Date(stream.startedAt).getTime(),
    endedAt: stream.endedAt ? new Date(stream.endedAt).getTime() : null,
    hostId: stream.hostId,
    hostName: host.name,
    hostEmoji: host.emoji,
    hostColor: host.avatarColor,
    chatId: stream.chatId,
    chatTitle: chat.title,
  }));
}

export async function getLiveStream(slug: string) {
  const rows = await db
    .select({ stream: liveStreams, host: users, chat: chats })
    .from(liveStreams)
    .innerJoin(users, eq(users.id, liveStreams.hostId))
    .innerJoin(chats, eq(chats.id, liveStreams.chatId))
    .where(eq(liveStreams.slug, slug))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const viewerRows = await db
    .select({ user: users, joinedAt: liveViewers.joinedAt })
    .from(liveViewers)
    .innerJoin(users, eq(users.id, liveViewers.userId))
    .where(eq(liveViewers.streamId, row.stream.id));
  return {
    id: row.stream.id,
    slug: row.stream.slug,
    title: row.stream.title,
    description: row.stream.description,
    coverUrl: row.stream.coverUrl,
    status: row.stream.status,
    quality: row.stream.quality,
    peakViewers: row.stream.peakViewers,
    startedAt: new Date(row.stream.startedAt).getTime(),
    endedAt: row.stream.endedAt ? new Date(row.stream.endedAt).getTime() : null,
    hostId: row.stream.hostId,
    hostName: row.host.name,
    hostEmoji: row.host.emoji,
    hostColor: row.host.avatarColor,
    chatId: row.stream.chatId,
    chatTitle: row.chat.title,
    chatEmoji: row.chat.emoji,
    viewers: viewerRows.map(({ user }) => ({
      userId: user.id,
      name: user.name,
      emoji: user.emoji,
      avatarColor: user.avatarColor,
    })),
  };
}

export async function getLiveStreamById(id: number) {
  const rows = await db.select({ slug: liveStreams.slug }).from(liveStreams).where(eq(liveStreams.id, id)).limit(1);
  return rows[0]?.slug ?? null;
}

export async function getCallRoom(callId: number, userId: number) {
  const rows = await db
    .select({ call: calls, chat: chats, initiator: users })
    .from(calls)
    .innerJoin(chats, eq(chats.id, calls.chatId))
    .innerJoin(users, eq(users.id, calls.initiatorId))
    .where(eq(calls.id, callId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const memberships = await db
    .select({ role: chatMembers.role })
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, row.call.chatId), eq(chatMembers.userId, userId)))
    .limit(1);
  if (memberships.length === 0) return null;

  const participants = await db
    .select({ user: users, participant: callParticipants })
    .from(callParticipants)
    .innerJoin(users, eq(users.id, callParticipants.userId))
    .where(eq(callParticipants.callId, callId));

  return {
    id: row.call.id,
    chatId: row.call.chatId,
    chatTitle: row.chat.title,
    chatEmoji: row.chat.emoji,
    kind: row.call.kind,
    status: row.call.status,
    duration: row.call.duration,
    startedAt: new Date(row.call.startedAt).getTime(),
    initiatorId: row.call.initiatorId,
    initiatorName: row.initiator.name,
    initiatorEmoji: row.initiator.emoji,
    initiatorColor: row.initiator.avatarColor,
    myStatus: participants.find((entry) => entry.user.id === userId)?.participant.status ?? null,
    peerId: participants.find((entry) => entry.user.id !== userId)?.user.id ?? null,
    peerName: participants.find((entry) => entry.user.id !== userId)?.user.name ?? row.initiator.name,
    peerEmoji: participants.find((entry) => entry.user.id !== userId)?.user.emoji ?? row.initiator.emoji,
    peerColor:
      participants.find((entry) => entry.user.id !== userId)?.user.avatarColor ?? row.initiator.avatarColor,
    participants: participants.map(({ user, participant }) => ({
      userId: user.id,
      name: user.name,
      emoji: user.emoji,
      avatarColor: user.avatarColor,
      status: participant.status,
    })),
  };
}

export async function getUsersForCall(userId: number) {
  const [contactsList, discover] = await Promise.all([getContactsForUser(userId), getDiscoverUsers(userId)]);
  return [...contactsList, ...discover.filter((user) => !user.isContact).map((user) => ({
    userId: user.userId,
    name: user.name,
    username: user.username,
    emoji: user.emoji,
    avatarColor: user.avatarColor,
    role: "yangi",
    bio: user.bio,
    verified: user.verified,
    lastSeenAt: 0,
    online: user.online,
  }))].filter((user) => user.userId !== userId);
}

export async function searchEverything(userId: number, query: string) {
  const term = `%${query.trim()}%`;
  // Telefon bo'yicha qidirish: raqam bo'laklari (+998..., 998 90 123 45 67, 901234567)
  // saqlangan +998901234567 ichida substring sifatida mos keladi.
  const phoneDigits = query.replace(/\D/g, "");
  const phoneTerm = phoneDigits.length >= 4 ? `%${phoneDigits}%` : null;
  if (query.trim().length < 1) return { chats: [], messages: [], users: [], public: [] };
  const memberships = await db.select({ chatId: chatMembers.chatId }).from(chatMembers).where(eq(chatMembers.userId, userId));
  const chatIds = memberships.map((row) => row.chatId);
  if (chatIds.length === 0) return { chats: [], messages: [], users: [], public: [] };

  const [chatRows, messageRows, userRows, publicRows] = await Promise.all([
    // Mening suhbatlarim ichidan nom bo'yicha
    db
      .select({ id: chats.id, title: chats.title, emoji: chats.emoji, kind: chats.kind, color: chats.avatarColor })
      .from(chats)
      .where(and(inArray(chats.id, chatIds), like(chats.title, term)))
      .limit(12),
    // Mening suhbatlarim ichidan xabar matni bo'yicha
    db
      .select({ id: messages.id, chatId: messages.chatId, body: messages.body, kind: messages.kind, createdAt: messages.createdAt, chatTitle: chats.title, chatEmoji: chats.emoji, chatColor: chats.avatarColor })
      .from(messages)
      .innerJoin(chats, eq(chats.id, messages.chatId))
      .where(
        and(
          inArray(messages.chatId, chatIds),
          eq(messages.deleted, false),
          or(like(messages.body, term), like(messages.fileName, term)),
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(20),
    // Foydalanuvchilar (ism yoki login bo'yicha) — bir-birini topish uchun
    db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        emoji: users.emoji,
        color: users.avatarColor,
        bio: users.bio,
        verified: users.verified,
        lastSeenAt: users.lastSeenAt,
      })
      .from(users)
      .where(
        and(
          ne(users.id, userId),
          or(
            like(users.name, term),
            like(users.username, term),
            ...(phoneTerm ? [like(users.phone, phoneTerm)] : []),
          ),
        ),
      )
      .orderBy(asc(users.name))
      .limit(8),
    // Ochiq kanallar va guruhlar (a'zo bo'lmaganlar) — ochib qo'shilish uchun
    db
      .select({
        id: chats.id,
        title: chats.title,
        username: chats.username,
        emoji: chats.emoji,
        kind: chats.kind,
        color: chats.avatarColor,
        description: chats.description,
        verified: chats.verified,
        isLive: chats.isLive,
      })
      .from(chats)
      .where(
        and(
          inArray(chats.kind, ["guruh", "kanal"]),
          notInArray(chats.id, chatIds),
          or(like(chats.title, term), like(chats.username, term), like(chats.description, term)),
        ),
      )
      .limit(8),
  ]);

  const publicIds = publicRows.map((row) => row.id);
  const memberCounts = new Map<number, number>();
  if (publicIds.length > 0) {
    const counts = await db
      .select({ chatId: chatMembers.chatId, total: count() })
      .from(chatMembers)
      .where(inArray(chatMembers.chatId, publicIds))
      .groupBy(chatMembers.chatId);
    for (const row of counts) memberCounts.set(Number(row.chatId), Number(row.total));
  }

  return {
    chats: chatRows,
    messages: messageRows.map((message) => ({
      id: message.id,
      chatId: message.chatId,
      chatTitle: message.chatTitle,
      chatEmoji: message.chatEmoji,
      chatColor: message.chatColor,
      body: message.body,
      kind: message.kind,
      at: new Date(message.createdAt).getTime(),
    })),
    users: userRows.map((user) => ({
      id: user.id,
      name: user.name,
      username: user.username,
      emoji: user.emoji,
      color: user.color,
      bio: user.bio,
      verified: user.verified,
      online: isOnline(user.lastSeenAt),
    })),
    public: publicRows.map((chat) => ({
      id: chat.id,
      title: chat.title,
      username: chat.username,
      emoji: chat.emoji,
      kind: chat.kind,
      color: chat.color,
      description: chat.description,
      verified: chat.verified,
      isLive: chat.isLive,
      members: memberCounts.get(chat.id) ?? 0,
    })),
  };
}

export async function getOrCreateSavedChat(userId: number): Promise<number> {
  const existing = await db
    .select({ id: chats.id })
    .from(chats)
    .where(and(eq(chats.ownerId, userId), eq(chats.kind, "saqlangan")))
    .limit(1);
  if (existing[0]) return existing[0].id;
  const chatId = await insertReturningId(chats, {
    kind: "saqlangan",
    title: "Saqlangan xabarlar",
    description: "Faqat siz ko'radigan shaxsiy xotira.",
    emoji: "🔖",
    avatarColor: "#3b9bff",
    ownerId: userId,
  });
  await db.insert(chatMembers).values({ chatId, userId, role: "egasi" }).onDuplicateKeyUpdate({ set: { chatId: sql`chat_id` } });
  return chatId;
}

export async function getOrCreateDirectChat(userId: number, peerId: number): Promise<number | null> {
  const mine = await db.select({ chatId: chatMembers.chatId }).from(chatMembers).where(eq(chatMembers.userId, userId));
  const myChatIds = mine.map((row) => row.chatId);
  if (myChatIds.length > 0) {
    const existing = await db
      .select({ id: chats.id })
      .from(chats)
      .innerJoin(chatMembers, eq(chatMembers.chatId, chats.id))
      .where(and(eq(chats.kind, "dm"), inArray(chats.id, myChatIds), eq(chatMembers.userId, peerId)))
      .limit(1);
    if (existing[0]) return existing[0].id;
  }
  const peerRows = await db.select().from(users).where(eq(users.id, peerId)).limit(1);
  const peer = peerRows[0];
  if (!peer) return null;
  const chatId = await insertReturningId(chats, {
    kind: "dm",
    title: peer.name,
    emoji: peer.emoji,
    avatarColor: peer.avatarColor,
    ownerId: userId,
    description: peer.bio,
  });
  await db.insert(chatMembers).values([
    { chatId, userId, role: "egasi" },
    { chatId, userId: peerId, role: "azo" },
  ]);
  return chatId;
}

export async function ensureUserWorkspace(userId: number): Promise<void> {
  await getOrCreateSavedChat(userId);
  const serviceRows = await db.select().from(users).where(eq(users.username, "xodim")).limit(1);
  if (serviceRows[0]) {
    await getOrCreateDirectChat(userId, serviceRows[0].id);
  }
}

/**
 * CPU-limitga qarshi lazy ish maydoni (Cloudflare Workers bepul: 10ms CPU/so'rov).
 * Ro'yxatdan o'tish so'roviga jadval yaratish yuki tegmaydi — ish maydoni
 * birinchi sahifa renderida yaratiladi va isolate ichida keshlanadi:
 *  - tez yo'l: saqlangan suhbat bor → 1 indeksli SELECT, boshqa hech narsa;
 *  - yangi foydalanuvchi: 2 ta INSERT (saved chat + a'zolik) — xodim suhbati
 *    keyingi renderlarda avtomatik qo'shiladi (CPU tenglashtirish uchun bosqichma).
 * Qaytaradi: { created: true } — faqat shu renderda ish maydoni YARATILDI
 * (layout shu holatda og'ir so'rovlarni o'tkazib yuboradi).
 */
const workspaceReady = new Set<number>();

export async function ensureWorkspaceLazy(userId: number): Promise<{ created: boolean }> {
  if (workspaceReady.has(userId)) return { created: false };
  const existing = await db
    .select({ id: chats.id })
    .from(chats)
    .where(and(eq(chats.ownerId, userId), eq(chats.kind, "saqlangan")))
    .limit(1);
  if (existing[0]) {
    workspaceReady.add(userId);
    return { created: false };
  }
  await getOrCreateSavedChat(userId);
  workspaceReady.add(userId);
  return { created: true };
}

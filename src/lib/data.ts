import { and, asc, count, desc, eq, gt, inArray, like, max, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db, pool } from "@/db";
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
  /** DM qarshi tomonining onlayn holati (maxfiylik hisobga olingan) */
  peerOnline?: boolean | null;
  peerLastSeen?: number | null;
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

/** Sozlamalar keshi (isolate, 10s) — layout har renderda so'raydi. */
const settingsCache = new Map<number, { value: UserSettings; exp: number }>();

/** Sozlamalar saqlanganda keshni darhol tozalash. */
export function invalidateSettingsCache(userId: number): void {
  settingsCache.delete(userId);
}

export async function getSettings(userId: number): Promise<UserSettings> {
  // 10s isolate kesh — layout har renderda sozlamalarni so'raydi (CPU himoyasi)
  const cached = settingsCache.get(userId);
  if (cached && cached.exp > Date.now()) return cached.value;
  try {
    const rows = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
    if (rows[0]) {
      settingsCache.set(userId, { value: rows[0], exp: Date.now() + 10_000 });
      return rows[0];
    }
    // INSERT IGNORE ekvivalenti (MySQL): dublikat bo'lsa mavjud qator qoladi
    await db
      .insert(userSettings)
      .values({ userId })
      .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
    const created = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
    const value = created[0] ?? DEFAULT_SETTINGS(userId);
    settingsCache.set(userId, { value, exp: Date.now() + 10_000 });
    return value;
  } catch {
    return DEFAULT_SETTINGS(userId);
  }
}

// Sync har ~8 sekundda lastSeen yangilaydi — 90s oyna aniq "online" holat beradi
const isOnline = (lastSeen: Date | null) => !!lastSeen && Date.now() - new Date(lastSeen).getTime() < 90_000;

/**
 * A'ZOLIKLAR KESHI (isolate, 15s) — eng ko'p takrorlanadigan so'rov:
 * sync uzun-poll (har ~11s har foydalanuvchi) va qidiruv har marta
 * chat_members jadvalini yuradi. 15s kesh bu so'rovni sezilarli kamaytiradi.
 * Yangi suhbat ochilganda server action sahifani yangilaydi — 15s kechikish
 * faqat polling ko'rinishiga ta'sir qiladi, funksionallik buzilmaydi.
 */
const membershipCache = new Map<number, { ids: number[]; exp: number }>();

export async function myChatIds(userId: number): Promise<number[]> {
  const cached = membershipCache.get(userId);
  if (cached && cached.exp > Date.now()) return cached.ids;
  const rows = await db.select({ chatId: chatMembers.chatId }).from(chatMembers).where(eq(chatMembers.userId, userId));
  const ids = rows.map((row) => row.chatId);
  if (membershipCache.size > 500) membershipCache.clear();
  membershipCache.set(userId, { ids, exp: Date.now() + 15_000 });
  return ids;
}

/** Yangi a'zolik qo'shilganda/chiquvda keshni DARHOL tozalash (polling kutmasin). */
export function invalidateMyChatIds(userId: number): void {
  membershipCache.delete(userId);
}

/* ---------- Maxfiylik sozlamalari (Telegram mantiqi) ---------- */

export type PeerPrivacy = {
  showLastSeen: string;
  readReceipts: boolean;
  whoCanCall: string;
  whoCanMessage: string;
};

/** Berilgan foydalanuvchilarning maxfiylik sozlamalari — BITTA XOM so'rov (CPU-limitga mos). */
export async function getPrivacyMap(userIds: number[]): Promise<Map<number, PeerPrivacy>> {
  const map = new Map<number, PeerPrivacy>();
  const ids = [...new Set(userIds)].filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return map;
  try {
    const placeholders = ids.map(() => "?").join(",");
    const rows = (await pool.execute(
      `select user_id, show_last_seen, read_receipts, who_can_call, who_can_message from user_settings where user_id in (${placeholders})`,
      ids,
    )) as unknown as Array<{
      user_id: number;
      show_last_seen: string;
      read_receipts: number | boolean;
      who_can_call: string;
      who_can_message: string;
    }>;
    for (const row of rows ?? []) {
      map.set(Number(row.user_id), {
        showLastSeen: row.show_last_seen,
        readReceipts: !!row.read_receipts,
        whoCanCall: row.who_can_call,
        whoCanMessage: row.who_can_message,
      });
    }
  } catch {
    /* sozlama yozuvi yo'q — standart (hamma ko'radi) */
  }
  return map;
}

/** Kontakt bog'lanish tekshiruvi — xom SQL (CPU-limitga mos). */
export async function isContactOf(ownerId: number, contactId: number): Promise<boolean> {
  try {
    const rows = (await pool.execute("select 1 from contacts where user_id = ? and contact_id = ? limit 1", [
      ownerId,
      contactId,
    ])) as unknown as Array<unknown>;
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

/**
 * Telegram mantiqi: "oxirgi faollik" ko'rinishiga qarab onlayn holat yashiriladi.
 *  - hamma → ko'rinadi; hech_kim → yashirinadi;
 *  - kontaktlar → faqat qarshi tomon meni kontaktlarida saqlab bo'lsa ko'rinadi.
 */
export async function visibleLastSeen(
  peerId: number,
  viewerId: number,
  privacy: PeerPrivacy | undefined,
): Promise<{ online: boolean; lastSeenAt: number | null }> {
  const rows = await db.select().from(users).where(eq(users.id, peerId)).limit(1);
  const peer = rows[0];
  if (!peer) return { online: false, lastSeenAt: null };
  const mode = privacy?.showLastSeen ?? "hamma";
  if (mode === "hech_kim") return { online: false, lastSeenAt: null };
  if (mode === "kontaktlar") {
    const link = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.userId, peerId), eq(contacts.contactId, viewerId)))
      .limit(1);
    if (link.length === 0) return { online: false, lastSeenAt: null };
  }
  return { online: isOnline(peer.lastSeenAt), lastSeenAt: new Date(peer.lastSeenAt).getTime() };
}

/* ---------- Qo'ng'iroq mantiqi (Telegram kabi) ---------- */

/**
 * Jiringlayotgan (javob berilmagan) qo'ng'iroqlarni avtomatik yopadi:
 * holat → "o_tkazildi", takliflar → "chiqdi", suhbatga tizim xabari tushadi.
 * XOM SQL + AWAIT qilib chaqiriladi — Workers'da kutilmagan promislar javob
 * bilan bekor qilinadi, shuning uchun await SHART (Telegram mantiqi).
 *
 * TEZLIK HIMoyasi: bu tozalash HAR sync so'rovida DB'ga yurmasligi kerak —
 * isolate xotirasida 12s da bir marta bajariladi (qo'ng'iroq 60s muddati
 * bilan solishtirganda ≤12s kechikish sezilmaydi, CPU/DB yuklamasi keskin tushadi).
 */
const STALE_SWEEP_INTERVAL_MS = 12_000;
let lastStaleSweepAt = 0;

export async function expireStaleCalls(): Promise<void> {
  const now = Date.now();
  if (now - lastStaleSweepAt < STALE_SWEEP_INTERVAL_MS) return;
  lastStaleSweepAt = now;
  try {
    const stale = (await pool.execute(
      `select c.id, c.chat_id, c.kind from calls c
       where c.status = 'jiringlamoqda' and c.started_at < now(3) - interval 60 second
       limit 10`,
    )) as unknown as Array<{ id: number; chat_id: number; kind: string }>;
    if (!Array.isArray(stale) || stale.length === 0) return;
    for (const call of stale) {
      await pool.execute(
        "update calls set status = 'o_tkazildi', ended_at = now(3) where id = ? and status = 'jiringlamoqda'",
        [call.id],
      );
      await pool.execute(
        "update call_participants set status = 'chiqdi' where call_id = ? and status = 'taklif'",
        [call.id],
      );
      await pool.execute(
        "insert into messages (chat_id, sender_id, kind, body, created_at) values (?, null, 'tizim', ?, now(3))",
        [call.chat_id, `${call.kind === "video" ? "Video" : "Ovozli"} qo'ng'iroqqa javob berilmadi`],
      );
    }
  } catch {
    /* tozalash muhim emas */
  }
}

/**
 * SUHBAT RO'YXATI KESHI (isolate, 4s) — getChatSummaries har SSR sahifa
 * renderida (layout), har server action javobida va sync yangi xabar
 * payloadida chaqiriladi. 4s kesh takroriy hisoblashni butunlay yo'q qiladi
 * (Workers bepul reja CPU limitiga qarshi). Yangililik: yangi xabar
 * kelganda keyingi sync (~1.5s) ro'yxatni to'liq yangilab beradi.
 */
const chatSummaryCache = new Map<number, { data: ChatSummary[]; exp: number }>();

export async function getChatSummaries(userId: number): Promise<ChatSummary[]> {
  const cached = chatSummaryCache.get(userId);
  if (cached && cached.exp > Date.now()) return cached.data;
  const data = await computeChatSummaries(userId);
  if (chatSummaryCache.size > 200) chatSummaryCache.clear();
  chatSummaryCache.set(userId, { data, exp: Date.now() + 4_000 });
  return data;
}

async function computeChatSummaries(userId: number): Promise<ChatSummary[]> {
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

    // O'qilganlik belgisi: faqat "o'qilganlik"ni yoqqan a'zolar hisobga olinadi — XOM SQL (CPU-limitga mos)
    const phAll = chatIds.map(() => "?").join(",");
    const readRows = (await pool.execute(
      `select m.chat_id, max(m.last_read_at) as last_read from chat_members m
        join user_settings s on s.user_id = m.user_id and s.read_receipts = 1
       where m.user_id <> ? and m.chat_id in (${phAll}) group by m.chat_id`,
      [userId, ...chatIds],
    )) as unknown as Array<{ chat_id: number; last_read: string | Date }>;
    maxReadByChat = new Map(
      (readRows ?? []).map((row) => [Number(row.chat_id), row.last_read ? new Date(row.last_read).getTime() : 0]),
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

  // Maxfiylik: DM qarshi tomonlari — BITTA XOM so'rov (sozlama + kim meni kontaktida saqlagan)
  const dmPeerIds = [...new Set([...peerByChat.values()].map((user) => user.id))];
  const peerPrivacyMap = new Map<number, PeerPrivacy>();
  const peersSeeMe = new Set<number>();
  if (dmPeerIds.length > 0) {
    try {
      const phPeers = dmPeerIds.map(() => "?").join(",");
      const rows = (await pool.execute(
        `select u.id as user_id, coalesce(s.show_last_seen, 'hamma') as show_last_seen,
                exists(select 1 from contacts c where c.user_id = u.id and c.contact_id = ?) as sees_me
           from users u left join user_settings s on s.user_id = u.id
          where u.id in (${phPeers})`,
        [userId, ...dmPeerIds],
      )) as unknown as Array<{ user_id: number; show_last_seen: string; sees_me: number | boolean }>;
      for (const row of rows ?? []) {
        const pid = Number(row.user_id);
        peerPrivacyMap.set(pid, {
          showLastSeen: row.show_last_seen,
          readReceipts: true,
          whoCanCall: "hamma",
          whoCanMessage: "hamma",
        });
        if (row.sees_me) peersSeeMe.add(pid);
      }
    } catch {
      /* kontakt/sozlama jadvallari bo'lmasa — standart ko'rinish */
    }
  }

  const summaries = rows.map(({ chat, member }) => {
    const last = lastByChat.get(chat.id);
    const peer = peerByChat.get(chat.id) ?? null;
    const at = last ? new Date(last.createdAt).getTime() : new Date(chat.createdAt).getTime();
    const ownLast = !!last && last.senderId === userId;
    const maxRead = maxReadByChat.get(chat.id) ?? 0;
    // Maxfiylik: qarshi tomon "oxirgi faollik"ni yashirgan bo'lsa — onlayn holat ko'rinmaydi
    const peerPrivacy = peerPrivacyMap.get(peer?.id ?? 0);
    const lastSeenVisible = !peer || (peerPrivacy?.showLastSeen ?? "hamma") === "hamma" || (peerPrivacy?.showLastSeen === "kontaktlar" && peersSeeMe.has(peer.id));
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
      peerOnline: peer && lastSeenVisible ? isOnline(peer.lastSeenAt) : false,
      peerLastSeen: peer && lastSeenVisible ? new Date(peer.lastSeenAt).getTime() : null,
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

  // O'qilganlik belgisi (Telegram mantiqi) — faqat YANGI XABAR bor bo'lsa hisoblanadi (CPU tejamkor);
  // qarshi tomon "o'qilganlik belgisi"ni o'chirgan bo'lsa — uning o'qishi ko'rsatilmaydi.
  let maxOtherRead = 0;
  if (newRows.length > 0) {
    const otherIds = memberRows.filter((row) => row.user.id !== userId).map((row) => row.user.id);
    if (otherIds.length > 0) {
      try {
        const phOther = otherIds.map(() => "?").join(",");
        const readRows = (await pool.execute(
          `select m.last_read_at as last_read from chat_members m
            join user_settings s on s.user_id = m.user_id and s.read_receipts = 1
           where m.chat_id = ? and m.user_id in (${phOther})`,
          [chatId, ...otherIds],
        )) as unknown as Array<{ last_read: string | Date }>;
        for (const row of readRows ?? []) {
          const time = row.last_read ? new Date(row.last_read).getTime() : 0;
          if (time > maxOtherRead) maxOtherRead = time;
        }
      } catch {
        /* standart: o'qilmagan */
      }
    }
  }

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
      read: message.senderId === userId ? maxOtherRead >= new Date(message.createdAt).getTime() : false,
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

  // Maxfiylik (Telegram mantiqi) — BITTA XOM so'rov (CPU-limitga mos):
  //  - o'qilganlik belgisi — faqat qarshi tomon "o'qilganlik"ni yoqgan bo'lsa ko'rinadi;
  //  - DM nomi — qarshi tomonning JORIY ismi;
  //  - onlayn holat — "oxirgi faollik" sozlamasiga bog'liq.
  const others = memberRows.filter((row) => row.user.id !== userId);
  const privacyMap = new Map<number, PeerPrivacy>();
  let maxOtherRead = 0;
  let peerSeenVisible = false;
  if (others.length > 0) {
    try {
      const otherIds = others.map((row) => row.user.id);
      const phOthers = otherIds.map(() => "?").join(",");
      const rows = (await pool.execute(
        `select u.id as user_id, coalesce(s.show_last_seen, 'hamma') as show_last_seen,
                coalesce(s.read_receipts, 1) as read_receipts,
                exists(select 1 from contacts c where c.user_id = u.id and c.contact_id = ?) as sees_me,
                m.last_read_at as last_read_at
           from users u
           left join user_settings s on s.user_id = u.id
           left join chat_members m on m.user_id = u.id and m.chat_id = ?
          where u.id in (${phOthers})`,
        [userId, chatId, ...otherIds],
      )) as unknown as Array<{
        user_id: number;
        show_last_seen: string;
        read_receipts: number | boolean;
        sees_me: number | boolean;
        last_read_at: string | Date | null;
      }>;
      const peerId0 = peer?.id ?? 0;
      for (const row of rows ?? []) {
        const pid = Number(row.user_id);
        privacyMap.set(pid, {
          showLastSeen: row.show_last_seen,
          readReceipts: !!row.read_receipts,
          whoCanCall: "hamma",
          whoCanMessage: "hamma",
        });
        if (row.read_receipts && row.last_read_at) {
          const time = new Date(row.last_read_at).getTime();
          if (time > maxOtherRead) maxOtherRead = time;
        }
        if (pid === peerId0 && row.sees_me) peerSeenVisible = true;
      }
    } catch {
      /* sozlama bo'lmasa — standart */
    }
  }
  const peerPrivacy = peer ? privacyMap.get(peer.id) : undefined;
  peerSeenVisible = !!peer && ((peerPrivacy?.showLastSeen ?? "hamma") === "hamma" || (peerPrivacy?.showLastSeen === "kontaktlar" && peerSeenVisible));
  // DM sarlavhasi doim yangi ism bilan ko'rsatiladi
  const chatView = chat.kind === "dm" && peer ? { ...chat, title: peer.name, emoji: peer.emoji, avatarColor: peer.avatarColor, description: peer.bio } : chat;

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
    chat: chatView,
    members: memberRows.map(({ member, user }) => ({
      userId: user.id,
      name: user.name,
      username: user.username,
      emoji: user.emoji,
      avatarColor: user.avatarColor,
      role: member.role,
      bio: user.bio,
      verified: user.verified,
      lastSeenAt: user.id === userId || (privacyMap.get(user.id)?.showLastSeen ?? "hamma") === "hamma" ? new Date(user.lastSeenAt).getTime() : 0,
      online: user.id === userId || (privacyMap.get(user.id)?.showLastSeen ?? "hamma") === "hamma" ? isOnline(user.lastSeenAt) : false,
    })),
    myRole,
    canPost,
    pinned: myMembership.member.pinned,
    muted: myMembership.member.muted,
    archived: myMembership.member.archived,
    messages: views,
    liveStreamId: liveRow[0]?.id ?? null,
    liveSlug: liveRow[0]?.slug ?? null,
    peerOnline: peer ? (peerSeenVisible ? isOnline(peer.lastSeenAt) : false) : null,
    peerLastSeen: peer ? (peerSeenVisible ? new Date(peer.lastSeenAt).getTime() : null) : null,
  };
}

export async function markChatRead(chatId: number, userId: number): Promise<void> {
  await db
    .update(chatMembers)
    .set({ lastReadAt: new Date() })
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)));
}

export async function getCallsForUser(userId: number): Promise<CallSummary[]> {
  const chatIds = await myChatIds(userId);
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

/** Jami qo'ng'iroqlar soni — XOM SQL (CPU-limitga mos, sahifa statistikasi uchun). */
export async function getCallCountForUser(userId: number): Promise<number> {
  try {
    const rows = (await pool.execute(
      "select count(*) as total from calls c join chat_members m on m.chat_id = c.chat_id where m.user_id = ?",
      [userId],
    )) as unknown as Array<{ total: number | string }>;
    return Number(rows?.[0]?.total ?? 0);
  } catch {
    return 0;
  }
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
    /** Suhbat qabul qilingan vaqt — taymer SHU vaqtdan boshlanadi (Telegram mantiqi) */
    answeredAt: row.call.answeredAt ? new Date(row.call.answeredAt).getTime() : null,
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

/**
 * Qidiruv matni normalizatsiyasi (Telegram mantiqi):
 *   • KATTA-KICHIK harf farqi yo'q (lower).
 *   • O'zbekcha apostrof variantlari bir xil: oʻ (U+02BB), o' (U+0027),
 *     o' (U+2018/2019), o` (backtick), o´ — HAMMASI "'" ga keltiriladi.
 */
function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u02BB\u02BC\u2018\u2019\u0060\u00B4']/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const APOSTROF_CHARS = ["'", "\u02BB", "\u02BC", "\u2018", "\u2019", "\u0060", "\u00B4"] as const;

/**
 * Token'ning barcha apostrof variantlari: "yo'ldosheva" → [yo', yoʻ, yoʼ, yo', yo', yo`, yo´].
 * Mantiq: bazada "Yo'ldosheva" saqlangan bo'lsa, foydalanuvchi "Yoʻldosheva" deb yozsa ham
 * topilishi kerak. TiDB `char()` funksiyasi bilan REPLACE zanjiri collation xatolarini
 * berdi — shuning uchun variantlar JS tomonda tayyorlanadi (SQL toza qoladi).
 */
function tokenVariants(token: string): string[] {
  const hasApostrof = APOSTROF_CHARS.some((c) => token.includes(c));
  if (!hasApostrof) return [token];
  const base = normalizeSearchText(token);
  return Array.from(new Set([base, ...APOSTROF_CHARS.map((c) => base.replace(/'/g, c))]));
}

/** Bitta ustun uchun variantlar bo'yicha LIKE shartlari. */
function likeVariants(column: unknown, variants: string[]): SQL[] {
  return variants.map((variant) => like(sql`lower(${column})`, `%${variant}%`));
}

/**
 * Ko'p so'zli qidiruv (Telegram mantiqi): "Valiyev Ali", "ali valiyev", "Ali V"
 * — HAR BIR so'z mos kelishi kerak (AND), har so'z ism/login/raqamning istalgan
 * qismiga mos keladi (OR). Bitta so'zli holat ham shu funksiya bilan ishlaydi.
 */
function userMatchConditions(tokens: string[], selfId: number): SQL {
  const perToken = tokens.map((token) => {
    const variants = tokenVariants(token);
    const digits = token.replace(/\D/g, "");
    const phoneL = digits.length >= 4 ? `%${digits}%` : null;
    return or(
      ...likeVariants(users.name, variants),
      ...likeVariants(users.username, variants),
      ...(phoneL ? [like(users.phone, phoneL)] : []),
    );
  });
  // tokenlar har doim >= 1 bo'lgani uchun and() natijasi SQL bo'ladi
  return and(ne(users.id, selfId), ...perToken) as SQL;
}

export async function searchEverything(userId: number, query: string) {
  const trimmed = query.trim();
  if (trimmed.length < 1) return { chats: [], messages: [], users: [], public: [] };

  // MANTIQ (Telegram kabi): qidiruv KATTA-KICHIK harfga va apostrof turiga bog'liq emas.
  // TiDB'da ba'zi jadvallar utf8mb4_bin collation'da yaratilgan bo'lishi mumkin —
  // shuning uchun har doim `lower(kolonna) like lower('%term%')` qo'llanadi.
  const normalized = normalizeSearchText(trimmed);
  // Ko'p so'zli qidiruv tokenlari: "Valiyev Ali" → ["valiyev", "ali"] — har so'z mos kelishi kerak
  // (Telegram mantiqi: ism-familiya istalgan tartibda yozilsa topiladi). CPU himoyasi: max 3 so'z.
  const searchTokens = normalized.split(" ").filter((token) => token.length >= 1).slice(0, 3);
  // Telefon bo'yicha qidirish: raqam bo'laklari (+998..., 998 90 123 45 67, 901234567)
  // saqlangan +998901234567 ichida substring sifatida mos keladi.
  const phoneDigits = trimmed.replace(/\D/g, "");
  const phoneTerm = phoneDigits.length >= 4 ? `%${phoneDigits}%` : null;

  // MANTIQ (Telegram): kiritilgan matn FAQAT raqam bo'lsa — bu telefon qidiruvi.
  // Bunday holda bitta yengil so'rov yetarli: faqat foydalanuvchilar qidiriladi
  // (suhbat/xabar/kanal qidiruvi raqam uchun ma'nosiz va Workers bepul rejasining
  // CPU limitiga tekkananda 503 → foydalanuvchi "topilmadi" degan xulosa chiqadi).
  const digitsOnly = phoneTerm !== null && /^[+\d\s\-()]{4,}$/.test(trimmed);
  if (digitsOnly) {
    const userOnly = await db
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
            ...likeVariants(users.name, [normalized]),
            ...likeVariants(users.username, [normalized]),
            ...(phoneTerm ? [like(users.phone, phoneTerm)] : []),
          ),
        ),
      )
      .orderBy(asc(users.name))
      .limit(24);
    return {
      chats: [],
      messages: [],
      public: [],
      users: userOnly
        .map((user) => ({
          id: user.id,
          name: user.name,
          username: user.username,
          emoji: user.emoji,
          color: user.color,
          bio: user.bio,
          verified: user.verified,
          online: isOnline(user.lastSeenAt),
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 10),
    };
  }

  // A'zoliklar keshdan (15s isolate keshi) — har qidiruvda DB yurilmaydi (CPU himoyasi)
  const chatIds = await myChatIds(userId);

  // MANTIQ (Telegram): global qidiruv HAR DOIM ishlaydi — hatto foydalanuvchida
  // hali bitta suhbat bo'lmasa ham (yangi ro'yxatdan o'tganlar darhol do'stlarini topadi).
  // Suhbat/xabar qidiruvi faqat a'zoliklar mavjud bo'lsa bajariladi.
  const hasChats = chatIds.length > 0;

  const chatTitleSel = {
    id: chats.id,
    title: chats.title,
    emoji: chats.emoji,
    kind: chats.kind,
    color: chats.avatarColor,
  };

  const emptyChats: Array<{ id: number; title: string; emoji: string; kind: string; color: string }> = [];
  const emptyMessages: Array<{ id: number; chatId: number; body: string; kind: string; createdAt: Date; chatTitle: string; chatEmoji: string; chatColor: string }> = [];

  const [chatRows, dmPeerRows, messageRows, userRows, publicRows] = await Promise.all([
    // Mening suhbatlarim ichidan nom bo'yicha (ko'p so'zli: har so'z mos kelishi kerak)
    hasChats
      ? db
          .select(chatTitleSel)
          .from(chats)
          .where(and(inArray(chats.id, chatIds), ...searchTokens.flatMap((token) => likeVariants(chats.title, tokenVariants(token)))))
          .limit(8)
      : Promise.resolve(emptyChats),
    // DM suhbatlar qarshi tomonning JORIY ismi bo'yicha (ismni o'zgartirsa ham topiladi)
    hasChats
      ? db
          .select({ ...chatTitleSel, peerName: users.name, peerEmoji: users.emoji, peerColor: users.avatarColor })
          .from(chats)
          .innerJoin(chatMembers, and(eq(chatMembers.chatId, chats.id), ne(chatMembers.userId, userId)))
          .innerJoin(users, eq(users.id, chatMembers.userId))
          .where(and(inArray(chats.id, chatIds), eq(chats.kind, "dm"), ...searchTokens.flatMap((token) => likeVariants(users.name, tokenVariants(token)))))
          .limit(8)
      : Promise.resolve(emptyChats),
    // Mening suhbatlarim ichidan xabar matni bo'yicha
    hasChats
      ? db
          .select({ id: messages.id, chatId: messages.chatId, body: messages.body, kind: messages.kind, createdAt: messages.createdAt, chatTitle: chats.title, chatEmoji: chats.emoji, chatColor: chats.avatarColor })
          .from(messages)
          .innerJoin(chats, eq(chats.id, messages.chatId))
          .where(
            and(
              inArray(messages.chatId, chatIds),
              eq(messages.deleted, false),
              or(
              ...searchTokens.flatMap((token) => likeVariants(messages.body, tokenVariants(token))),
              ...searchTokens.flatMap((token) => likeVariants(sql`coalesce(${messages.fileName}, '')`, tokenVariants(token))),
              ),
            ),
          )
          .orderBy(desc(messages.createdAt))
          .limit(12)
      : Promise.resolve(emptyMessages),
    // Foydalanuvchilar (ism, login, telefon; ko'p so'zli — "Valiyev Ali" ham, "Ali V" ham topadi)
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
      .where(userMatchConditions(searchTokens, userId))
      .orderBy(asc(users.name))
      .limit(24),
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
          ...(hasChats ? [notInArray(chats.id, chatIds)] : []),
          ...searchTokens.flatMap((token) => {
            const variants = tokenVariants(token);
            return [
              or(
                ...likeVariants(chats.title, variants),
                ...likeVariants(sql`coalesce(${chats.username}, '')`, variants),
                ...likeVariants(chats.description, variants),
              ),
            ];
          }),
        ),
      )
      .limit(8),
  ]);

  // RELEVANS (Telegram mantiqi): aniq moslik → boshlanishi → ichida mavjud.
  const relevance = (text: string) => {
    const value = normalizeSearchText(text);
    const term = normalized;
    if (value === term) return 0;
    if (value.startsWith(term)) return 1;
    return 2;
  };

  // Suhbatlar: nom bo'yicha topilganlar + qarshi tomon ismi bo'yicha topilgan DM'lar (dublikatsiz)
  const chatMap = new Map<number, { id: number; title: string; emoji: string; kind: string; color: string }>();
  for (const row of chatRows) chatMap.set(row.id, row);
  for (const row of dmPeerRows as Array<{ id: number; title: string; emoji: string; kind: string; color: string; peerName: string; peerEmoji: string; peerColor: string }>) {
    if (chatMap.has(row.id)) continue;
    chatMap.set(row.id, {
      id: row.id,
      title: row.peerName || row.title,
      emoji: row.peerEmoji || row.emoji,
      kind: row.kind,
      color: row.peerColor || row.color,
    });
  }
  const chatResults = [...chatMap.values()].sort((a, b) => relevance(a.title) - relevance(b.title)).slice(0, 12);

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
    chats: chatResults,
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
    users: userRows
      .map((user) => ({
        id: user.id,
        name: user.name,
        username: user.username,
        emoji: user.emoji,
        color: user.color,
        bio: user.bio,
        verified: user.verified,
        online: isOnline(user.lastSeenAt),
      }))
      .sort((a, b) => {
        const diff = Math.min(relevance(a.name), relevance(a.username)) - Math.min(relevance(b.name), relevance(b.username));
        return diff !== 0 ? diff : a.name.localeCompare(b.name);
      })
      .slice(0, 10),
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
  // A'zoliklar keshdan (15s) — DM yaratish har qidiruv "Yozish" bosilganda ishlaydi
  const mineIds = await myChatIds(userId);
  if (mineIds.length > 0) {
    const existing = await db
      .select({ id: chats.id })
      .from(chats)
      .innerJoin(chatMembers, eq(chatMembers.chatId, chats.id))
      .where(and(eq(chats.kind, "dm"), inArray(chats.id, mineIds), eq(chatMembers.userId, peerId)))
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
  invalidateMyChatIds(userId);
  invalidateMyChatIds(peerId);
  return chatId;
}

export async function ensureUserWorkspace(userId: number): Promise<void> {
  await getOrCreateSavedChat(userId);
}

/**
 * CPU-limitga qarshi lazy ish maydoni (Cloudflare Workers bepul: 10ms CPU/so'rov).
 * Ro'yxatdan o'tish so'roviga jadval yaratish yuki tegmaydi — ish maydoni
 * birinchi sahifa renderida yaratiladi va isolate ichida keshlanadi:
 *  - tez yo'l: saqlangan suhbat bor → 1 indeksli SELECT, boshqa hech narsa;
 *  - yangi foydalanuvchi: 2 ta INSERT (saved chat + a'zolik).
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

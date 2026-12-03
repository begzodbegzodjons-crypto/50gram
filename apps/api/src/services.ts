import type {
  AppNotification,
  Chat,
  ChatType,
  Comment,
  ID,
  Message,
  MessageKind,
  NotificationType,
  Reaction,
  Post,
  Reel,
  Story,
  User,
} from '@50gram/shared';
import { count, execute, queryAll, queryOne, stringId, type Database, type SqlParam } from './db';
import { publish } from './realtime';
import type {
  CommentRow,
  Env,
  LegacyChatMemberRow,
  LegacyChatRow,
  LegacyMessageRow,
  LegacyUserRow,
  NotificationRow,
  PostMediaRow,
  PostRow,
  ReelRow,
  StoryRow,
  UserRow,
} from './types';
import { newId, nowDb, parseReactionCounts, toBool, toIso, toNumber } from './utils';
import { loadLegacyLastMessages, loadLegacyMessages } from './legacy';
import { loadMessageReactions } from './reactions';

/** Eski sxemadagi xom foydalanuvchi qatorini yangi UserRow ko'rinishiga o'tkazadi. */
export function toUserRow(row: LegacyUserRow): UserRow {
  const derived = [row.first_name, row.last_name]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ')
    .trim();
  return {
    id: stringId(row.id),
    phone: row.phone ?? '',
    username: row.username ?? '',
    display_name: derived || row.display_name || '',
    avatar_url: row.avatar_url ?? null,
    bio: row.bio ?? null,
    is_verified: row.is_verified ?? 0,
    online: row.online ?? row.is_online ?? 0,
    last_seen: row.last_seen ?? null,
    created_at: row.created_at ?? null,
  };
}

function isLegacyUserRow(row: UserRow | LegacyUserRow): row is LegacyUserRow {
  return 'first_name' in row || 'is_online' in row || 'last_name' in row;
}

export function userDto(row: UserRow | LegacyUserRow): User {
  const user = isLegacyUserRow(row) ? toUserRow(row) : row;
  return {
    id: stringId(user.id),
    phone: user.phone,
    username: user.username,
    displayName: user.display_name,
    avatarUrl: user.avatar_url,
    bio: user.bio,
    isVerified: toBool(user.is_verified),
    online: toBool(user.online),
    lastSeen: toIso(user.last_seen),
    createdAt: toIso(user.created_at) ?? new Date(0).toISOString(),
  };
}

export async function getLegacyUserRow(database: Database, userId: ID): Promise<LegacyUserRow | null> {
  return queryOne<LegacyUserRow>(database, 'SELECT * FROM nuri.users WHERE id = ? LIMIT 1', [userId]);
}

export async function getLegacyUserByPhone(database: Database, phone: string): Promise<LegacyUserRow | null> {
  return queryOne<LegacyUserRow>(database, 'SELECT * FROM nuri.users WHERE phone = ? ORDER BY id DESC LIMIT 1', [
    phone,
  ]);
}

export async function getUser(database: Database, userId: ID): Promise<User | null> {
  const row = await getLegacyUserRow(database, userId);
  return row ? userDto(row) : null;
}

/** Bir nechta foydalanuvchini bitta so'rov bilan yuklaydi. */
export async function loadUsers(database: Database, ids: ID[]): Promise<Map<ID, User>> {
  const result = new Map<ID, User>();
  const unique = [...new Set(ids)].filter(Boolean);
  for (let offset = 0; offset < unique.length; offset += 100) {
    const chunk = unique.slice(offset, offset + 100);
    if (chunk.length === 0) continue;
    const placeholders = chunk.map(() => '?').join(', ');
    const rows = await queryAll<LegacyUserRow>(
      database,
      `SELECT * FROM nuri.users WHERE id IN (${placeholders})`,
      chunk,
    );
    for (const row of rows) result.set(stringId(row.id), userDto(row));
  }
  return result;
}

export function mapChatType(value: unknown): ChatType {
  if (value === 'channel' || value === '2' || value === 2) return 'channel';
  if (value === 'group' || value === '1' || value === 1) return 'group';
  return 'direct';
}

export function mapMessageKind(value: unknown): MessageKind {
  const kind = String(value ?? '').toLowerCase();
  if (kind === 'image' || kind === 'photo' || kind === 'media_image') return 'image';
  if (kind === 'video' || kind === 'media_video') return 'video';
  if (kind === 'voice' || kind === 'audio' || kind === 'media_audio') return 'voice';
  if (kind === 'file' || kind === 'document') return 'file';
  return 'text';
}

/** Eski jadvalda reply_to yoki reply_to_id ustuni borligini bir marta aniqlaydi. */
type LegacyReplyColumn = 'reply_to_id' | 'reply_to';
let replyColumnPromise: Promise<LegacyReplyColumn> | null = null;

export async function legacyReplyColumn(database: Database): Promise<LegacyReplyColumn> {
  if (!replyColumnPromise) {
    replyColumnPromise = (async () => {
      try {
        await queryAll(database, 'SELECT reply_to_id FROM nuri.messages LIMIT 0');
        return 'reply_to_id';
      } catch {
        return 'reply_to';
      }
    })();
  }
  return replyColumnPromise;
}

/** Xabarlarni har doim bir xil ko'rinishda o'qish uchun ustunlar ro'yxati. */
export async function legacyMessageSelect(database: Database): Promise<string> {
  const replyColumn = await legacyReplyColumn(database);
  return `id, conversation_id, sender_id, ciphertext, iv, is_encrypted, msg_type, media_url,
          ${replyColumn} AS reply_to_id, COALESCE(reactions_json, '{}') AS reactions_json,
          mig_old_id, created_at, edited_at`;
}

export interface MessageDtoOptions {
  includeReply?: boolean;
  users?: Map<ID, User>;
  legacyKey?: string | null;
  /** Xabar bo'yicha oldindan o'qilgan haqiqiy reaksiyalar (bitta so'rovda). */
  reactions?: Reaction[];
}

/**
 * Haqiqiy foydalanuvchi reaksiyalari bilan eski hisobni birlashtiradi.
 * Eski qatorlarda foydalanuvchi ID si yo'q, shuning uchun ularning qoldig'i
 * `userId = emoji` ko'rinishida ko'rsatiladi va ikki marta hisoblanmaydi.
 */
function reactionList(row: LegacyMessageRow, active: Reaction[] = []): Message['reactions'] {
  const result: Message['reactions'] = [...active];
  const realCounts = new Map<string, number>();
  for (const reaction of active) {
    realCounts.set(reaction.emoji, (realCounts.get(reaction.emoji) ?? 0) + 1);
  }
  for (const { emoji, count } of parseReactionCounts(row.reactions_json)) {
    const legacyCount = Math.max(0, count - (realCounts.get(emoji) ?? 0));
    for (let index = 0; index < Math.min(legacyCount, 100); index++) {
      result.push({ userId: emoji, emoji });
    }
  }
  return result;
}

export async function messageDto(
  database: Database,
  row: LegacyMessageRow,
  options: MessageDtoOptions = {},
): Promise<Message> {
  const users = options.users ?? (await loadUsers(database, [stringId(row.sender_id)]));
  const replyValue = row.reply_to_id ?? row.reply_to;
  const replyTo = replyValue === null || replyValue === undefined ? null : stringId(replyValue);
  const body = row.ciphertext ?? row.body ?? '';
  const legacyKey = options.legacyKey ?? row.encryptionKey ?? null;

  const message: Message = {
    id: stringId(row.id),
    chatId: stringId(row.conversation_id),
    senderId: stringId(row.sender_id),
    kind: mapMessageKind(row.msg_type ?? row.kind),
    body,
    mediaUrl: row.media_url ?? null,
    replyTo,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    editedAt: toIso(row.edited_at),
    reactions: reactionList(row, options.reactions),
    sender: users.get(stringId(row.sender_id)),
  };
  if (row.iv !== null && row.iv !== undefined) message.legacyIv = String(row.iv);
  if (row.is_encrypted !== null && row.is_encrypted !== undefined) {
    message.legacyEncrypted = toBool(row.is_encrypted);
  }
  if (legacyKey) message.legacyKey = String(legacyKey);
  if (options.includeReply !== false && replyTo) {
    message.replyMessage = await loadMessage(database, replyTo, { includeReply: false, legacyKey });
  }
  return message;
}

export async function loadMessage(
  database: Database,
  messageId: ID,
  options: { includeReply?: boolean; legacyKey?: string | null } = {},
): Promise<Message | null> {
  const select = await legacyMessageSelect(database);
  const row = await queryOne<LegacyMessageRow>(
    database,
    `SELECT ${select} FROM nuri.messages WHERE id = ? LIMIT 1`,
    [messageId],
  );
  if (!row) return null;
  const reactions = await loadMessageReactions(database, [stringId(row.id)]);
  return messageDto(database, row, {
    includeReply: options.includeReply,
    legacyKey: options.legacyKey,
    reactions: reactions.get(stringId(row.id)),
  });
}

export interface ChatDtoOptions {
  includeKey?: boolean;
}

interface ChatMemberUserRow extends LegacyUserRow {
  cm_chat_id: ID;
}

interface ChatSettingsRow {
  chat_id: ID;
  muted: number | boolean;
  pinned: number | boolean;
  archived: number | boolean;
}

/**
 * Suhbatlar ro'yxati bir necha so'rov bilan yig'iladi. Ilgari har bir suhbat
 * uchun 6-7 ta alohida DB so'rov yuborilgani uchun katta hisoblarda Workers
 * subrequest limiti to'lib, `/api/chats` 500 qaytarar edi. Natijada realtime
 * ulanish ham boshlanmasdi va xabar/qo'ng'iroq boshqa tomonga yetib bormasdi.
 */
export async function chatDtos(
  database: Database,
  rows: LegacyChatRow[],
  viewerId: ID,
  memberships?: Map<ID, LegacyChatMemberRow | null | undefined>,
  options: ChatDtoOptions = {},
): Promise<Chat[]> {
  if (rows.length === 0) return [];
  const chatIds = rows.map((row) => stringId(row.id));
  const placeholders = chatIds.map(() => '?').join(', ');

  const [unreadRows, newLastRows, memberRows, legacyLast, settingsRows] = await Promise.all([
    queryAll<{ conversation_id: ID; c: number | string }>(
      database,
      `SELECT m.conversation_id, COUNT(*) AS c
         FROM nuri.messages m
        INNER JOIN nuri.conversation_members cm
           ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
        WHERE m.sender_id <> ?
          AND CAST(m.id AS UNSIGNED) > CAST(COALESCE(cm.last_read_message_id, 0) AS UNSIGNED)
        GROUP BY m.conversation_id`,
      [viewerId, viewerId],
    ),
    (async () => {
      const select = await legacyMessageSelect(database);
      return queryAll<LegacyMessageRow>(
        database,
        `SELECT ${select} FROM (
           SELECT ${select}, ROW_NUMBER() OVER (PARTITION BY conversation_id ORDER BY id DESC) AS rn
             FROM nuri.messages WHERE conversation_id IN (${placeholders})
         ) t WHERE rn = 1`,
        chatIds,
      );
    })(),
    queryAll<ChatMemberUserRow>(
      database,
      `SELECT cm.conversation_id AS cm_chat_id, u.*
         FROM nuri.conversation_members cm
        INNER JOIN nuri.users u ON u.id = cm.user_id
        WHERE cm.conversation_id IN (${placeholders})
        ORDER BY cm.conversation_id, u.id`,
      chatIds,
    ),
    loadLegacyLastMessages(database, rows),
    queryAll<ChatSettingsRow>(
      database,
      `SELECT chat_id, muted, pinned, archived FROM g2_chat_settings
        WHERE user_id = ? AND chat_id IN (${placeholders})`,
      [viewerId, ...chatIds],
    ).catch(() => [] as ChatSettingsRow[]),
  ]);

  const unreadByChat = new Map(
    unreadRows.map((row) => [stringId(row.conversation_id), Number(row.c) || 0]),
  );
  const settingsByChat = new Map(
    settingsRows.map((row) => [stringId(row.chat_id), row]),
  );
  const newLastByChat = new Map<string, LegacyMessageRow>();
  for (const row of newLastRows) {
    const chatId = stringId(row.conversation_id);
    if (!newLastByChat.has(chatId)) newLastByChat.set(chatId, row);
  }

  const chatMembers = new Map<string, LegacyUserRow[]>();
  const users = new Map<ID, User>();
  for (const row of memberRows) {
    const chatId = stringId(row.cm_chat_id);
    if (!chatMembers.has(chatId)) chatMembers.set(chatId, []);
    chatMembers.get(chatId)!.push(row);
    users.set(stringId(row.id), userDto(row));
  }
  const senderIds = [
    ...newLastRows.map((row) => stringId(row.sender_id)),
    ...[...legacyLast.values()].map((row) => stringId(row.sender_id)),
  ];
  if (senderIds.length > 0) {
    const senders = await loadUsers(database, senderIds);
    for (const [id, user] of senders) users.set(id, user);
  }
  const lastMessageIds = [
    ...newLastRows.map((row) => stringId(row.id)),
    ...[...legacyLast.values()].map((row) => stringId(row.id)),
  ];
  const reactionsByMessage = await loadMessageReactions(database, lastMessageIds);

  const result: Chat[] = [];
  for (const row of rows) {
    const chatId = stringId(row.id);
    const includeKey = options.includeKey !== false && Boolean(memberships?.get(chatId));
    const legacyKey = includeKey && row.key_hex ? String(row.key_hex) : null;

    let lastMessage: Message | null = null;
    const newLast = newLastByChat.get(chatId) ?? null;
    if (newLast) {
      lastMessage = await messageDto(database, newLast, {
        users,
        legacyKey,
        includeReply: false,
        reactions: reactionsByMessage.get(stringId(newLast.id)),
      });
    }
    const oldLast = legacyLast.get(chatId) ?? null;
    if (oldLast) {
      const legacyTime = Date.parse(toIso(oldLast.created_at) ?? '') || 0;
      const newTime = newLast ? Date.parse(toIso(newLast.created_at) ?? '') || 0 : 0;
      if (!lastMessage || legacyTime > newTime) {
        lastMessage = await messageDto(database, oldLast, {
          users,
          legacyKey,
          includeReply: false,
          reactions: reactionsByMessage.get(stringId(oldLast.id)),
        });
      }
    }

    const members = chatMembers.get(chatId) ?? [];
    const settings = settingsByChat.get(chatId);
    const chat: Chat = {
      id: chatId,
      type: mapChatType(row.type),
      title: row.title ?? null,
      avatarUrl: row.avatar_url ?? null,
      ownerId: row.owner_id === null || row.owner_id === undefined ? null : stringId(row.owner_id),
      memberCount:
        row.subscriber_count !== null && row.subscriber_count !== undefined
          ? toNumber(row.subscriber_count)
          : members.length,
      lastMessage,
      unreadCount: unreadByChat.get(chatId) ?? 0,
      pinned: toBool(settings?.pinned),
      muted: toBool(settings?.muted),
      archived: toBool(settings?.archived),
      isPublic: toBool(row.is_public),
      handle: row.handle ?? null,
      category: row.category ?? null,
      createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
      updatedAt: toIso(row.last_message_at ?? row.created_at) ?? new Date(0).toISOString(),
    };
    if (legacyKey) chat.encryptionKey = legacyKey;

    if (chat.type === 'direct') {
      const peerRow = members.find((item) => stringId(item.id) !== viewerId);
      if (peerRow) chat.peer = { ...userDto(peerRow), phone: '' };
    } else {
      chat.members = members.map((item) => ({ ...userDto(item), phone: '' }));
    }
    result.push(chat);
  }
  return result;
}

export async function chatDto(
  database: Database,
  row: LegacyChatRow,
  viewerId: ID,
  member?: LegacyChatMemberRow | null,
  options: ChatDtoOptions = {},
): Promise<Chat> {
  const chatId = stringId(row.id);
  const membership = new Map<ID, LegacyChatMemberRow | null | undefined>();
  if (member) membership.set(chatId, member);
  const chats = await chatDtos(database, [row], viewerId, membership, options);
  if (!chats[0]) throw new Error('Chat not found');
  return chats[0];
}

export async function postDto(database: Database, row: PostRow, viewerId: ID): Promise<Post> {
  const mediaRows = await queryAll<PostMediaRow>(
    database,
    'SELECT * FROM post_media WHERE post_id = ? ORDER BY position ASC, id ASC',
    [row.id],
  );
  const stats = await queryOne<{ likes: number; comments: number; liked: number }>(
    database,
    `SELECT
       (SELECT COUNT(*) FROM post_likes WHERE post_id = ?) AS likes,
       (SELECT COUNT(*) FROM comments WHERE post_id = ?) AS comments,
       EXISTS(SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?) AS liked`,
    [row.id, row.id, row.id, viewerId],
  );
  return {
    id: row.id,
    userId: row.user_id,
    caption: row.caption,
    media: mediaRows.map((media) => ({ url: media.url, type: media.type })),
    location: row.location,
    likesCount: toNumber(stats?.likes),
    commentsCount: toNumber(stats?.comments),
    likedByMe: toBool(stats?.liked),
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    user: (await getUser(database, row.user_id)) ?? undefined,
  };
}

export function commentDto(row: CommentRow, user?: User): Comment {
  return {
    id: row.id,
    postId: row.post_id,
    userId: row.user_id,
    body: row.body,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    user,
  };
}

export async function storyDto(database: Database, row: StoryRow, viewerId: ID): Promise<Story> {
  const viewed = await queryOne<{ present: number }>(
    database,
    'SELECT 1 AS present FROM story_views WHERE story_id = ? AND user_id = ? LIMIT 1',
    [row.id, viewerId],
  );
  return {
    id: row.id,
    userId: row.user_id,
    mediaUrl: row.media_url,
    kind: row.kind,
    caption: row.caption,
    expiresAt: toIso(row.expires_at) ?? new Date(0).toISOString(),
    viewedByMe: viewed !== null,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    user: (await getUser(database, row.user_id)) ?? undefined,
  };
}

export async function reelDto(database: Database, row: ReelRow, viewerId: ID): Promise<Reel> {
  const stats = await queryOne<{ likes: number; liked: number }>(
    database,
    `SELECT
       (SELECT COUNT(*) FROM reel_likes WHERE reel_id = ?) AS likes,
       EXISTS(SELECT 1 FROM reel_likes WHERE reel_id = ? AND user_id = ?) AS liked`,
    [row.id, row.id, viewerId],
  );
  const comments = await count(database, 'SELECT COUNT(*) AS c FROM comments WHERE post_id = ?', [row.id]);
  return {
    id: row.id,
    userId: row.user_id,
    videoUrl: row.video_url,
    caption: row.caption,
    music: row.music,
    likesCount: toNumber(stats?.likes),
    commentsCount: comments,
    viewsCount: toNumber(row.views_count),
    likedByMe: toBool(stats?.liked),
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    user: (await getUser(database, row.user_id)) ?? undefined,
  };
}

export function notificationDto(row: NotificationRow, actor?: User): AppNotification {
  return {
    id: row.id,
    userId: row.user_id,
    actorId: row.actor_id,
    type: row.type,
    entityId: row.entity_id,
    body: row.body,
    isRead: toBool(row.is_read),
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    actor,
  };
}

export interface CreateNotificationInput {
  userId: ID;
  actorId: ID;
  type: NotificationType;
  entityId?: ID | null;
  body: string;
  /** Allaqachon yuklangan actor berilsa, qo'shimcha DB so'rovi qilinmaydi. */
  actor?: User;
}

let notificationsReady = false;

/** Bildirishnomalar yangi `g2_notifications` jadvaliga yoziladi (eski jadvallar o'zgarmaydi). */
async function ensureNotificationTable(database: Database): Promise<void> {
  if (notificationsReady) return;
  await execute(
    database,
    `CREATE TABLE IF NOT EXISTS g2_notifications (
       id VARCHAR(26) NOT NULL PRIMARY KEY,
       user_id VARCHAR(32) NOT NULL,
       actor_id VARCHAR(32) NOT NULL,
       type VARCHAR(24) NOT NULL,
       entity_id VARCHAR(32) NULL,
       body TEXT NOT NULL,
       is_read INT NOT NULL DEFAULT 0,
       created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
       KEY idx_g2_notifications_user_created (user_id, created_at, id),
       KEY idx_g2_notifications_entity (entity_id)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  );
  notificationsReady = true;
}

/** Bildirishni yozadi, actor ma'lumoti bilan WS orqali yuboradi. */
export async function createNotification(
  env: Env,
  database: Database,
  input: CreateNotificationInput,
): Promise<AppNotification | null> {
  if (input.userId === input.actorId) return null;
  const id = newId();
  const createdAt = nowDb();
  await ensureNotificationTable(database);
  await queryAll(
    database,
    `INSERT INTO g2_notifications (id, user_id, actor_id, type, entity_id, body, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    [id, input.userId, input.actorId, input.type, input.entityId ?? null, input.body, createdAt],
  );
  // Yozilgan qatorni qayta o'qish va actor uchun alohida so'rov yuborish
  // xabar yetkazishni sekinlashtirar edi — DTO ni qo'limizdagi ma'lumotdan yasaymiz.
  const notification = notificationDto(
    {
      id,
      user_id: input.userId,
      actor_id: input.actorId,
      type: input.type,
      entity_id: input.entityId ?? null,
      body: input.body,
      is_read: 0,
      created_at: createdAt,
    },
    input.actor ?? (await getUser(database, input.actorId)) ?? undefined,
  );
  await publish(env, { type: 'notification.new', notification }, { userIds: [input.userId] });
  return notification;
}

/** SQL IN sharti uchun faqat placeholderlar yaratadi (qiymatlar parametrlarda). */
export function inClause(ids: ID[]): { sql: string; params: SqlParam[] } {
  return { sql: ids.map(() => '?').join(', '), params: ids };
}

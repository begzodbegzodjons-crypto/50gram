import type {
  AppNotification,
  Chat,
  ChatType,
  Comment,
  ID,
  Message,
  MessageKind,
  NotificationType,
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
import { loadLegacyMessages } from './legacy';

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
}

/** Eski xabardagi emoji->count xaritasi frontend hisobi uchun takrorlanadi. */
function reactionList(row: LegacyMessageRow): Message['reactions'] {
  const result: Message['reactions'] = [];
  for (const { emoji, count } of parseReactionCounts(row.reactions_json)) {
    for (let index = 0; index < Math.min(count, 100); index++) {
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
    reactions: reactionList(row),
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
  return messageDto(database, row, { includeReply: options.includeReply, legacyKey: options.legacyKey });
}

export interface ChatDtoOptions {
  includeKey?: boolean;
}

export async function chatDto(
  database: Database,
  row: LegacyChatRow,
  viewerId: ID,
  member?: LegacyChatMemberRow | null,
  options: ChatDtoOptions = {},
): Promise<Chat> {
  const chatId = stringId(row.id);
  const memberCount =
    row.subscriber_count !== null && row.subscriber_count !== undefined
      ? toNumber(row.subscriber_count)
      : await count(database, 'SELECT COUNT(*) AS c FROM nuri.conversation_members WHERE conversation_id = ?', [chatId]);
  const unreadCount = await count(
    database,
    `SELECT COUNT(*) AS c FROM nuri.messages m
     WHERE m.conversation_id = ? AND m.sender_id <> ?
       AND CAST(m.id AS UNSIGNED) > CAST(COALESCE((
         SELECT cm.last_read_message_id FROM nuri.conversation_members cm
         WHERE cm.conversation_id = m.conversation_id AND cm.user_id = ? LIMIT 1
       ), 0) AS UNSIGNED)`,
    [chatId, viewerId, viewerId],
  );

  const includeKey = options.includeKey !== false && !!member;
  const legacyKey = includeKey && row.key_hex ? row.key_hex : null;
  const select = await legacyMessageSelect(database);
  const lastRow = await queryOne<LegacyMessageRow>(
    database,
    `SELECT ${select} FROM nuri.messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1`,
    [chatId],
  );
  let lastMessage = lastRow
    ? await messageDto(database, lastRow, { legacyKey, includeReply: false })
    : null;
  // Migratsiya ba'zi eski xabarlarni ko'chirmagan — ularni faqat o'qish orqali ko'rsatamiz.
  try {
    const older = await loadLegacyMessages(database, row, { limit: 1 });
    const legacyRow = older[0];
    if (legacyRow) {
      const legacyTime = Date.parse(toIso(legacyRow.created_at) ?? '') || 0;
      const newTime = lastRow ? Date.parse(toIso(lastRow.created_at) ?? '') || 0 : 0;
      if (legacyTime > newTime) {
        lastMessage = await messageDto(database, legacyRow, { includeReply: false });
      }
    }
  } catch {
    /* eski sxema bo'lmasa yangi xabarlarga ta'sir qilmaydi */
  }

  const chat: Chat = {
    id: chatId,
    type: mapChatType(row.type),
    title: row.title ?? null,
    avatarUrl: row.avatar_url ?? null,
    ownerId: row.owner_id === null || row.owner_id === undefined ? null : stringId(row.owner_id),
    memberCount,
    lastMessage,
    unreadCount,
    pinned: false,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    updatedAt: toIso(row.last_message_at ?? row.created_at) ?? new Date(0).toISOString(),
  };
  if (legacyKey) chat.encryptionKey = String(legacyKey);

  if (chat.type === 'direct') {
    const peerRow = await queryOne<LegacyUserRow>(
      database,
      `SELECT u.* FROM nuri.users u
       INNER JOIN nuri.conversation_members cm ON cm.user_id = u.id
       WHERE cm.conversation_id = ? AND cm.user_id <> ? LIMIT 1`,
      [chatId, viewerId],
    );
    if (peerRow) chat.peer = { ...userDto(peerRow), phone: '' };
  } else {
    const memberRows = await queryAll<LegacyUserRow>(
      database,
      `SELECT u.* FROM nuri.users u
       INNER JOIN nuri.conversation_members cm ON cm.user_id = u.id
       WHERE cm.conversation_id = ? ORDER BY u.id ASC LIMIT 100`,
      [chatId],
    );
    chat.members = memberRows.map((item) => ({ ...userDto(item), phone: '' }));
  }
  return chat;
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
  await ensureNotificationTable(database);
  await queryAll(
    database,
    `INSERT INTO g2_notifications (id, user_id, actor_id, type, entity_id, body, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    [id, input.userId, input.actorId, input.type, input.entityId ?? null, input.body, nowDb()],
  );
  const row = await queryOne<NotificationRow>(
    database,
    'SELECT * FROM g2_notifications WHERE id = ? LIMIT 1',
    [id],
  );
  if (!row) return null;
  const notification = notificationDto(row, (await getUser(database, input.actorId)) ?? undefined);
  await publish(env, { type: 'notification.new', notification }, { userIds: [input.userId] });
  return notification;
}

/** SQL IN sharti uchun faqat placeholderlar yaratadi (qiymatlar parametrlarda). */
export function inClause(ids: ID[]): { sql: string; params: SqlParam[] } {
  return { sql: ids.map(() => '?').join(', '), params: ids };
}

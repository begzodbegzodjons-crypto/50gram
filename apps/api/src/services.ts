import type {
  AppNotification,
  Chat,
  Comment,
  ID,
  Message,
  NotificationType,
  Post,
  Reel,
  Story,
  User,
} from '@50gram/shared';
import { count, queryAll, queryOne, type Database, type SqlParam } from './db';
import { publish } from './realtime';
import type {
  ChatMemberRow,
  ChatRow,
  CommentRow,
  Env,
  MessageRow,
  NotificationRow,
  PostMediaRow,
  PostRow,
  ReactionRow,
  ReelRow,
  StoryRow,
  UserRow,
} from './types';
import { newId, nowDb, toBool, toIso, toNumber } from './utils';

export function userDto(row: UserRow): User {
  return {
    id: row.id,
    phone: row.phone,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    isVerified: toBool(row.is_verified),
    online: toBool(row.online),
    lastSeen: toIso(row.last_seen),
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
  };
}

export async function getUser(database: Database, userId: ID): Promise<User | null> {
  const row = await queryOne<UserRow>(database, 'SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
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
    const rows = await queryAll<UserRow>(database, `SELECT * FROM users WHERE id IN (${placeholders})`, chunk);
    for (const row of rows) result.set(row.id, userDto(row));
  }
  return result;
}

export async function messageDto(
  database: Database,
  row: MessageRow,
  options: { includeReply?: boolean; users?: Map<ID, User> } = {},
): Promise<Message> {
  const reactions = await queryAll<ReactionRow>(
    database,
    'SELECT * FROM message_reactions WHERE message_id = ? ORDER BY created_at ASC, id ASC',
    [row.id],
  );
  const users = options.users ?? (await loadUsers(database, [row.sender_id]));
  const message: Message = {
    id: row.id,
    chatId: row.chat_id,
    senderId: row.sender_id,
    kind: row.kind,
    body: row.body,
    mediaUrl: row.media_url,
    replyTo: row.reply_to,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    editedAt: toIso(row.edited_at),
    reactions: reactions.map((reaction) => ({ userId: reaction.user_id, emoji: reaction.emoji })),
    sender: users.get(row.sender_id),
  };
  if (options.includeReply !== false && row.reply_to) {
    message.replyMessage = await loadMessage(database, row.reply_to, { includeReply: false });
  }
  return message;
}

export async function loadMessage(
  database: Database,
  messageId: ID,
  options: { includeReply?: boolean } = {},
): Promise<Message | null> {
  const row = await queryOne<MessageRow>(database, 'SELECT * FROM messages WHERE id = ? LIMIT 1', [messageId]);
  if (!row) return null;
  return messageDto(database, row, { includeReply: options.includeReply });
}

export async function chatDto(
  database: Database,
  row: ChatRow,
  viewerId: ID,
  member?: ChatMemberRow,
): Promise<Chat> {
  const membersCount = await count(database, 'SELECT COUNT(*) AS c FROM chat_members WHERE chat_id = ?', [row.id]);
  const unreadCount = await count(
    database,
    `SELECT COUNT(*) AS c FROM messages m
     WHERE m.chat_id = ? AND m.sender_id <> ?
       AND m.created_at > COALESCE(
         (SELECT cm.last_read_at FROM chat_members cm WHERE cm.chat_id = m.chat_id AND cm.user_id = ?),
         '1970-01-01 00:00:00.000'
       )`,
    [row.id, viewerId, viewerId],
  );
  const lastMessageId = await queryOne<{ id: ID }>(
    database,
    'SELECT id FROM messages WHERE chat_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    [row.id],
  );
  const lastMessage = lastMessageId ? await loadMessage(database, lastMessageId.id) : null;

  const chat: Chat = {
    id: row.id,
    type: row.type,
    title: row.title,
    avatarUrl: row.avatar_url,
    ownerId: row.owner_id,
    memberCount: membersCount,
    lastMessage,
    unreadCount,
    pinned: member ? toBool(member.pinned) : false,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date(0).toISOString(),
  };

  if (row.type === 'direct') {
    const peerRow = await queryOne<UserRow>(
      database,
      `SELECT u.* FROM users u
       INNER JOIN chat_members cm ON cm.user_id = u.id
       WHERE cm.chat_id = ? AND u.id <> ? LIMIT 1`,
      [row.id, viewerId],
    );
    if (peerRow) chat.peer = userDto(peerRow);
  } else {
    const memberRows = await queryAll<UserRow>(
      database,
      `SELECT u.* FROM users u
       INNER JOIN chat_members cm ON cm.user_id = u.id
       WHERE cm.chat_id = ? ORDER BY cm.joined_at ASC, u.id ASC LIMIT 100`,
      [row.id],
    );
    chat.members = memberRows.map(userDto);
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

/** Bildirishni yozadi, actor ma'lumoti bilan WS orqali yuboradi. */
export async function createNotification(
  env: Env,
  database: Database,
  input: CreateNotificationInput,
): Promise<AppNotification | null> {
  if (input.userId === input.actorId) return null;
  const id = newId();
  await queryAll(
    database,
    `INSERT INTO notifications (id, user_id, actor_id, type, entity_id, body, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    [id, input.userId, input.actorId, input.type, input.entityId ?? null, input.body, nowDb()],
  );
  const row = await queryOne<NotificationRow>(database, 'SELECT * FROM notifications WHERE id = ? LIMIT 1', [id]);
  if (!row) return null;
  const notification = notificationDto(row, (await getUser(database, input.actorId)) ?? undefined);
  await publish(env, { type: 'notification.new', notification }, { userIds: [input.userId] });
  return notification;
}

/** SQL IN sharti uchun faqat placeholderlar yaratadi (qiymatlar parametrlarda). */
export function inClause(ids: ID[]): { sql: string; params: SqlParam[] } {
  return { sql: ids.map(() => '?').join(', '), params: ids };
}

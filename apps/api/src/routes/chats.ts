import { Hono } from 'hono';
import { z } from 'zod';
import type { ChatType, ID, Message } from '@50gram/shared';
import { currentUserId } from '../auth';
import { db, execute, insertId, queryAll, queryOne, stringId, type Database, type SqlParam } from '../db';
import { badRequest, forbidden, notFound } from '../errors';
import { publish } from '../realtime';
import {
  chatDto,
  createNotification,
  getLegacyUserRow,
  legacyMessageSelect,
  legacyReplyColumn,
  loadMessage,
  loadUsers,
  mapChatType,
  messageDto,
} from '../services';
import type {
  AppEnv,
  LegacyChatMemberRow,
  LegacyChatRow,
  LegacyMessageRow,
  LegacyUserRow,
} from '../types';
import {
  dbTimeToMs,
  isUrlOrPath,
  nowDb,
  parseJson,
  parseLimit,
  parseReactionCounts,
  randomHex,
  requirePositiveId,
  toBool,
  toIso,
} from '../utils';
import { loadLegacyMessages } from '../legacy';

const EDIT_WINDOW_MS = 15 * 60 * 1000;

export const chatRoutes = new Hono<AppEnv>();
async function getChatRow(database: Database, chatId: ID): Promise<LegacyChatRow | null> {
  return queryOne<LegacyChatRow>(database, 'SELECT * FROM nuri.conversations WHERE id = ? LIMIT 1', [chatId]);
}

async function requireMembership(
  database: Database,
  chatId: ID,
  userId: ID,
): Promise<LegacyChatMemberRow> {
  const member = await queryOne<LegacyChatMemberRow>(
    database,
    'SELECT * FROM nuri.conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
    [chatId, userId],
  );
  if (!member) throw forbidden('Suhbat a\'zosi emassiz');
  return member;
}

async function chatMembers(database: Database, chatId: ID): Promise<ID[]> {
  const rows = await queryAll<{ user_id: ID }>(
    database,
    'SELECT user_id FROM nuri.conversation_members WHERE conversation_id = ?',
    [chatId],
  );
  return rows.map((row) => stringId(row.user_id));
}

async function getMessageRow(database: Database, messageId: ID): Promise<LegacyMessageRow> {
  const select = await legacyMessageSelect(database);
  const row = await queryOne<LegacyMessageRow>(
    database,
    `SELECT ${select} FROM nuri.messages WHERE id = ? LIMIT 1`,
    [messageId],
  );
  if (!row) throw notFound('Xabar topilmadi');
  return row;
}

function asMember(chatId: ID, userId: ID): LegacyChatMemberRow {
  return { conversation_id: chatId, user_id: userId };
}

/** AUTO_INCREMENT haqida ma'lumot bo'lmasa, yangi yozuvni qayta o'qib topadi. */
async function findInsertedMessageId(
  database: Database,
  chatId: ID,
  senderId: ID,
  body: string,
  createdAt: string,
): Promise<ID | null> {
  const row = await queryOne<{ id: ID }>(
    database,
    `SELECT id FROM nuri.messages
     WHERE conversation_id = ? AND sender_id = ? AND ciphertext = ? AND created_at = ?
     ORDER BY id DESC LIMIT 1`,
    [chatId, senderId, body, createdAt],
  );
  return row ? stringId(row.id) : null;
}

/** Eski `reactions_json` (emoji -> son) ni yangilaydi. */
function addReaction(raw: unknown, emoji: string): string {
  const counts: Record<string, number> = {};
  for (const item of parseReactionCounts(raw)) counts[item.emoji] = item.count;
  counts[emoji] = (counts[emoji] ?? 0) + 1;
  return JSON.stringify(counts);
}

let hiddenColumnPromise: Promise<'conversation_id' | 'chat_id'> | null = null;

/** Eski `hidden_conversations` jadvalidagi suhbat ustunini aniqlaydi. */
async function hiddenConversationColumn(database: Database): Promise<'conversation_id' | 'chat_id'> {
  if (!hiddenColumnPromise) {
    hiddenColumnPromise = (async () => {
      try {
        await queryAll(database, 'SELECT conversation_id FROM nuri.hidden_conversations LIMIT 0');
        return 'conversation_id';
      } catch {
        return 'chat_id';
      }
    })();
  }
  return hiddenColumnPromise;
}

chatRoutes.get('/chats', async (c) => {
  const userId = currentUserId(c);
  const database = db(c.env);
  const hiddenColumn = await hiddenConversationColumn(database);
  const rows = await queryAll<LegacyChatRow>(
    database,
    `SELECT c.* FROM nuri.conversations c
     INNER JOIN nuri.conversation_members cm ON cm.conversation_id = c.id
     WHERE cm.user_id = ?
       AND NOT EXISTS (
         SELECT 1 FROM nuri.hidden_conversations h
         WHERE h.${hiddenColumn} = c.id AND h.user_id = ?
       )
     ORDER BY c.last_message_at DESC, c.id DESC LIMIT 200`,
    [userId, userId],
  );
  const chats = await Promise.all(
    rows.map((row) => chatDto(database, row, userId, asMember(stringId(row.id), userId))),
  );
  return c.json(chats);
});

chatRoutes.post('/chats', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z
      .object({
        type: z.enum(['direct', 'group', 'channel']),
        title: z.string().min(1).max(200).optional(),
        memberIds: z.array(z.string().min(1)).max(200).default([]),
        handle: z.string().max(64).optional(),
        category: z.string().max(64).optional(),
        isPublic: z.boolean().optional(),
      })
      .strict(),
  );
  const userId = currentUserId(c);
  const database = db(c.env);
  const requestedIds = [
    ...new Set(input.memberIds.map((id) => requirePositiveId(id, 'memberId')).filter((id) => id !== userId)),
  ];

  if (input.type === 'direct') {
    if (requestedIds.length !== 1) throw badRequest('Direct suhbat uchun bitta a\'zo kerak');
    const peerId = requestedIds[0];
    const peer = await getLegacyUserRow(database, peerId);
    if (!peer) throw notFound('Foydalanuvchi topilmadi');
    const existing = await queryOne<LegacyChatRow>(
      database,
      `SELECT c.* FROM nuri.conversations c
       INNER JOIN nuri.conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
       INNER JOIN nuri.conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
       WHERE c.type = 'direct' LIMIT 1`,
      [userId, peerId],
    );
    if (existing) {
      return c.json(await chatDto(database, existing, userId, asMember(stringId(existing.id), userId)));
    }
  }

  const keyHex = randomHex(32);
  const createdAt = nowDb();
  let chatId: ID | null = null;
  try {
    chatId = await insertId(
      database,
      `INSERT INTO nuri.conversations
         (type, title, handle, category, owner_id, is_public, subscriber_count, key_hex, created_at, last_message_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.type,
        input.title ?? '',
        input.handle ?? (input.type === 'direct' ? '' : `chat_${randomHex(5)}`),
        input.category ?? '',
        userId,
        input.isPublic === undefined ? (input.type === 'channel' ? 1 : 0) : input.isPublic ? 1 : 0,
        requestedIds.length + 1,
        keyHex,
        createdAt,
        createdAt,
      ],
    );
  } catch {
    chatId = null;
  }
  if (!chatId) {
    const inserted = await queryOne<{ id: ID }>(
      database,
      'SELECT id FROM nuri.conversations WHERE key_hex = ? ORDER BY id DESC LIMIT 1',
      [keyHex],
    );
    chatId = inserted ? stringId(inserted.id) : null;
  }
  if (!chatId) throw new Error('Chat insert failed');

  for (const memberId of [userId, ...requestedIds]) {
    await execute(
      database,
      'INSERT INTO nuri.conversation_members (conversation_id, user_id, joined_at) VALUES (?, ?, ?)',
      [chatId, memberId, createdAt],
    );
  }

  if (input.type !== 'direct') {
    const welcome = 'Suhbat yaratildi';
    await execute(
      database,
      `INSERT INTO nuri.messages
         (conversation_id, sender_id, ciphertext, iv, is_encrypted, msg_type, media_url, ${await legacyReplyColumn(database)}, created_at)
       VALUES (?, ?, ?, NULL, 0, 'text', NULL, NULL, ?)`,
      [chatId, userId, welcome, createdAt],
    );
    await execute(
      database,
      'UPDATE nuri.conversations SET last_message_preview = ?, last_message_at = ? WHERE id = ?',
      [welcome, createdAt, chatId],
    );
  }

  const row = await getChatRow(database, chatId);
  if (!row) throw new Error('Chat insert failed');
  const chat = await chatDto(database, row, userId, asMember(chatId, userId));
  await publish(c.env, { type: 'chat.updated', chat }, { userIds: [userId, ...requestedIds], chatId });
  return c.json(chat);
});

async function requireReadableChat(database: Database, chatId: ID, userId: ID): Promise<LegacyChatRow> {
  const chat = await getChatRow(database, chatId);
  if (!chat) throw notFound('Suhbat topilmadi');
  try {
    await requireMembership(database, chatId, userId);
  } catch (error) {
    const type = mapChatType(chat.type);
    const isPublic = type !== 'direct' && toBool(chat.is_public);
    if (!isPublic) throw error;
  }
  return chat;
}

chatRoutes.get('/chats/:id/messages', async (c) => {
  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const database = db(c.env);
  const chat = await requireReadableChat(database, chatId, userId);
  const limit = parseLimit(c.req.query('limit'), 300, 300);
  const before = c.req.query('before');
  // Eski xabarlar `old_<id>` ko'rinishida keladi; ular yangi xabarlardan oldinroq.
  const legacyCursor = before?.startsWith('old_') ? before.slice(4).replace(/\D/g, '') : '';
  const params: SqlParam[] = [chatId];
  let beforeCondition = '';
  if (before && !legacyCursor) {
    const beforeId = requirePositiveId(before, 'before');
    beforeCondition = ' AND CAST(id AS UNSIGNED) < CAST(? AS UNSIGNED)';
    params.push(beforeId);
  }
  const select = await legacyMessageSelect(database);
  let rows: LegacyMessageRow[] = legacyCursor
    ? []
    : await queryAll<LegacyMessageRow>(
        database,
        `SELECT ${select} FROM nuri.messages WHERE conversation_id = ?${beforeCondition}
         ORDER BY id DESC LIMIT ?`,
        [...params, limit],
      );
  // Eski ilovadan to'liq ko'chmagan xabarlarni faqat o'qish orqali qo'shamiz.
  let legacyRows: LegacyMessageRow[] = [];
  try {
    legacyRows = await loadLegacyMessages(database, chat, { limit, before });
  } catch {
    /* eski sxema mavjud bo'lmasa yangi xabarlarga ta'sir qilmaydi */
  }
  const timeOf = (row: LegacyMessageRow) => Date.parse(toIso(row.created_at) ?? '') || 0;
  rows = [...rows, ...legacyRows].sort((a, b) => timeOf(a) - timeOf(b)).slice(-limit);
  const ids = rows.flatMap((row) => [stringId(row.sender_id), ...(row.reply_to_id ? [stringId(row.reply_to_id)] : [])]);
  const users = await loadUsers(database, ids);
  const isMember = await queryOne<{ present: number }>(
    database,
    'SELECT 1 AS present FROM nuri.conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
    [chatId, userId],
  );
  const legacyKey = isMember && chat.key_hex ? chat.key_hex : null;
  const messages: Message[] = await Promise.all(
    rows.map((row) => messageDto(database, row, { users, legacyKey, includeReply: false })),
  );
  return c.json(messages);
});

chatRoutes.post('/chats/:id/messages', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z
      .object({
        kind: z.enum(['text', 'image', 'video', 'voice', 'file']),
        body: z.string().max(20000).optional(),
        mediaUrl: z.string().max(1024).refine(isUrlOrPath, 'URL yoki / bilan boshlangan yo\'l kerak').optional(),
        replyTo: z.string().min(1).optional(),
        iv: z.string().max(256).nullable().optional(),
        isEncrypted: z.boolean().optional(),
      })
      .strict(),
  );
  const body = input.body ?? '';
  if (input.kind === 'text' && body.trim().length === 0) throw badRequest('Matn xabari bo\'sh bo\'lmasligi kerak');
  if (input.kind !== 'text' && !input.mediaUrl) throw badRequest('Media xabari uchun mediaUrl kerak');

  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const database = db(c.env);
  await requireMembership(database, chatId, userId);
  const replyColumn = await legacyReplyColumn(database);
  let replyTo: ID | null = null;
  if (input.replyTo) {
    replyTo = requirePositiveId(input.replyTo, 'replyTo');
    const reply = await queryOne<{ id: ID }>(
      database,
      `SELECT id FROM nuri.messages WHERE id = ? AND conversation_id = ? LIMIT 1`,
      [replyTo, chatId],
    );
    if (!reply) throw badRequest('Javob qilinayotgan xabar bu suhbatda yo\'q');
  }

  const createdAt = nowDb();
  let messageId: ID | null = null;
  try {
    messageId = await insertId(
      database,
      `INSERT INTO nuri.messages
         (conversation_id, sender_id, ciphertext, iv, is_encrypted, msg_type, media_url, ${replyColumn}, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        chatId,
        userId,
        body,
        input.iv ?? null,
        input.isEncrypted ? 1 : 0,
        input.kind,
        input.mediaUrl ?? null,
        replyTo,
        createdAt,
      ],
    );
  } catch {
    messageId = null;
  }
  if (!messageId) {
    messageId = await findInsertedMessageId(database, chatId, userId, body, createdAt);
  }
  if (!messageId) throw new Error('Message insert failed');
  await execute(
    database,
    'UPDATE nuri.conversations SET last_message_preview = ?, last_message_at = ? WHERE id = ?',
    [body.slice(0, 500), createdAt, chatId],
  );

  const chatRow = await getChatRow(database, chatId);
  const message = await loadMessage(database, messageId, { legacyKey: chatRow?.key_hex ?? null });
  if (!message) throw new Error('Message insert failed');
  const members = await chatMembers(database, chatId);
  await publish(
    c.env,
    { type: 'message.new', chatId, message },
    { chatId, userIds: members, excludeUserId: userId },
  );

  // Bildirishnomalar: direct suhbatda qarshi tomonga, guruhlarda @mention lariga.
  const mentions = [...body.matchAll(/@([A-Za-z0-9_]+)/g)].map((match) => match[1].toLowerCase());
  if (mentions.length > 0) {
    const mentioned = await queryAll<LegacyUserRow>(
      database,
      `SELECT u.* FROM nuri.users u
       INNER JOIN nuri.conversation_members cm ON cm.user_id = u.id
       WHERE cm.conversation_id = ? AND u.id <> ? AND LOWER(u.username) IN (${mentions.map(() => '?').join(', ')})`,
      [chatId, userId, ...mentions],
    );
    for (const user of mentioned) {
      await createNotification(c.env, database, {
        userId: stringId(user.id),
        actorId: userId,
        type: 'mention',
        entityId: messageId,
        body: `Sizni esladi: ${body.slice(0, 120)}`,
      });
    }
  } else if (chatRow && mapChatType(chatRow.type) === 'direct') {
    const peerId = members.find((id) => id !== userId);
    if (peerId) {
      await createNotification(c.env, database, {
        userId: peerId,
        actorId: userId,
        type: 'message',
        entityId: messageId,
        body: body.slice(0, 120) || 'Yangi media xabar',
      });
    }
  }
  return c.json(message);
});

chatRoutes.patch('/messages/:id', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z
      .object({
        body: z.string().min(1).max(20000).optional(),
        iv: z.string().max(256).nullable().optional(),
        isEncrypted: z.boolean().optional(),
        reaction: z.string().min(1).max(32).optional(),
      })
      .strict(),
  );
  const userId = currentUserId(c);
  const messageId = requirePositiveId(c.req.param('id'), 'messageId');
  const database = db(c.env);
  const message = await getMessageRow(database, messageId);
  const chatId = stringId(message.conversation_id);

  if (input.reaction !== undefined) {
    await requireMembership(database, chatId, userId);
    await execute(database, 'UPDATE nuri.messages SET reactions_json = ? WHERE id = ?', [
      addReaction(message.reactions_json, input.reaction),
      messageId,
    ]);
  } else {
    if (input.body === undefined) throw badRequest('body yoki reaction kerak');
    if (stringId(message.sender_id) !== userId) throw forbidden('Faqat o\'z xabaringizni o\'zgartira olaysiz');
    const createdAt = dbTimeToMs(message.created_at);
    if (Number.isFinite(createdAt) && Date.now() - createdAt > EDIT_WINDOW_MS) {
      throw forbidden('Xabarni o\'zgartirish vaqti tugagan');
    }
    const encrypted = input.isEncrypted === undefined ? toBool(message.is_encrypted) : input.isEncrypted;
    await execute(
      database,
      'UPDATE nuri.messages SET ciphertext = ?, iv = ?, is_encrypted = ?, edited_at = ? WHERE id = ?',
      [
        input.body,
        input.iv === undefined ? message.iv ?? null : input.iv,
        encrypted ? 1 : 0,
        nowDb(),
        messageId,
      ],
    );
  }

  const chatRow = await getChatRow(database, chatId);
  const updated = await loadMessage(database, messageId, { legacyKey: chatRow?.key_hex ?? null });
  if (!updated) throw notFound();
  const members = await chatMembers(database, chatId);
  await publish(
    c.env,
    { type: 'message.updated', chatId, message: updated },
    { chatId, userIds: members },
  );
  return c.json(updated);
});

chatRoutes.delete('/messages/:id', async (c) => {
  const userId = currentUserId(c);
  const messageId = requirePositiveId(c.req.param('id'), 'messageId');
  const database = db(c.env);
  const message = await getMessageRow(database, messageId);
  const chatId = stringId(message.conversation_id);
  const chat = await getChatRow(database, chatId);
  const isAuthor = stringId(message.sender_id) === userId;
  const isOwner = !!chat && mapChatType(chat.type) !== 'direct' && stringId(chat.owner_id) === userId;
  if (!isAuthor && !isOwner) throw forbidden('Xabarni o\'chirishga ruxsat yo\'q');

  // Faqat foydalanuvchi so'ragan bitta xabar o'chiriladi (eskilariga tegilmaydi).
  await execute(database, 'DELETE FROM nuri.messages WHERE id = ?', [messageId]);
  const members = await chatMembers(database, chatId);
  await publish(
    c.env,
    { type: 'message.deleted', chatId, messageId },
    { chatId, userIds: members },
  );
  return c.json({ ok: true });
});

chatRoutes.post('/messages/:id/reactions', async (c) => {
  const { emoji } = await parseJson(
    c.req.raw,
    z.object({ emoji: z.string().min(1).max(32) }),
  );
  const userId = currentUserId(c);
  const messageId = requirePositiveId(c.req.param('id'), 'messageId');
  const database = db(c.env);
  const message = await getMessageRow(database, messageId);
  const chatId = stringId(message.conversation_id);
  await requireMembership(database, chatId, userId);

  await execute(database, 'UPDATE nuri.messages SET reactions_json = ? WHERE id = ?', [
    addReaction(message.reactions_json, emoji),
    messageId,
  ]);
  const chatRow = await getChatRow(database, chatId);
  const updated = await loadMessage(database, messageId, { legacyKey: chatRow?.key_hex ?? null });
  if (!updated) throw notFound();
  const members = await chatMembers(database, chatId);
  await publish(
    c.env,
    { type: 'reaction.updated', chatId, message: updated },
    { chatId, userIds: members },
  );
  return c.json(updated);
});

chatRoutes.post('/chats/:id/read', async (c) => {
  const rawText = await c.req.raw.text();
  let parsedBody: unknown = {};
  if (rawText.trim()) {
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      throw badRequest('JSON noto\'g\'ri');
    }
  }
  const { messageId } = z.object({ messageId: z.string().min(1).optional() }).parse(parsedBody);
  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const database = db(c.env);
  await requireMembership(database, chatId, userId);

  let readMessageId: ID | null = null;
  if (messageId) {
    readMessageId = requirePositiveId(messageId, 'messageId');
    const message = await queryOne<{ id: ID }>(
      database,
      'SELECT id FROM nuri.messages WHERE id = ? AND conversation_id = ? LIMIT 1',
      [readMessageId, chatId],
    );
    if (!message) throw badRequest('Xabar bu suhbatda topilmadi');
  }
  if (readMessageId) {
    await execute(
      database,
      `UPDATE nuri.conversation_members
       SET last_read_message_id = GREATEST(COALESCE(last_read_message_id, 0), CAST(? AS UNSIGNED))
       WHERE conversation_id = ? AND user_id = ?`,
      [readMessageId, chatId, userId],
    );
  }
  const chat = await getChatRow(database, chatId);
  if (chat) {
    const member = await requireMembership(database, chatId, userId);
    const updated = await chatDto(database, chat, userId, member);
    await publish(c.env, { type: 'chat.updated', chat: updated }, { userIds: [userId] });
  }
  return c.json({ ok: true });
});

chatRoutes.post('/chats/:id/typing', async (c) => {
  const { typing } = await parseJson(c.req.raw, z.object({ typing: z.boolean() }));
  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const database = db(c.env);
  await requireMembership(database, chatId, userId);
  await publish(
    c.env,
    { type: 'typing', chatId, userId, typing },
    { chatId, excludeUserId: userId },
  );
  return c.json({ ok: true });
});

import { Hono } from 'hono';
import { z } from 'zod';
import type { ChatType, ID, Message } from '@50gram/shared';
import { authMiddleware, currentUserId } from '../auth';
import { db, execute, queryAll, queryOne } from '../db';
import { badRequest, forbidden, notFound } from '../errors';
import { publish } from '../realtime';
import { chatDto, createNotification, loadMessage, loadUsers, messageDto } from '../services';
import type { AppEnv, ChatMemberRow, ChatRow, MessageRow, UserRow } from '../types';
import { isUrlOrPath, newId, nowDb, parseJson, parseLimit, toIso } from '../utils';

export const chatRoutes = new Hono<AppEnv>();
chatRoutes.use('*', authMiddleware);

async function requireMembership(
  database: ReturnType<typeof db>,
  chatId: ID,
  userId: ID,
): Promise<ChatMemberRow> {
  const member = await queryOne<ChatMemberRow>(
    database,
    'SELECT * FROM chat_members WHERE chat_id = ? AND user_id = ? LIMIT 1',
    [chatId, userId],
  );
  if (!member) throw forbidden('Suhbat a\'zosi emassiz');
  return member;
}

async function chatMembers(database: ReturnType<typeof db>, chatId: ID): Promise<ID[]> {
  const rows = await queryAll<{ user_id: ID }>(database, 'SELECT user_id FROM chat_members WHERE chat_id = ?', [chatId]);
  return rows.map((row) => row.user_id);
}

async function requireOwnMessage(
  database: ReturnType<typeof db>,
  messageId: ID,
  userId: ID,
): Promise<MessageRow> {
  const message = await queryOne<MessageRow>(database, 'SELECT * FROM messages WHERE id = ? LIMIT 1', [messageId]);
  if (!message) throw notFound('Xabar topilmadi');
  if (message.sender_id !== userId) throw forbidden('Faqat o\'z xabaringizni o\'zgartira olaysiz');
  return message;
}

chatRoutes.get('/chats', async (c) => {
  const userId = currentUserId(c);
  const database = db(c.env);
  const rows = await queryAll<ChatRow & { last_read_at: unknown; pinned: number }>(
    database,
    `SELECT ch.*, cm.last_read_at AS last_read_at, cm.pinned AS pinned
     FROM chats ch INNER JOIN chat_members cm ON cm.chat_id = ch.id
     WHERE cm.user_id = ? ORDER BY ch.updated_at DESC, ch.id DESC LIMIT 200`,
    [userId],
  );
  const chats = await Promise.all(
    rows.map((row) =>
      chatDto(database, row, userId, {
        id: '',
        chat_id: row.id,
        user_id: userId,
        role: 'member',
        pinned: row.pinned,
        last_read_at: row.last_read_at,
        joined_at: null,
      }),
    ),
  );
  return c.json(chats);
});

chatRoutes.post('/chats', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z.object({
      type: z.enum(['direct', 'group', 'channel']),
      title: z.string().min(1).max(200).optional(),
      memberIds: z.array(z.string().length(26)).max(200).default([]),
    }),
  );
  const userId = currentUserId(c);
  const database = db(c.env);
  const requestedIds = [...new Set(input.memberIds.filter((id) => id !== userId))];

  if (input.type === 'direct') {
    if (requestedIds.length !== 1) throw badRequest('Direct suhbat uchun bitta a\'zo kerak');
    const peerId = requestedIds[0];
    const peer = await getUserRow(database, peerId);
    if (!peer) throw notFound('Foydalanuvchi topilmadi');
    const directKey = [userId, peerId].sort().join(':');
    const existing = await queryOne<ChatRow>(
      database,
      'SELECT * FROM chats WHERE direct_key = ? LIMIT 1',
      [directKey],
    );
    if (existing) return c.json(await chatDto(database, existing, userId));
  }

  const chatId = newId();
  const createdAt = nowDb();
  await execute(
    database,
    `INSERT INTO chats (id, type, title, owner_id, direct_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      chatId,
      input.type,
      input.title ?? null,
      userId,
      input.type === 'direct' ? [...new Set([userId, ...requestedIds])].sort().join(':') : null,
      createdAt,
      createdAt,
    ],
  );
  const allMemberIds = [userId, ...requestedIds];
  for (const memberId of allMemberIds) {
    await execute(
      database,
      `INSERT INTO chat_members (id, chat_id, user_id, role, joined_at) VALUES (?, ?, ?, ?, ?)`,
      [newId(), chatId, memberId, memberId === userId ? 'owner' : 'member', createdAt],
    );
  }
  const row = await queryOne<ChatRow>(database, 'SELECT * FROM chats WHERE id = ? LIMIT 1', [chatId]);
  if (!row) throw new Error('Chat insert failed');
  const chat = await chatDto(database, row, userId);
  await publish(c.env, { type: 'chat.updated', chat }, { userIds: allMemberIds, chatId });
  return c.json(chat);
});

async function getUserRow(database: ReturnType<typeof db>, userId: ID): Promise<UserRow | null> {
  return queryOne<UserRow>(database, 'SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
}

chatRoutes.get('/chats/:id/messages', async (c) => {
  const userId = currentUserId(c);
  const chatId = c.req.param('id');
  const database = db(c.env);
  await requireMembership(database, chatId, userId);
  const limit = parseLimit(c.req.query('limit'), 50, 100);
  const beforeId = c.req.query('before');

  let beforeRow: MessageRow | null = null;
  if (beforeId) {
    beforeRow = await queryOne<MessageRow>(
      database,
      'SELECT * FROM messages WHERE id = ? AND chat_id = ? LIMIT 1',
      [beforeId, chatId],
    );
    if (!beforeRow) throw badRequest('before xabari bu suhbatga tegishli emas');
  }

  const params: Array<string | number> = [chatId];
  let cursorCondition = '';
  if (beforeRow) {
    cursorCondition = ' AND (created_at < ? OR (created_at = ? AND id < ?))';
    const beforeTime = toIso(beforeRow.created_at)?.replace('T', ' ').replace('Z', '') ?? '';
    params.push(beforeTime, beforeTime, beforeRow.id);
  }
  params.push(limit);
  const rows = await queryAll<MessageRow>(
    database,
    `SELECT * FROM messages WHERE chat_id = ?${cursorCondition} ORDER BY created_at DESC, id DESC LIMIT ?`,
    params,
  );
  rows.reverse();
  const ids = rows.flatMap((row) => [row.sender_id, ...(row.reply_to ? [row.reply_to] : [])]);
  const users = await loadUsers(database, ids);
  const messages: Message[] = await Promise.all(rows.map((row) => messageDto(database, row, { users })));
  return c.json(messages);
});

chatRoutes.post('/chats/:id/messages', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z.object({
      kind: z.enum(['text', 'image', 'video', 'voice', 'file']),
      body: z.string().max(10000).optional(),
      mediaUrl: z.string().max(1024).refine(isUrlOrPath, 'URL yoki / bilan boshlangan yo\'l kerak').optional(),
      replyTo: z.string().length(26).optional(),
    }),
  );
  const body = input.body ?? '';
  if (input.kind === 'text' && body.trim().length === 0) throw badRequest('Matn xabari bo\'sh bo\'lmasligi kerak');
  if (input.kind !== 'text' && !input.mediaUrl) throw badRequest('Media xabari uchun mediaUrl kerak');

  const userId = currentUserId(c);
  const chatId = c.req.param('id');
  const database = db(c.env);
  await requireMembership(database, chatId, userId);
  if (input.replyTo) {
    const reply = await queryOne<MessageRow>(
      database,
      'SELECT id FROM messages WHERE id = ? AND chat_id = ? LIMIT 1',
      [input.replyTo, chatId],
    );
    if (!reply) throw badRequest('Javob qilinayotgan xabar bu suhbatda yo\'q');
  }

  const messageId = newId();
  const createdAt = nowDb();
  await execute(
    database,
    `INSERT INTO messages (id, chat_id, sender_id, kind, body, media_url, reply_to, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [messageId, chatId, userId, input.kind, body, input.mediaUrl ?? null, input.replyTo ?? null, createdAt],
  );
  await execute(database, 'UPDATE chats SET updated_at = ? WHERE id = ?', [createdAt, chatId]);

  const message = await loadMessage(database, messageId);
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
    const mentioned = await queryAll<UserRow>(
      database,
      `SELECT u.* FROM users u INNER JOIN chat_members cm ON cm.user_id = u.id
       WHERE cm.chat_id = ? AND u.id <> ? AND LOWER(u.username) IN (${mentions.map(() => '?').join(', ')})`,
      [chatId, userId, ...mentions],
    );
    for (const user of mentioned) {
      await createNotification(c.env, database, {
        userId: user.id,
        actorId: userId,
        type: 'mention',
        entityId: messageId,
        body: `Sizni esladi: ${body.slice(0, 120)}`,
      });
    }
  } else {
    const chat = await queryOne<{ type: ChatType }>(database, 'SELECT type FROM chats WHERE id = ? LIMIT 1', [chatId]);
    if (chat?.type === 'direct') {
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
  }
  return c.json(message);
});

chatRoutes.patch('/messages/:id', async (c) => {
  const { body } = await parseJson(
    c.req.raw,
    z.object({ body: z.string().min(1).max(10000) }),
  );
  const userId = currentUserId(c);
  const messageId = c.req.param('id');
  const database = db(c.env);
  const message = await requireOwnMessage(database, messageId, userId);
  const editedAt = nowDb();
  await execute(database, 'UPDATE messages SET body = ?, edited_at = ? WHERE id = ?', [body, editedAt, messageId]);
  const updated = await loadMessage(database, messageId);
  if (!updated) throw notFound();
  const members = await chatMembers(database, message.chat_id);
  await publish(
    c.env,
    { type: 'message.updated', chatId: message.chat_id, message: updated },
    { chatId: message.chat_id, userIds: members },
  );
  return c.json(updated);
});

chatRoutes.delete('/messages/:id', async (c) => {
  const userId = currentUserId(c);
  const messageId = c.req.param('id');
  const database = db(c.env);
  const message = await requireOwnMessage(database, messageId, userId);
  await execute(database, 'DELETE FROM message_reactions WHERE message_id = ?', [messageId]);
  await execute(database, 'DELETE FROM messages WHERE id = ?', [messageId]);
  const members = await chatMembers(database, message.chat_id);
  await publish(
    c.env,
    { type: 'message.deleted', chatId: message.chat_id, messageId },
    { chatId: message.chat_id, userIds: members },
  );
  return c.json({ ok: true });
});

chatRoutes.post('/messages/:id/reactions', async (c) => {
  const { emoji } = await parseJson(
    c.req.raw,
    z.object({ emoji: z.string().min(1).max(32) }),
  );
  const userId = currentUserId(c);
  const messageId = c.req.param('id');
  const database = db(c.env);
  const message = await queryOne<MessageRow>(database, 'SELECT * FROM messages WHERE id = ? LIMIT 1', [messageId]);
  if (!message) throw notFound('Xabar topilmadi');
  await requireMembership(database, message.chat_id, userId);

  const existing = await queryOne<{ id: ID }>(
    database,
    'SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ? LIMIT 1',
    [messageId, userId, emoji],
  );
  if (existing) {
    await execute(database, 'DELETE FROM message_reactions WHERE id = ?', [existing.id]);
  } else {
    await execute(database, 'DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?', [messageId, userId]);
    await execute(
      database,
      'INSERT INTO message_reactions (id, message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)',
      [newId(), messageId, userId, emoji, nowDb()],
    );
  }
  const updated = await loadMessage(database, messageId);
  if (!updated) throw notFound();
  const members = await chatMembers(database, message.chat_id);
  await publish(
    c.env,
    { type: 'reaction.updated', chatId: message.chat_id, message: updated },
    { chatId: message.chat_id, userIds: members },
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
  const { messageId } = z.object({ messageId: z.string().length(26).optional() }).parse(parsedBody);
  const userId = currentUserId(c);
  const chatId = c.req.param('id');
  const database = db(c.env);
  const member = await requireMembership(database, chatId, userId);

  let readAt = nowDb();
  if (messageId) {
    const message = await queryOne<MessageRow>(
      database,
      'SELECT created_at FROM messages WHERE id = ? AND chat_id = ? LIMIT 1',
      [messageId, chatId],
    );
    if (!message) throw badRequest('Xabar bu suhbatda topilmadi');
    readAt = toIso(message.created_at)?.replace('T', ' ').replace('Z', '') ?? readAt;
  }
  await execute(database, 'UPDATE chat_members SET last_read_at = ? WHERE id = ?', [readAt, member.id]);
  const chat = await queryOne<ChatRow>(database, 'SELECT * FROM chats WHERE id = ? LIMIT 1', [chatId]);
  if (chat) {
    await publish(c.env, { type: 'chat.updated', chat: await chatDto(database, chat, userId, member) }, { userIds: [userId] });
  }
  return c.json({ ok: true });
});

chatRoutes.post('/chats/:id/typing', async (c) => {
  const { typing } = await parseJson(c.req.raw, z.object({ typing: z.boolean() }));
  const userId = currentUserId(c);
  const chatId = c.req.param('id');
  const database = db(c.env);
  await requireMembership(database, chatId, userId);
  await publish(
    c.env,
    { type: 'typing', chatId, userId, typing },
    { chatId, excludeUserId: userId },
  );
  return c.json({ ok: true });
});

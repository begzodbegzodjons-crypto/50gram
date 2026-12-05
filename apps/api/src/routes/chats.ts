import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { ChatType, ID, Message, User } from '@50gram/shared';
import { currentUserId } from '../auth';
import { isBlockedEither, loadBlockedIds } from '../blocks';
import { markMessageDeleted, loadDeletedMessageIds } from '../messageStates';
import { db, execute, insertId, queryAll, queryOne, stringId, type Database, type SqlParam } from '../db';
import { badRequest, forbidden, notFound } from '../errors';
import { notifyPushUsers } from '../push';
import { publish } from '../realtime';
import { ensureNewTables } from './system';
import {
  chatDto,
  chatDtos,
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
  newId,
  nowDb,
  parseJson,
  parseLimit,
  randomHex,
  requirePositiveId,
  toBool,
  toIso,
} from '../utils';
import { loadLegacyMessageById, loadLegacyMessages } from '../legacy';
import { loadMessageReactions, toggleMessageReaction } from '../reactions';

const EDIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Fonga yuborilgan ish so'rov tugagandan keyin ham ishlashi kerak.
 * `waitUntil` bo'lmasa Worker promise'ni bekor qilishi mumkin.
 */
function deferTask(context: Context<AppEnv>, task: Promise<unknown>): void {
  const promise = task.catch((error) => console.error('Background task failed', error));
  const waitUntil = context.executionCtx?.waitUntil;
  if (typeof waitUntil === 'function') waitUntil.call(context.executionCtx, promise);
}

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

/** Bloklangan foydalanuvchi bilan shaxsiy suhbatni o'qish/yozishni taqiqlaydi. */
async function assertDirectNotBlocked(
  database: Database,
  chat: LegacyChatRow,
  userId: ID,
): Promise<void> {
  if (chat.type !== 'direct') return;
  const peerId = (await chatMembers(database, stringId(chat.id))).find((id) => id !== String(userId));
  if (peerId && (await isBlockedEither(database, userId, peerId))) {
    throw forbidden('Bloklangan foydalanuvchi bilan yozishib bo\'lmaydi');
  }
}

/** Javob xabarlarini bitta so'rovda yuklaydi (har bir xabar uchun alohida emas). */
async function loadReplyMessages(
  database: Database,
  rows: LegacyMessageRow[],
  users: Map<string, User>,
  legacyKey: string | null,
): Promise<Map<string, Message>> {
  const ids = [...new Set(
    rows
      .flatMap((row) => [row.reply_to_id, row.reply_to])
      .filter((value): value is string | number => value !== null && value !== undefined && value !== ''),
  )].map(String);
  const result = new Map<string, Message>();
  if (!ids.length) return result;
  const select = await legacyMessageSelect(database);
  const placeholders = ids.map(() => '?').join(', ');
  const replyRows = await queryAll<LegacyMessageRow>(
    database,
    `SELECT ${select} FROM nuri.messages WHERE id IN (${placeholders})`,
    ids,
  );
  const replyUsers = await loadUsers(database, replyRows.map((row) => stringId(row.sender_id)));
  const allUsers = new Map([...users, ...replyUsers]);
  const reactions = await loadMessageReactions(
    database,
    replyRows.map((row) => stringId(row.id)),
  );
  for (const row of replyRows) {
    result.set(
      stringId(row.id),
      await messageDto(database, row, {
        users: allUsers,
        legacyKey,
        includeReply: false,
        reactions: reactions.get(stringId(row.id)),
      }),
    );
  }
  // Eski xabarga javob berilganda nuri.messages da mos qator bo'lmaydi.
  for (const id of ids) {
    if (result.has(id)) continue;
    const legacy = await loadLegacyMessageById(database, id);
    if (!legacy) continue;
    result.set(
      id,
      await messageDto(database, legacy, { users: allUsers, legacyKey, includeReply: false }),
    );
  }
  return result;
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

/** Suhbatning ko'rinish holati: hech qachon eski qatorni o'chirmaydi. */
async function setChatState(
  database: Database,
  chatId: ID,
  userId: ID,
  state: 'hidden' | 'pending' | 'active',
  reason: string,
): Promise<void> {
  await execute(
    database,
    `INSERT INTO g2_chat_overrides (id, chat_id, user_id, state, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       state = IF(state = 'hidden', state, VALUES(state)),
       reason = IF(state = 'hidden', reason, VALUES(reason)),
       created_at = VALUES(created_at)`,
    [newId(), String(chatId), String(userId), state, reason, nowDb()],
  );
}

/** Izlab topib yozishilgan foydalanuvchi kontakt sifatida saqlanadi. */
async function setContact(database: Database, ownerId: ID, targetId: ID): Promise<void> {
  await execute(
    database,
    `INSERT INTO g2_user_overrides (id, viewer_id, target_id, state, reason, created_at)
     VALUES (?, ?, ?, 'contact', 'first-direct-message', ?)
     ON DUPLICATE KEY UPDATE
       state = IF(state = 'hidden', state, VALUES(state)),
       created_at = VALUES(created_at)`,
    [newId(), String(ownerId), String(targetId), nowDb()],
  );
}

chatRoutes.get('/chats', async (c) => {
  const userId = currentUserId(c);
  const database = db(c.env);
  const hiddenColumn = await hiddenConversationColumn(database);
  await ensureNewTables(c.env);
  const rows = await queryAll<LegacyChatRow>(
    database,
    `SELECT c.* FROM nuri.conversations c
     INNER JOIN nuri.conversation_members cm ON cm.conversation_id = c.id
     WHERE cm.user_id = ?
       AND NOT EXISTS (
         SELECT 1 FROM nuri.hidden_conversations h
         WHERE h.${hiddenColumn} = c.id AND h.user_id = ?
       )
       AND NOT EXISTS (
         SELECT 1 FROM g2_chat_overrides v
         WHERE v.chat_id = c.id AND (v.user_id = ? OR v.user_id = '*') AND v.state IN ('hidden', 'pending')
       )
       AND (
         NOT (c.type = 'direct' OR c.type = '0' OR c.type = 0 OR c.type IS NULL)
         OR EXISTS (SELECT 1 FROM nuri.messages m WHERE m.conversation_id = c.id)
         OR EXISTS (
           SELECT 1 FROM g2_chat_overrides a
           WHERE a.chat_id = c.id AND (a.user_id = ? OR a.user_id = '*') AND a.state = 'active'
         )
       )
     ORDER BY c.last_message_at DESC, c.id DESC LIMIT 200`,
    [userId, userId, userId, userId],
  );
  const blocked = new Set((await loadBlockedIds(database, userId)).map(String));
  const memberships = new Map(
    rows.map((row) => [stringId(row.id), asMember(stringId(row.id), userId)]),
  );
  const chats = await chatDtos(database, rows, userId, memberships);
  return c.json(chats.filter((chat) => !chat.peer || !blocked.has(String(chat.peer.id))));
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
    if (await isBlockedEither(database, userId, peerId)) {
      throw forbidden('Bloklangan foydalanuvchi bilan yozishib bo\'lmaydi');
    }
    const existing = await queryOne<LegacyChatRow>(
      database,
      `SELECT c.* FROM nuri.conversations c
       INNER JOIN nuri.conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
       INNER JOIN nuri.conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
       WHERE c.type = 'direct' LIMIT 1`,
      [userId, peerId],
    );
    if (existing) {
      // Eski suhbatlarda bir tomonning a'zolik qatori yo'q bo'lishi mumkin.
      // Hasharni tuzatmasdan faqat etishmayotgan qatorlarni qo'shamiz —
      // aks holda xabar qarshi tomonga yetkazilmaydi va suhbat ko'rinmaydi.
      for (const memberId of [userId, peerId]) {
        await execute(
          database,
          `INSERT INTO nuri.conversation_members (conversation_id, user_id, joined_at)
           SELECT ?, ?, ? WHERE NOT EXISTS (
             SELECT 1 FROM nuri.conversation_members WHERE conversation_id = ? AND user_id = ?
           )`,
          [existing.id, memberId, nowDb(), existing.id, memberId],
        );
      }
      await ensureNewTables(c.env);
      await setChatState(database, stringId(existing.id), userId, 'active', 'chat-opened');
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
  await ensureNewTables(c.env);
  for (const memberId of [userId, ...requestedIds]) {
    // Bo'sh direct chat qarshi tomonda ko'rinmaydi; birinchi xabarda faollashadi.
    await setChatState(
      database,
      chatId,
      memberId,
      input.type === 'direct' ? 'pending' : 'active',
      'chat-created',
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
  // Bo'sh direct chat faqat uni ochgan foydalanuvchiga ko'rinadi.
  await publish(c.env, { type: 'chat.updated', chat }, {
    userIds: input.type === 'direct' ? [userId] : [userId, ...requestedIds],
    chatId,
  });
  return c.json(chat);
});

interface ChatSettings {
  muted: boolean;
  pinned: boolean;
  archived: boolean;
}

async function loadChatSettings(
  database: Database,
  chatId: ID,
  userId: ID,
): Promise<ChatSettings> {
  const row = await queryOne<{
    muted: number | boolean;
    pinned: number | boolean;
    archived: number | boolean;
  }>(
    database,
    'SELECT muted, pinned, archived FROM g2_chat_settings WHERE chat_id = ? AND user_id = ? LIMIT 1',
    [chatId, userId],
  );
  return {
    muted: toBool(row?.muted),
    pinned: toBool(row?.pinned),
    archived: toBool(row?.archived),
  };
}

async function saveChatSettings(
  database: Database,
  chatId: ID,
  userId: ID,
  settings: ChatSettings,
): Promise<void> {
  await execute(
    database,
    `INSERT INTO g2_chat_settings (id, chat_id, user_id, muted, pinned, archived, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE muted = VALUES(muted), pinned = VALUES(pinned), archived = VALUES(archived)`,
    [
      newId(),
      String(chatId),
      String(userId),
      settings.muted ? 1 : 0,
      settings.pinned ? 1 : 0,
      settings.archived ? 1 : 0,
      nowDb(),
    ],
  );
}

chatRoutes.get('/chats/:id/settings', async (c) => {
  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const database = db(c.env);
  await ensureNewTables(c.env);
  await requireMembership(database, chatId, userId);
  return c.json(await loadChatSettings(database, chatId, userId));
});

chatRoutes.patch('/chats/:id/settings', async (c) => {
  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const input = await parseJson(
    c.req.raw,
    z
      .object({
        muted: z.boolean().optional(),
        pinned: z.boolean().optional(),
        archived: z.boolean().optional(),
      })
      .strict(),
  );
  const database = db(c.env);
  await ensureNewTables(c.env);
  await requireMembership(database, chatId, userId);
  const current = await loadChatSettings(database, chatId, userId);
  const next: ChatSettings = {
    muted: input.muted ?? current.muted,
    pinned: input.pinned ?? current.pinned,
    archived: input.archived ?? current.archived,
  };
  await saveChatSettings(database, chatId, userId, next);
  return c.json(next);
});

chatRoutes.patch('/chats/:id', async (c) => {
  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const input = await parseJson(
    c.req.raw,
    z
      .object({
        title: z.string().trim().min(1).max(200).optional(),
        avatarUrl: z.string().max(2000).nullable().optional(),
        isPublic: z.boolean().optional(),
        category: z.string().max(64).optional(),
        handle: z.string().max(64).optional(),
      })
      .strict(),
  );
  const database = db(c.env);
  const chat = await getChatRow(database, chatId);
  if (!chat) throw notFound('Suhbat topilmadi');
  await requireMembership(database, chatId, userId);
  if (mapChatType(chat.type) === 'direct') throw badRequest('Shaxsiy suhbat nomini o\'zgartirish mumkin emas');
  if (stringId(chat.owner_id) !== userId) throw forbidden('Faqat kanal egasi sozlamalarni o\'zgartira oladi');
  await execute(
    database,
    `UPDATE nuri.conversations
        SET title = COALESCE(?, title),
            avatar_url = ?,
            is_public = COALESCE(?, is_public),
            category = COALESCE(?, category),
            handle = COALESCE(?, handle)
      WHERE id = ?`,
    [
      input.title ?? null,
      input.avatarUrl === undefined ? chat.avatar_url ?? null : input.avatarUrl,
      input.isPublic === undefined ? null : input.isPublic ? 1 : 0,
      input.category ?? null,
      input.handle ?? null,
      chatId,
    ],
  );
  const updated = await getChatRow(database, chatId);
  if (!updated) throw notFound('Suhbat topilmadi');
  const member = await requireMembership(database, chatId, userId);
  return c.json(await chatDto(database, updated, userId, member));
});

chatRoutes.post('/chats/:id/members', async (c) => {
  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const input = await parseJson(
    c.req.raw,
    z.object({ memberIds: z.array(z.string().min(1)).min(1).max(100) }).strict(),
  );
  const database = db(c.env);
  const chat = await getChatRow(database, chatId);
  if (!chat) throw notFound('Suhbat topilmadi');
  const member = await requireMembership(database, chatId, userId);
  if (mapChatType(chat.type) === 'direct') throw badRequest('Shaxsiy suhbatga a\'zo qo\'shilmaydi');
  if (stringId(chat.owner_id) !== userId) throw forbidden('Faqat kanal egasi a\'zo qo\'sha oladi');
  const ids = [...new Set(input.memberIds.map((id) => requirePositiveId(id, 'memberId')))];
  const users = await loadUsers(database, ids);
  let added = 0;
  for (const id of ids) {
    if (!users.has(id)) throw notFound('Foydalanuvchi topilmadi');
    const existing = await queryOne<{ present: number }>(
      database,
      'SELECT 1 AS present FROM nuri.conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
      [chatId, id],
    );
    if (existing) continue;
    await execute(
      database,
      'INSERT INTO nuri.conversation_members (conversation_id, user_id, joined_at) VALUES (?, ?, ?)',
      [chatId, id, nowDb()],
    );
    added += 1;
  }
  if (added > 0) {
    await execute(
      database,
      'UPDATE nuri.conversations SET subscriber_count = COALESCE(subscriber_count, 0) + ? WHERE id = ?',
      [added, chatId],
    );
  }
  const updated = await getChatRow(database, chatId);
  if (!updated) throw notFound('Suhbat topilmadi');
  return c.json(await chatDto(database, updated, userId, member));
});

/**
 * Suhbatni o'z ro'yxatidan yashirish. `nuri` qatorlari va xabarlar saqlanadi —
 * faqat shu foydalanuvchi uchun overlay holati yoziladi.
 */
chatRoutes.delete('/chats/:id', async (c) => {
  const userId = currentUserId(c);
  const chatId = requirePositiveId(c.req.param('id'), 'chatId');
  const database = db(c.env);
  await ensureNewTables(c.env);
  await requireMembership(database, chatId, userId);
  await setChatState(database, chatId, userId, 'hidden', 'user-removed');
  return c.json({ ok: true });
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
  await assertDirectNotBlocked(database, chat, userId);
  const limit = parseLimit(c.req.query('limit'), 300, 300);
  const before = c.req.query('before');
  // Eski xabarlar `old_<id>` ko'rinishida keladi; ular yangi xabarlardan oldinroq.
  const legacyCursor = before?.startsWith('old_') ? before.slice(4).replace(/\D/g, '') : '';
  const params: SqlParam[] = [chatId];
  let beforeCondition = '';
  let beforeTime: number | null = null;
  if (before && !legacyCursor) {
    const beforeId = requirePositiveId(before, 'before');
    beforeCondition = ' AND CAST(id AS UNSIGNED) < CAST(? AS UNSIGNED)';
    params.push(beforeId);
    const cursorRow = await queryOne<{ created_at: unknown }>(
      database,
      'SELECT created_at FROM nuri.messages WHERE id = ? LIMIT 1',
      [beforeId],
    );
    const cursorTime = cursorRow ? dbTimeToMs(cursorRow.created_at) : Number.NaN;
    if (Number.isFinite(cursorTime)) beforeTime = cursorTime;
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
    legacyRows = await loadLegacyMessages(database, chat, { limit, before, beforeTime });
  } catch {
    /* eski sxema mavjud bo'lmasa yangi xabarlarga ta'sir qilmaydi */
  }
  const timeOf = (row: LegacyMessageRow) => Date.parse(toIso(row.created_at) ?? '') || 0;
  rows = [...rows, ...legacyRows].sort((a, b) => timeOf(a) - timeOf(b)).slice(-limit);
  const deleted = await loadDeletedMessageIds(database, userId, rows.map((row) => stringId(row.id)));
  rows = rows.filter((row) => !deleted.has(stringId(row.id)));
  const ids = rows.flatMap((row) => [
    stringId(row.sender_id),
    ...[row.reply_to_id, row.reply_to]
      .filter((value): value is string | number => value !== null && value !== undefined && value !== '')
      .map(String),
  ]);
  const users = await loadUsers(database, ids);
  const isMember = await queryOne<{ present: number }>(
    database,
    'SELECT 1 AS present FROM nuri.conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
    [chatId, userId],
  );
  const legacyKey = isMember && chat.key_hex ? chat.key_hex : null;
  const replies = await loadReplyMessages(database, rows, users, legacyKey);
  const reactions = await loadMessageReactions(
    database,
    rows.map((row) => stringId(row.id)),
  );
  const messages: Message[] = await Promise.all(
    rows.map(async (row) => {
      const message = await messageDto(database, row, {
        users,
        legacyKey,
        includeReply: false,
        reactions: reactions.get(stringId(row.id)),
      });
      const replyId = stringId(row.reply_to_id ?? row.reply_to ?? '');
      const quoted = replyId ? replies.get(replyId) : undefined;
      if (quoted) message.replyMessage = quoted;
      return message;
    }),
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
  const replyColumn = await legacyReplyColumn(database);
  let replyTo: ID | null = null;
  if (input.replyTo) {
    // Eski xabarlar UI da `old_<id>` ko'rinishida keladi; ularning haqiqiy
    // ID sini nuri.messages ga javob havolasi sifatida yozamiz.
    const legacyId = input.replyTo.startsWith('old_')
      ? input.replyTo.slice(4).replace(/\D/g, '')
      : '';
    replyTo = requirePositiveId(legacyId || input.replyTo, 'replyTo');
    const reply = await queryOne<{ id: ID }>(
      database,
      `SELECT id FROM nuri.messages WHERE id = ? AND conversation_id = ? LIMIT 1`,
      [replyTo, chatId],
    );
    let valid = Boolean(reply);
    if (!valid && legacyId) {
      const legacy = await loadLegacyMessageById(database, legacyId);
      valid = Boolean(legacy && stringId(legacy.conversation_id) === chatId);
    }
    if (!valid) throw badRequest('Javob qilinayotgan xabar bu suhbatda yo\'q');
  }

  const createdAt = nowDb();
  // Mustaqil o'qishlar parallel: TiDB serverless da har bir so'rov alohida RTT.
  // Ilgari ular ketma-ket kutib, xabar yuborishni 4 soniyaga cho'zardi.
  const [chatRow, members, senderUsers] = await Promise.all([
    getChatRow(database, chatId),
    chatMembers(database, chatId),
    loadUsers(database, [userId]),
    ensureNewTables(c.env),
  ]);
  if (!chatRow) throw notFound('Suhbat topilmadi');
  if (!members.includes(userId)) throw forbidden('Suhbat a\'zosi emassiz');
  const isDirect = mapChatType(chatRow.type) === 'direct';
  const peerId = isDirect ? members.find((id) => id !== userId) : undefined;
  const blockedPeer = peerId ? await isBlockedEither(database, userId, peerId) : false;
  if (peerId && blockedPeer) throw forbidden('Bloklangan foydalanuvchi bilan yozishib bo\'lmaydi');
  const legacyKey = chatRow.key_hex ? String(chatRow.key_hex) : null;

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
        input.iv ?? '',
        input.isEncrypted ? 1 : 0,
        input.kind,
        input.mediaUrl ?? null,
        replyTo,
        createdAt,
      ],
    );
  } catch (error) {
    console.error('Message insert failed', error);
    messageId = null;
  }
  if (!messageId) {
    messageId = await findInsertedMessageId(database, chatId, userId, body, createdAt);
  }
  if (!messageId) throw new Error('Message insert failed');

  // Yozilgan qatorni qayta o'qimaymiz: DTO ni qo'limizdagi ma'lumotlardan yasaymiz.
  const message = await messageDto(
    database,
    {
      id: messageId,
      conversation_id: chatId,
      sender_id: userId,
      ciphertext: body,
      iv: input.iv ?? '',
      is_encrypted: input.isEncrypted ? 1 : 0,
      msg_type: input.kind,
      media_url: input.mediaUrl ?? null,
      reply_to_id: replyTo,
      reactions_json: '{}',
      created_at: createdAt,
      edited_at: null,
    } as unknown as LegacyMessageRow,
    { users: senderUsers, legacyKey, includeReply: false },
  );

  // Birinchi haqiqiy xabardan keyin suhbat ikki tomonda ham ko'rinadi va
  // suhbatdoshlar kontaktlarga qo'shiladi. Barcha yozishlar parallel bajariladi.
  const writeTasks: Promise<unknown>[] = [
    execute(
      database,
      'UPDATE nuri.conversations SET last_message_preview = ?, last_message_at = ? WHERE id = ?',
      [body.slice(0, 500), createdAt, chatId],
    ),
    ...members.map((memberId) =>
      setChatState(database, chatId, memberId, 'active', 'first-message'),
    ),
  ];
  if (isDirect && peerId) {
    writeTasks.push(setContact(database, userId, peerId), setContact(database, peerId, userId));
  }
  const quotedTask = replyTo
    ? loadMessage(database, replyTo, { includeReply: false, legacyKey })
    : Promise.resolve(null);
  const [quoted] = await Promise.all([quotedTask, ...writeTasks]);
  if (quoted) message.replyMessage = quoted;

  // WS hodisasi ham foneda: foydalanuvchi javobni kutmasdan xabarni oladi.
  deferTask(
    c,
    publish(
      c.env,
      { type: 'message.new', chatId, message },
      { chatId, userIds: members, excludeUserId: userId },
    ),
  );

  // Bildirishnomalar: direct suhbatda qarshi tomonga, guruhlarda @mention lariga.
  // Xuddi shu oluvchilarga ilova yopiq bo'lsa ham Web Push yuboriladi.
  const pushRecipients = new Set<ID>();
  const notificationTasks: Promise<unknown>[] = [];
  const actor = message.sender ?? senderUsers.get(userId);
  // Ovozsiz qilingan foydalanuvchilar uchun push va bildirishnoma yuborilmaydi;
  // realtime WS hodisasi baribir yetib boradi, shuning uchun chat yangilanadi.
  const mutedRows = await queryAll<{ user_id: ID }>(
    database,
    'SELECT user_id FROM g2_chat_settings WHERE chat_id = ? AND muted = 1',
    [chatId],
  ).catch(() => [] as Array<{ user_id: ID }>);
  const mutedIds = new Set(mutedRows.map((row) => stringId(row.user_id)));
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
      const mentionedId = stringId(user.id);
      if (mutedIds.has(mentionedId)) continue;
      if (await isBlockedEither(database, userId, mentionedId)) continue;
      pushRecipients.add(mentionedId);
      notificationTasks.push(
        createNotification(c.env, database, {
          userId: stringId(user.id),
          actorId: userId,
          actor,
          type: 'mention',
          entityId: messageId,
          body: `Sizni esladi: ${body.slice(0, 120)}`,
        }),
      );
    }
  } else if (isDirect && peerId && !blockedPeer) {
    if (!mutedIds.has(peerId)) {
      pushRecipients.add(peerId);
      notificationTasks.push(
        createNotification(c.env, database, {
          userId: peerId,
          actorId: userId,
          actor,
          type: 'message',
          entityId: messageId,
          body: body.slice(0, 120) || 'Yangi media xabar',
        }),
      );
    }
  } else if (!isDirect) {
    // Guruhlarda @mention bo'lmasa ham yangi xabar barcha a'zolarga yetadi.
    for (const memberId of members) {
      if (memberId === userId || mutedIds.has(memberId)) continue;
      if (await isBlockedEither(database, userId, memberId)) continue;
      pushRecipients.add(memberId);
    }
  }

  for (const task of notificationTasks) deferTask(c, task);
  if (pushRecipients.size > 0) {
    const senderName = message.sender?.displayName || '50gram';
    const preview = message.kind === 'text' && !message.legacyEncrypted
      ? body.slice(0, 140)
      : 'Yangi media xabar';
    deferTask(
      c,
      notifyPushUsers(c.env, [...pushRecipients], {
        kind: 'message',
        title: isDirect ? senderName : `${senderName} · ${chatRow.title || 'Guruh'}`,
        body: preview || 'Yangi xabar',
        url: `/chats/${chatId}`,
        chatId,
        tag: `50gram-message-${chatId}`,
      }),
    );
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
    await toggleMessageReaction(database, stringId(message.id), userId, input.reaction);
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
        input.iv === undefined ? message.iv ?? '' : input.iv ?? '',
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
  const rawId = c.req.param('id');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(rawId)) throw badRequest('Noto\'g\'ri xabar ID');
  const messageId = rawId;
  const database = db(c.env);
  const message = /^\d+$/.test(messageId) ? await getMessageRow(database, messageId) : null;
  const chatId = message ? stringId(message.conversation_id) : null;
  const chat = chatId ? await getChatRow(database, chatId) : null;
  if (message) {
    const isAuthor = stringId(message.sender_id) === userId;
    const isOwner = !!chat && mapChatType(chat.type) !== 'direct' && stringId(chat.owner_id) === userId;
    if (!isAuthor && !isOwner) throw forbidden('Xabarni o\'chirishga ruxsat yo\'q');
  }

  // Asl qator saqlanadi; faqat ko'ruvchi uchun o'chirilgan deb belgilanadi.
  await markMessageDeleted(database, userId, messageId);
  if (chatId) {
    const members = await chatMembers(database, chatId);
    await publish(
      c.env,
      { type: 'message.deleted', chatId, messageId },
      { chatId, userIds: [userId] },
    );
  }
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

  await toggleMessageReaction(database, stringId(message.id), userId, emoji);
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

/**
 * Jonli efirlar: eski `nuri.live_streams` / `nuri.live_comments` ma'lumotlarini
 * o'qish va yangi holatni faqat `g2_live_*` jadvallariga yozish.
 *
 * Hech qachon nuri jadvallaridan qator o'chirilmaydi: bloklash va izoh
 * o'chirish override (state='off'/'removed') bilan amalga oshiriladi.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Chat, ID, User } from '@50gram/shared';
import { verifyToken } from '../auth';
import { isBlockedEither, loadBlockedIds, setBlocked } from '../blocks';
import { db, execute, insertId, queryAll, queryOne, stringId, type Database } from '../db';
import { badRequest, forbidden, notFound } from '../errors';
import { chatDto, loadUsers, userDto } from '../services';
import { ensureNewTables } from './system';
import { currentUserId } from '../auth';
import type { AppEnv, LegacyChatRow, LegacyUserRow } from '../types';
import { clampText, nowDb, parseJson, toBool, toIso, toNumber } from '../utils';

export interface LiveGuest {
  userId: string;
  firstName: string;
  lastName: string;
  username: string;
  isMuted: boolean;
  joinedAt: string;
}

export interface LiveCommentDto {
  id: string;
  streamId: string;
  authorId: string;
  content: string;
  isGift: boolean;
  createdAt: string;
  author: User | null;
}

export interface LiveStreamDto {
  id: string;
  hostId: string;
  conversationId: string | null;
  title: string;
  category: string;
  coverUrl: string;
  isActive: boolean;
  viewerCount: number;
  likesCount: number;
  joined: boolean;
  guests: LiveGuest[];
  comments: LiveCommentDto[];
  blockedIds: string[];
  createdAt: string;
  host: User | null;
  channel: Chat | null;
}

interface LiveStreamRow {
  id: number | string;
  host_id: number | string;
  conversation_id?: number | string | null;
  title: string;
  category?: string | null;
  cover_url?: string | null;
  is_active?: number | boolean;
  viewer_count?: number | string;
  likes_count?: number | string;
  guests_json?: string | null;
  created_at?: unknown;
}

interface LiveCommentRow {
  id: number | string;
  stream_id: number | string;
  author_id: number | string;
  content: string;
  is_gift?: number | boolean;
  created_at?: unknown;
}

interface BlockRow {
  blocker_id: number | string;
  blocked_id: number | string;
}

interface StateRow {
  entity_id: string;
  state: string;
}

function parseGuests(raw: unknown): LiveGuest[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item) => ({
        userId: stringId(item.userId ?? item.user_id),
        firstName: String(item.firstName ?? item.first_name ?? ''),
        lastName: String(item.lastName ?? item.last_name ?? ''),
        username: String(item.username ?? ''),
        isMuted: toBool(item.isMuted ?? item.is_muted),
        joinedAt: String(item.joinedAt ?? item.joined_at ?? ''),
      }));
  } catch {
    return [];
  }
}

/** Ixtiyoriy JWT: ochiq GET da faqat boshlovchiga bloklanganlar ro'yxatini ko'rsatish uchun. */
async function optionalUserId(c: Parameters<typeof currentUserId>[0]): Promise<ID | null> {
  const header = c.req.header('Authorization');
  if (!header?.toLowerCase().startsWith('bearer ')) return null;
  try {
    const claims = await verifyToken(c.env, header.slice(7).trim(), 'access');
    return claims.sub;
  } catch {
    return null;
  }
}

async function loadState(
  database: Database,
  entityType: string,
  entityIds: string[],
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  for (let offset = 0; offset < entityIds.length; offset += 100) {
    const chunk = entityIds.slice(offset, offset + 100);
    if (!chunk.length) continue;
    const placeholders = chunk.map(() => '?').join(', ');
    const rows = await queryAll<StateRow>(
      database,
      `SELECT entity_id, state FROM g2_live_state WHERE entity_type = ? AND entity_id IN (${placeholders})`,
      [entityType, ...chunk],
    );
    for (const row of rows) result.set(String(row.entity_id), String(row.state));
  }
  return result;
}

async function loadLiveBlockedIds(database: Database, blockerId: ID): Promise<string[]> {
  const [legacy, main, overlay] = await Promise.all([
    queryAll<BlockRow>(
      database,
      'SELECT blocked_id FROM nuri.blocks WHERE blocker_id = ? LIMIT 500',
      [blockerId],
    ),
    loadBlockedIds(database, blockerId),
    loadState(database, 'block', [blockerId]),
  ]);
  const ids = new Set<string>([...legacy.map((row) => stringId(row.blocked_id)), ...main]);
  // Efir override'i ham, asosiy bloklash ham qo'llaniladi; hech narsa o'chirilmaydi.
  for (const id of ids) if (overlay.get(id) === 'off') ids.delete(id);
  for (const [id, state] of overlay) if (state === 'on') ids.add(id);
  return [...ids];
}

export const liveRoutes = new Hono<AppEnv>();

/** Eski ilova kabi ochiq: faol efirlar ro'yxati (TOP-50). */
liveRoutes.get('/live', async (c) => {
  await ensureNewTables(c.env);
  const database = db(c.env);
  const viewerId = await optionalUserId(c);
  const includeEnded = c.req.query('includeEnded') === '1' && !!viewerId;

  // Zombie efirlarni O'ZGARTIRMASDAN filtrlaymiz: eski qatorlar joyida qoladi.
  const rows = await queryAll<LiveStreamRow>(
    database,
    `SELECT * FROM nuri.live_streams
      WHERE ${includeEnded ? '1 = 1' : 'is_active = 1 AND created_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)'}
      ORDER BY created_at DESC, id DESC LIMIT 50`,
  );
  if (rows.length === 0) return c.json({ streams: [] });

  const streamIds = rows.map((row) => stringId(row.id));
  const hostIds = rows.map((row) => stringId(row.host_id));
  const convoIds = rows
    .map((row) => (row.conversation_id === null || row.conversation_id === undefined ? '' : stringId(row.conversation_id)))
    .filter((id) => /^\d+$/.test(id));

  const [hosts, allComments, convoRows] = await Promise.all([
    loadUsers(database, hostIds),
    loadComments(database, streamIds),
    convoIds.length
      ? queryAll<LegacyChatRow>(
          database,
          `SELECT * FROM nuri.conversations WHERE id IN (${convoIds.map(() => '?').join(', ')})`,
          convoIds,
        )
      : Promise.resolve([] as LegacyChatRow[]),
  ]);

  const commentAuthors = await loadUsers(
    database,
    allComments.map((comment) => comment.authorId),
  );
  const hidden = await loadState(database, 'comment', allComments.map((comment) => comment.id));
  const blockedByMe = viewerId ? await loadLiveBlockedIds(database, viewerId) : [];
  const viewerStates = viewerId
    ? await loadState(
        database,
        'viewer',
        streamIds.map((id) => `${id}:${viewerId}`),
      )
    : new Map<string, string>();

  const channels = new Map<string, Chat>();
  for (const row of convoRows) {
    channels.set(
      stringId(row.id),
      await chatDto(database, row, viewerId ?? '', null, { includeKey: false }),
    );
  }

  const streams: LiveStreamDto[] = rows.map((row) => {
    const id = stringId(row.id);
    const hostId = stringId(row.host_id);
    return {
      id,
      hostId,
      conversationId:
        row.conversation_id === null || row.conversation_id === undefined ? null : stringId(row.conversation_id),
      title: String(row.title ?? ''),
      category: String(row.category ?? 'Suhbat'),
      coverUrl: String(row.cover_url ?? ''),
      isActive: toBool(row.is_active),
      viewerCount: Math.max(0, toNumber(row.viewer_count)),
      likesCount: Math.max(0, toNumber(row.likes_count)),
      joined: viewerStates.get(`${id}:${viewerId ?? ''}`) === 'on',
      guests: parseGuests(row.guests_json),
      comments: allComments
        .filter((comment) => comment.streamId === id && hidden.get(comment.id) !== 'removed')
        .map((comment) => ({ ...comment, author: commentAuthors.get(comment.authorId) ?? null })),
      blockedIds: viewerId === hostId ? blockedByMe : [],
      createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
      host: hosts.get(hostId) ?? null,
      channel: row.conversation_id ? channels.get(stringId(row.conversation_id)) ?? null : null,
    };
  });
  return c.json({ streams });
});

async function loadComments(database: Database, streamIds: string[]): Promise<LiveCommentDto[]> {
  const result: LiveCommentDto[] = [];
  for (let offset = 0; offset < streamIds.length; offset += 100) {
    const chunk = streamIds.slice(offset, offset + 100);
    if (!chunk.length) continue;
    const rows = await queryAll<LiveCommentRow>(
      database,
      `SELECT * FROM nuri.live_comments WHERE stream_id IN (${chunk.map(() => '?').join(', ')})
       ORDER BY created_at ASC, id ASC LIMIT 1000`,
      chunk,
    );
    for (const row of rows) {
      result.push({
        id: stringId(row.id),
        streamId: stringId(row.stream_id),
        authorId: stringId(row.author_id),
        content: String(row.content ?? ''),
        isGift: toBool(row.is_gift),
        createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
        author: null,
      });
    }
  }
  return result;
}

const createSchema = z.object({
  title: z.string().min(1).max(200),
  category: z.string().max(64).optional(),
  conversationId: z.string().optional(),
  coverUrl: z.string().max(2000).optional(),
});

liveRoutes.post('/live', async (c) => {
  await ensureNewTables(c.env);
  const userId = currentUserId(c);
  const input = await parseJson(c.req.raw, createSchema);
  const title = clampText(input.title.trim(), 200);
  if (!title) throw badRequest('Efir mavzusini kiriting');
  const conversationId = input.conversationId && /^\d+$/.test(input.conversationId) ? input.conversationId : null;
  const database = db(c.env);
  const id = await insertId(
    database,
    `INSERT INTO nuri.live_streams
       (host_id, conversation_id, title, category, cover_url, is_active, viewer_count, likes_count, guests_json)
     VALUES (?, ?, ?, ?, ?, 1, 0, 0, '[]')`,
    [userId, conversationId, title, clampText(input.category?.trim() || 'Suhbat', 64), clampText(input.coverUrl ?? '', 2000)],
  );
  return c.json({ ok: true, stream: { id } });
});

const actionSchema = z.object({
  streamId: z.string().min(1),
  action: z.enum([
    'like',
    'join_viewer',
    'leave_viewer',
    'comment',
    'gift',
    'add_guest',
    'remove_guest',
    'toggle_guest_mute',
    'delete_comment',
    'block_user',
    'unblock_user',
    'end',
  ]),
  content: z.string().max(2000).optional(),
  guestUserId: z.string().optional(),
  commentId: z.string().optional(),
  blockUserId: z.string().optional(),
});

liveRoutes.patch('/live', async (c) => {
  await ensureNewTables(c.env);
  const userId = currentUserId(c);
  const input = await parseJson(c.req.raw, actionSchema);
  const streamId = /^\d+$/.test(input.streamId) ? input.streamId : '';
  if (!streamId) throw badRequest("Efir topilmadi");
  const database = db(c.env);
  const stream = await queryOne<LiveStreamRow>(
    database,
    'SELECT * FROM nuri.live_streams WHERE id = ? LIMIT 1',
    [streamId],
  );
  if (!stream) throw notFound('Efir topilmadi');

  switch (input.action) {
    case 'like':
      await execute(database, 'UPDATE nuri.live_streams SET likes_count = likes_count + 1 WHERE id = ?', [streamId]);
      break;

    case 'join_viewer': {
      // Bir foydalanuvchi bir efirga bir marta hisoblanadi (qayta ochishda ikki barobar ko'tarilmaydi).
      const existing = await queryOne<{ present: number }>(
        database,
        `SELECT 1 AS present FROM g2_live_state
          WHERE entity_type = 'viewer' AND entity_id = ? AND user_id = ? AND state = 'on' LIMIT 1`,
        [`${streamId}:${userId}`, userId],
      );
      if (!existing) {
        await execute(
          database,
          `INSERT INTO g2_live_state (id, user_id, entity_type, entity_id, state, created_at)
           VALUES (?, ?, 'viewer', ?, 'on', ?)
           ON DUPLICATE KEY UPDATE state = 'on'`,
          [`v_${streamId}_${userId}`, userId, `${streamId}:${userId}`, nowDb()],
        );
        await execute(
          database,
          'UPDATE nuri.live_streams SET viewer_count = viewer_count + 1 WHERE id = ?',
          [streamId],
        );
      }
      break;
    }

    case 'leave_viewer': {
      const changed = await queryOne<{ present: number }>(
        database,
        `SELECT 1 AS present FROM g2_live_state
          WHERE entity_type = 'viewer' AND entity_id = ? AND user_id = ? AND state = 'on' LIMIT 1`,
        [`${streamId}:${userId}`, userId],
      );
      if (changed) {
        await execute(
          database,
          `UPDATE g2_live_state SET state = 'off' WHERE entity_type = 'viewer' AND entity_id = ? AND user_id = ?`,
          [`${streamId}:${userId}`, userId],
        );
        await execute(
          database,
          'UPDATE nuri.live_streams SET viewer_count = GREATEST(viewer_count - 1, 0) WHERE id = ?',
          [streamId],
        );
      }
      break;
    }

    case 'comment':
    case 'gift': {
      const content = clampText((input.content ?? '').trim(), 2000);
      if (!content) throw badRequest('Xabar bo\'sh');
      if (await isBlocked(database, stream, userId)) {
        throw forbidden('Siz bu efir boshlovchisi tomonidan bloklangansiz');
      }
      await insertId(
        database,
        `INSERT INTO nuri.live_comments (stream_id, author_id, content, is_gift) VALUES (?, ?, ?, ?)`,
        [streamId, userId, content, input.action === 'gift' ? 1 : 0],
      );
      if (input.action === 'gift') {
        await execute(database, 'UPDATE nuri.live_streams SET likes_count = likes_count + 25 WHERE id = ?', [streamId]);
      }
      break;
    }

    case 'add_guest': {
      const guestId = input.guestUserId && /^\d+$/.test(input.guestUserId) ? input.guestUserId : userId;
      const guest = await queryOne<LegacyUserRow>(
        database,
        'SELECT * FROM nuri.users WHERE id = ? LIMIT 1',
        [guestId],
      );
      if (!guest) throw notFound('Mehmon topilmadi');
      const guests = parseGuests(stream.guests_json);
      if (!guests.some((item) => item.userId === guestId)) {
        guests.push({
          userId: guestId,
          firstName: guest.first_name ?? '',
          lastName: guest.last_name ?? '',
          username: guest.username ?? '',
          isMuted: false,
          joinedAt: new Date().toISOString(),
        });
        await execute(
          database,
          `UPDATE nuri.live_streams SET guests_json = ? WHERE id = ?`,
          [JSON.stringify(guests), streamId],
        );
      }
      break;
    }

    case 'remove_guest':
    case 'toggle_guest_mute': {
      if (stringId(stream.host_id) !== userId) throw forbidden('Faqat efir boshlovchisi boshqara oladi');
      const guestId = input.guestUserId ?? '';
      const guests = parseGuests(stream.guests_json)
        .filter((item) => input.action === 'toggle_guest_mute' || item.userId !== guestId)
        .map((item) => (input.action === 'toggle_guest_mute' && item.userId === guestId ? { ...item, isMuted: !item.isMuted } : item));
      await execute(database, 'UPDATE nuri.live_streams SET guests_json = ? WHERE id = ?', [JSON.stringify(guests), streamId]);
      break;
    }

    case 'delete_comment': {
      const commentId = input.commentId ?? '';
      if (!/^\d+$/.test(commentId)) throw badRequest('Izoh topilmadi');
      const comment = await queryOne<LiveCommentRow>(
        database,
        'SELECT * FROM nuri.live_comments WHERE id = ? AND stream_id = ? LIMIT 1',
        [commentId, streamId],
      );
      if (!comment) throw notFound('Izoh topilmadi');
      if (stringId(stream.host_id) !== userId && stringId(comment.author_id) !== userId) {
        throw forbidden('Faqat boshlovchi yoki izoh muallifi o\'chira oladi');
      }
      // Izohni o'chirmaymiz — faqat yangi DTO holatida yashiramiz.
      await execute(
        database,
        `INSERT INTO g2_live_state (id, user_id, entity_type, entity_id, state, created_at)
         VALUES (?, ?, 'comment', ?, 'removed', ?)
         ON DUPLICATE KEY UPDATE state = 'removed'`,
        [`c_${commentId}`, userId, commentId, nowDb()],
      );
      break;
    }

    case 'block_user':
    case 'unblock_user': {
      if (stringId(stream.host_id) !== userId) throw forbidden('Faqat efir boshlovchisi bloklashi mumkin');
      const target = input.blockUserId ?? '';
      if (!/^\d+$/.test(target) || target === userId) throw badRequest('Noto\'g\'ri foydalanuvchi');
      const blocking = input.action === 'block_user';
      await execute(
        database,
        `INSERT INTO g2_live_state (id, user_id, entity_type, entity_id, state, created_at)
         VALUES (?, ?, 'block', ?, ?, ?)
         ON DUPLICATE KEY UPDATE state = VALUES(state)`,
        [`b_${userId}_${target}`, userId, target, blocking ? 'on' : 'off', nowDb()],
      );
      // Asosiy bloklash ro'yxati ham yangilanadi (qator o'chirilmaydi, state o'zgaradi).
      await setBlocked(database, userId, target, blocking);
      break;
    }

    case 'end':
      if (stringId(stream.host_id) !== userId) throw forbidden('Faqat efir boshlovchisi tugatishi mumkin');
      await execute(
        database,
        'UPDATE nuri.live_streams SET is_active = 0, viewer_count = 0 WHERE id = ?',
        [streamId],
      );
      break;
  }

  return c.json({ ok: true });
});

async function isBlocked(database: Database, stream: LiveStreamRow, userId: ID): Promise<boolean> {
  const hostId = stringId(stream.host_id);
  const state = await loadState(database, 'block', [userId]);
  const overlay = state.get(userId);
  if (overlay === 'on') return true;
  if (overlay === 'off') return false;
  const [legacy, main] = await Promise.all([
    queryOne<{ present: number }>(
      database,
      'SELECT 1 AS present FROM nuri.blocks WHERE blocker_id = ? AND blocked_id = ? LIMIT 1',
      [hostId, userId],
    ),
    isBlockedEither(database, hostId, userId),
  ]);
  return Boolean(legacy) || main;
}

/** Foydalanuvchi DTO sifatida qaytarish uchun (tests va clients uchun). */
export function toLiveUser(row: LegacyUserRow): User {
  return userDto(row);
}

/**
 * ESKI 50gram (`50gram` sxemasi) ma'lumotlarini FAQAT O'QISH uchun ko'prik.
 *
 * Migratsiya ba'zi suhbatlarning xabarlarini to'liq ko'chira olmagan
 * (eski jadvalda 5247 ta xabar, `nuri` da 2492 ta). Eski jadvallarga hech qanday
 * yozuv yozilmaydi, o'zgartirilmaydi va o'chirilmaydi — faqat SELECT.
 */
import type { ID } from '@50gram/shared';
import { db, queryAll, queryOne, stringId, type Database } from './db';
import type { Env, LegacyChatRow, LegacyMessageRow, MediaKeysRow } from './types';
import { normalizeLegacyPhone } from './utils';

const LEGACY_SCHEMA = '50gram';

/** `ochat<eski_chat_id>` handle orqali yangi suhbatni eski chat bilan bog'laydi. */
export function legacyChatId(chat: LegacyChatRow): string | null {
  const handle = chat.handle;
  return handle && /^ochat\d+$/.test(handle) ? handle.slice(5) : null;
}

interface LegacyRawMessage {
  id: number | string;
  chat_id: number | string;
  sender_id: number | string;
  kind: string | null;
  body: string | null;
  meta: string | null;
  created_at: number | string | null;
  edited: number | string | null;
}

/** Eski foydalanuvchi ID sini yangi `nuri.users` ID siga telefon orqali bog'laydi. */
let userMapPromise: Promise<Map<string, ID>> | null = null;
async function legacyUserMap(database: Database): Promise<Map<string, ID>> {
  if (!userMapPromise) {
    userMapPromise = (async () => {
      const [oldUsers, newUsers, placeholder] = await Promise.all([
        queryAll<{ id: ID; phone: string }>(
          database,
          `SELECT id, phone FROM \`${LEGACY_SCHEMA}\`.users`,
        ),
        queryAll<{ id: ID; phone: string }>(
          database,
          'SELECT id, phone FROM nuri.users',
        ),
        queryOne<{ id: ID }>(
          database,
          "SELECT id FROM nuri.users WHERE phone = '+998000000000' LIMIT 1",
        ),
      ]);
      const byPhone = new Map<string, ID>();
      for (const user of newUsers) {
        try {
          byPhone.set(normalizeLegacyPhone(String(user.phone ?? '')), stringId(user.id));
        } catch {
          /* noto'g'ri telefon — o'tkazib yuboriladi */
        }
      }
      const result = new Map<string, ID>();
      for (const user of oldUsers) {
        try {
          const mapped = byPhone.get(normalizeLegacyPhone(String(user.phone ?? '')));
          if (mapped) result.set(stringId(user.id), mapped);
        } catch {
          /* noto'g'ri telefon — o'tkazib yuboriladi */
        }
      }
      if (placeholder) result.set('__placeholder__', stringId(placeholder.id));
      return result;
    })().catch((error: unknown) => {
      userMapPromise = null;
      throw error;
    });
  }
  return userMapPromise;
}

function legacyMediaUrl(meta: string | null): string | null {
  if (!meta) return null;
  try {
    const parsed = JSON.parse(meta) as Record<string, unknown>;
    const mediaId = String(parsed.media_id ?? '')
      .replace(/[^-A-Za-z0-9_]/g, '')
      .slice(0, 40);
    return mediaId ? `/api/media/legacy/${mediaId}` : null;
  } catch {
    return null;
  }
}

function legacyPreview(body: string | null, meta: string | null): string {
  if (body && body.trim()) return String(body).slice(0, 20000);
  if (!meta) return '';
  try {
    const parsed = JSON.parse(meta) as Record<string, unknown>;
    return String(parsed.name ?? '[Media]').slice(0, 200);
  } catch {
    return '[Media]';
  }
}

function mapLegacyKind(kind: unknown): 'image' | 'video' | 'voice' | 'file' | 'sticker' | 'text' {
  const value = String(kind ?? 'text').toLowerCase();
  if (value === 'image' || value === 'photo' || value === 'img') return 'image';
  if (value === 'video') return 'video';
  if (value === 'voice' || value === 'audio' || value === 'ptt') return 'voice';
  if (value === 'file' || value === 'document') return 'file';
  if (value === 'sticker') return 'sticker';
  return 'text';
}

export interface LegacyMessageQuery {
  limit: number;
  /** `old_<id>` ko'rinishidagi eski xarabalar uchun sahifalash. */
  before?: ID | null;
  /** Oxirgi ko'rsatilgan xabardan oldingi vaqt (ms) — aralash sahifalash uchun. */
  beforeTime?: number | null;
}

/**
 * Eski suhbat xabarlarini yangi `nuri.messages` qatorlari bilan bir xil
 * ko'rinishga keltirib qaytaradi. Hech qanday yozuv amalga oshirilmaydi.
 */
export async function loadLegacyMessages(
  database: Database,
  chat: LegacyChatRow,
  options: LegacyMessageQuery,
): Promise<LegacyMessageRow[]> {
  const oldChatId = legacyChatId(chat);
  if (!oldChatId) return [];
  const userMap = await legacyUserMap(database);
  const beforeId = options.before?.startsWith('old_')
    ? options.before.slice(4).replace(/\D/g, '')
    : '';
  const params: Array<string | number> = [oldChatId];
  let condition = '';
  if (beforeId) {
    condition = ' AND CAST(id AS UNSIGNED) < CAST(? AS UNSIGNED)';
    params.push(beforeId);
  }
  if (Number.isFinite(options.beforeTime ?? Number.NaN)) {
    condition += ' AND CAST(created_at AS UNSIGNED) < CAST(? AS UNSIGNED)';
    params.push(Math.trunc(options.beforeTime as number));
  }
  params.push(Math.min(1000, options.limit * 2));
  const rows = await queryAll<LegacyRawMessage>(
    database,
    `SELECT id, chat_id, sender_id, kind, body, meta, created_at, edited
       FROM \`${LEGACY_SCHEMA}\`.messages
      WHERE chat_id = ? AND (deleted IS NULL OR deleted = 0)${condition}
      ORDER BY id DESC LIMIT ?`,
    params,
  );
  const newChatId = stringId(chat.id);
  // Migratsiya qisman bajarilgan chatlarda xabar ikki marta ko'rinmasligi uchun.
  const migrated = new Set<string>();
  try {
    const copied = await queryAll<{ mig_old_id: number | string | null }>(
      database,
      'SELECT mig_old_id FROM nuri.messages WHERE conversation_id = ? AND mig_old_id IS NOT NULL',
      [newChatId],
    );
    for (const row of copied) migrated.add(String(row.mig_old_id).replace(/\D/g, ''));
  } catch {
    /* eski ustun bo'lmasa faqat o'qish davom etadi */
  }
  const placeholder = userMap.get('__placeholder__') ?? '';
  return rows
    .filter((row) => !migrated.has(String(row.id).replace(/\D/g, '')))
    .slice(0, options.limit)
    .map((row) => ({
      id: `old_${stringId(row.id)}`,
      conversation_id: newChatId,
      sender_id: userMap.get(stringId(row.sender_id)) ?? placeholder,
      ciphertext: legacyPreview(row.body, row.meta),
      iv: '',
      is_encrypted: 0,
      msg_type: mapLegacyKind(row.kind),
      media_url: legacyMediaUrl(row.meta),
      reply_to_id: null,
      reactions_json: '{}',
      created_at: row.created_at ? new Date(Number(row.created_at)).toISOString() : null,
      edited_at: row.edited ? new Date(Number(row.edited)).toISOString() : null,
    }));
}

/** Bitta eski xabarni `old_<id>` javob havolasi uchun o'qiydi (faqat SELECT). */
export async function loadLegacyMessageById(
  database: Database,
  rawId: string | number,
): Promise<LegacyMessageRow | null> {
  const id = String(rawId).replace(/\D/g, '');
  if (!id) return null;
  const raw = await queryOne<LegacyRawMessage>(
    database,
    `SELECT id, chat_id, sender_id, kind, body, meta, created_at, edited
       FROM \`${LEGACY_SCHEMA}\`.messages WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!raw) return null;
  const chat = await queryOne<{ id: ID }>(
    database,
    'SELECT id FROM nuri.conversations WHERE handle = ? LIMIT 1',
    [`ochat${stringId(raw.chat_id)}`],
  );
  if (!chat) return null;
  const userMap = await legacyUserMap(database);
  const placeholder = userMap.get('__placeholder__') ?? '';
  return {
    id: `old_${stringId(raw.id)}`,
    conversation_id: stringId(chat.id),
    sender_id: userMap.get(stringId(raw.sender_id)) ?? placeholder,
    ciphertext: legacyPreview(raw.body, raw.meta),
    iv: '',
    is_encrypted: 0,
    msg_type: mapLegacyKind(raw.kind),
    media_url: legacyMediaUrl(raw.meta),
    reply_to_id: null,
    reactions_json: '{}',
    created_at: raw.created_at ? new Date(Number(raw.created_at)).toISOString() : null,
    edited_at: raw.edited ? new Date(Number(raw.edited)).toISOString() : null,
  };
}

/**
 * Suhbatlar ro'yxati uchun eski xabarlarni ham bitta so'rovda olamiz.
 * `chatDto` dagi har bir suhbat uchun alohida so'rov Workers subrequest
 * chekloviga tushib qoladi; bu yerda faqat oxirgi xabarlar qaytariladi.
 */
export async function loadLegacyLastMessages(
  database: Database,
  chats: LegacyChatRow[],
): Promise<Map<string, LegacyMessageRow>> {
  const result = new Map<string, LegacyMessageRow>();
  const pairs = chats
    .map((chat) => ({ newId: stringId(chat.id), oldId: legacyChatId(chat) }))
    .filter((pair): pair is { newId: string; oldId: string } => Boolean(pair.oldId));
  if (!pairs.length) return result;

  try {
    const userMap = await legacyUserMap(database);
    const oldIds = [...new Set(pairs.map((pair) => pair.oldId))];
    const newIds = [...new Set(pairs.map((pair) => pair.newId))];

    // Ko'chirilgan xabarlarni suhbat bo'yicha filtrlaymiz (faqat o'qish).
    const migratedByChat = new Map<string, Set<string>>();
    try {
      const placeholders = newIds.map(() => '?').join(', ');
      const copied = await queryAll<{ conversation_id: ID; mig_old_id: number | string | null }>(
        database,
        `SELECT conversation_id, mig_old_id FROM nuri.messages
          WHERE conversation_id IN (${placeholders}) AND mig_old_id IS NOT NULL`,
        newIds,
      );
      for (const row of copied) {
        const chatId = stringId(row.conversation_id);
        if (!migratedByChat.has(chatId)) migratedByChat.set(chatId, new Set());
        migratedByChat.get(chatId)!.add(String(row.mig_old_id).replace(/\D/g, ''));
      }
    } catch {
      // eski ustun bo'lmasa faqat o'qish davom etadi
    }

    const placeholders = oldIds.map(() => '?').join(', ');
    const rows = await queryAll<LegacyRawMessage>(
      database,
      `SELECT id, chat_id, sender_id, kind, body, meta, created_at, edited
         FROM (
           SELECT id, chat_id, sender_id, kind, body, meta, created_at, edited,
                  ROW_NUMBER() OVER (PARTITION BY chat_id ORDER BY id DESC) AS rn
             FROM \`${LEGACY_SCHEMA}\`.messages
            WHERE chat_id IN (${placeholders}) AND (deleted IS NULL OR deleted = 0)
         ) t WHERE rn <= 3`,
      oldIds,
    );
    const byOldChat = new Map<string, LegacyRawMessage[]>();
    for (const row of rows) {
      const oldId = String(row.chat_id);
      if (!byOldChat.has(oldId)) byOldChat.set(oldId, []);
      byOldChat.get(oldId)!.push(row);
    }

    const emptyMigrated = new Set<string>();
    for (const pair of pairs) {
      const candidates = byOldChat.get(pair.oldId) ?? [];
      const migrated = migratedByChat.get(pair.newId) ?? emptyMigrated;
      const row = candidates.find(
        (item) => !migrated.has(String(item.id).replace(/\D/g, '')),
      );
      if (!row) continue;
      result.set(pair.newId, {
        id: `old_${stringId(row.id)}`,
        conversation_id: pair.newId,
        sender_id: userMap.get(stringId(row.sender_id)) ?? userMap.get('__placeholder__') ?? '',
        ciphertext: legacyPreview(row.body, row.meta),
        iv: '',
        is_encrypted: 0,
        msg_type: mapLegacyKind(row.kind),
        media_url: legacyMediaUrl(row.meta),
        reply_to_id: null,
        reactions_json: '{}',
        created_at: row.created_at ? new Date(Number(row.created_at)).toISOString() : null,
        edited_at: row.edited ? new Date(Number(row.edited)).toISOString() : null,
      });
    }
  } catch {
    // Eski sxema mavjud bo'lmasa yangi xabarlar bilan ishlayveramiz.
  }
  return result;
}

/** Eski xabarlarning umumiy soni (suhbat ro'yxati uchun). */
export async function countLegacyMessages(
  database: Database,
  chat: LegacyChatRow,
): Promise<number> {
  const oldChatId = legacyChatId(chat);
  if (!oldChatId) return 0;
  const row = await queryOne<{ c: number | string }>(
    database,
    `SELECT COUNT(*) AS c FROM \`${LEGACY_SCHEMA}\`.messages
      WHERE chat_id = ? AND (deleted IS NULL OR deleted = 0)`,
    [oldChatId],
  );
  return row ? Number(row.c) : 0;
}

interface LegacyMediaRow {
  mime: string | null;
  name: string | null;
  chunks: number | string | null;
  complete: number | string | null;
  gone: number | string | null;
  dropped: number | string | null;
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function readLegacyChunk(
  env: Env,
  id: string,
  index: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const object = await env.MEDIA.get(`m/${id}/${index}`);
    if (object) return new Uint8Array(await object.arrayBuffer());
  } catch {
    /* R2 xatosi — zaxira jadvalga o'tish */
  }
  try {
    const database = db(env);
    const row = await queryOne<{ data: string }>(
      database,
      `SELECT data FROM \`${LEGACY_SCHEMA}\`.media_chunks WHERE media_id = ? AND idx = ? LIMIT 1`,
      [id, index],
    );
    return row?.data ? base64ToBytes(String(row.data)) : null;
  } catch {
    return null;
  }
}

async function* legacyPlainChunks(
  env: Env,
  database: Database,
  id: string,
  chunks: number,
  keys: MediaKeysRow | null,
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const subtle = globalThis.crypto?.subtle;
  const isCtr = !!keys && String(keys.enc) === 'ctr' && !!subtle;
  if (isCtr && keys) {
    const chunkSize = Number(keys.cs) || 2 * 1024 * 1024;
    const raw = base64ToBytes(String(keys.key_b64));
    const key = await subtle!.importKey('raw', raw, { name: 'AES-CTR', length: 256 }, false, [
      'decrypt',
    ]);
    const iv12 = base64ToBytes(String(keys.iv_b64)).slice(0, 12);
    for (let index = 0; index < chunks; index += 1) {
      const cipher = await readLegacyChunk(env, id, index);
      if (!cipher) return;
      const counter = new Uint8Array(16);
      counter.set(iv12, 0);
      new DataView(counter.buffer).setUint32(12, Math.floor((index * chunkSize) / 16));
      try {
        yield new Uint8Array(
          await subtle!.decrypt({ name: 'AES-CTR', counter, length: 32 }, key, cipher),
        );
      } catch {
        return;
      }
    }
    return;
  }
  if (keys && subtle) {
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let total = 0;
    for (let index = 0; index < chunks; index += 1) {
      const cipher = await readLegacyChunk(env, id, index);
      if (!cipher) return;
      parts.push(cipher);
      total += cipher.byteLength;
    }
    const cipher = new Uint8Array(new ArrayBuffer(total));
    let offset = 0;
    for (const part of parts) {
      cipher.set(part, offset);
      offset += part.byteLength;
    }
    try {
      const key = await subtle.importKey('raw', base64ToBytes(String(keys.key_b64)), 'AES-GCM', false, [
        'decrypt',
      ]);
      yield new Uint8Array(
        await subtle.decrypt(
          { name: 'AES-GCM', iv: base64ToBytes(String(keys.iv_b64)).slice(0, 12) },
          key,
          cipher,
        ),
      );
    } catch {
      /* kalit mos kelmasa fayl ochilmaydi */
    }
    return;
  }
  for (let index = 0; index < chunks; index += 1) {
    const part = await readLegacyChunk(env, id, index);
    if (!part) return;
    yield part;
  }
}

function toStream(
  generator: AsyncGenerator<Uint8Array<ArrayBuffer>>,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await generator.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await generator.return(undefined);
    },
  });
}

/** Eski media faylini faqat o'qib, yangi DTO sifatida beradi (hech qanday yozuv yo'q). */
export async function serveLegacyMedia(env: Env, rawId: string): Promise<Response> {
  const id = String(rawId ?? '')
    .replace(/[^-A-Za-z0-9_]/g, '')
    .slice(0, 40);
  if (!id) return new Response('Noto\'g\'ri media ID', { status: 400 });
  const database = db(env);
  const meta = await queryOne<LegacyMediaRow>(
    database,
    `SELECT mime, name, chunks, complete, gone, dropped FROM \`${LEGACY_SCHEMA}\`.media
      WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!meta || Number(meta.complete) !== 1 || Number(meta.gone) === 1 || Number(meta.dropped) === 1) {
    return new Response('Fayl topilmadi', { status: 404 });
  }
  const keys = await queryOne<MediaKeysRow>(
    database,
    'SELECT enc, key_b64, iv_b64, cs FROM nuri.mig_media_keys WHERE media_id = ? LIMIT 1',
    [id],
  );
  const chunks = Math.min(2000, Math.max(1, Number(meta.chunks) || 1));
  return new Response(
    toStream(legacyPlainChunks(env, database, id, chunks, keys ?? null)),
    {
      headers: {
        'content-type': String(meta.mime || 'application/octet-stream').slice(0, 100),
        'cache-control': 'private, max-age=31536000, immutable',
        'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(String(meta.name || 'fayl'))}`,
      },
    },
  );
}

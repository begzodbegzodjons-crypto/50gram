/**
 * Xabarlarga reaksiyalar: eski `reactions_json` (emoji -> son) faqat hisob
 * uchun ishlatiladi, foydalanuvchi bo'yicha haqiqiy holat yangi
 * `g2_reactions` jadvalida saqlanadi. Hech qanday qator o'chirilmaydi.
 */
import type { ID, Reaction } from '@50gram/shared';
import { execute, queryAll, queryOne, stringId, type Database } from './db';
import { newId, nowDb, parseReactionCounts } from './utils';

const ENTITY_TYPE = 'message_reaction';
let tableReady = false;

export async function ensureMessageReactionsTable(database: Database): Promise<void> {
  if (tableReady) return;
  await execute(
    database,
    `CREATE TABLE IF NOT EXISTS g2_reactions (
       id VARCHAR(26) NOT NULL PRIMARY KEY,
       user_id VARCHAR(32) NOT NULL,
       entity_type VARCHAR(24) NOT NULL,
       entity_id VARCHAR(32) NOT NULL,
       state VARCHAR(8) NOT NULL DEFAULT 'on',
       emoji VARCHAR(32) NULL,
       created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
       UNIQUE KEY uq_g2_reactions_pair (user_id, entity_type, entity_id),
       KEY idx_g2_reactions_entity (entity_type, entity_id)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  );
  tableReady = true;
}

/** Bir xabar uchun faol reaksiyalarni bitta so'rovda oladi. */
export async function loadMessageReactions(
  database: Database,
  messageIds: ID[],
): Promise<Map<ID, Reaction[]>> {
  const result = new Map<ID, Reaction[]>();
  const ids = [...new Set(messageIds.map(String))].filter(Boolean);
  if (!ids.length) return result;
  await ensureMessageReactionsTable(database);
  const placeholders = ids.map(() => '?').join(', ');
  const rows = await queryAll<{ entity_id: ID; user_id: ID; emoji: string | null }>(
    database,
    `SELECT entity_id, user_id, emoji FROM g2_reactions
      WHERE entity_type = ? AND state = 'on' AND entity_id IN (${placeholders})`,
    [ENTITY_TYPE, ...ids],
  );
  for (const row of rows) {
    const messageId = stringId(row.entity_id);
    const list = result.get(messageId) ?? [];
    list.push({ userId: stringId(row.user_id), emoji: row.emoji ?? '' });
    result.set(messageId, list);
  }
  return result;
}

/**
 * Emoji ikkinchi marta bosilganda reaksiya o'chiriladi; boshqa emoji
 * tanlansa eskisi yangisiga almashtiriladi. Eski hisob yangilanadi, lekin
 * hech qanday qator jismonan o'chirilmaydi.
 */
export async function toggleMessageReaction(
  database: Database,
  messageId: ID,
  userId: ID,
  emoji: string,
): Promise<'added' | 'removed' | 'changed'> {
  await ensureMessageReactionsTable(database);
  const existing = await queryOne<{ id: ID; emoji: string | null; state: string }>(
    database,
    `SELECT id, emoji, state FROM g2_reactions
      WHERE user_id = ? AND entity_type = ? AND entity_id = ? LIMIT 1`,
    [userId, ENTITY_TYPE, messageId],
  );
  const removing = Boolean(existing && existing.state === 'on' && existing.emoji === emoji);
  const timestamp = nowDb();

  if (removing) {
    await execute(database, "UPDATE g2_reactions SET state = 'off' WHERE id = ?", [existing!.id]);
  } else {
    await execute(
      database,
      `INSERT INTO g2_reactions (id, user_id, entity_type, entity_id, emoji, state, created_at)
       VALUES (?, ?, ?, ?, ?, 'on', ?)
       ON DUPLICATE KEY UPDATE emoji = ?, state = 'on', created_at = ?`,
      [newId(), userId, ENTITY_TYPE, messageId, emoji, timestamp, emoji, timestamp],
    );
  }

  const current = await queryOne<{ reactions_json: unknown }>(
    database,
    'SELECT reactions_json FROM nuri.messages WHERE id = ? LIMIT 1',
    [messageId],
  );
  if (current) {
    const counts = new Map<string, number>();
    for (const item of parseReactionCounts(current.reactions_json)) {
      counts.set(item.emoji, item.count);
    }
    if (existing?.state === 'on' && existing.emoji) {
      const previous = counts.get(existing.emoji) ?? 0;
      if (previous > 0) counts.set(existing.emoji, previous - 1);
    }
    if (!removing) counts.set(emoji, (counts.get(emoji) ?? 0) + 1);
    await execute(database, 'UPDATE nuri.messages SET reactions_json = ? WHERE id = ?', [
      JSON.stringify(Object.fromEntries(counts)),
      messageId,
    ]);
  }

  if (removing) return 'removed';
  return existing ? 'changed' : 'added';
}

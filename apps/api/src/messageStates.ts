/**
 * Xabarlarni "men uchun o'chirish" holati. Asl `nuri.messages` qatori hech
 * qachon o'chirilmaydi — faqat yangi `g2_message_states` jadvaliga belgi qo'yiladi.
 */
import type { ID } from '@50gram/shared';
import { execute, queryAll, type Database } from './db';
import { newId, nowDb } from './utils';

const CREATE_STATES_TABLE = `CREATE TABLE IF NOT EXISTS g2_message_states (
  id VARCHAR(32) NOT NULL PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL,
  message_id VARCHAR(128) NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'deleted',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_g2_message_states_user_message (user_id, message_id),
  KEY idx_g2_message_states_message (message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

let statesReady = false;

async function ensureStatesTable(database: Database): Promise<void> {
  if (statesReady) return;
  await execute(database, CREATE_STATES_TABLE);
  statesReady = true;
}

export async function markMessageDeleted(
  database: Database,
  userId: ID,
  messageId: string,
): Promise<void> {
  await ensureStatesTable(database);
  await execute(
    database,
    `INSERT INTO g2_message_states (id, user_id, message_id, state, created_at)
     VALUES (?, ?, ?, 'deleted', ?)
     ON DUPLICATE KEY UPDATE state = 'deleted'`,
    [newId(), String(userId), String(messageId), nowDb()],
  );
}

export async function loadDeletedMessageIds(
  database: Database,
  userId: ID,
  messageIds: string[],
): Promise<Set<string>> {
  const result = new Set<string>();
  if (!messageIds.length) return result;
  await ensureStatesTable(database);
  const placeholders = messageIds.map(() => '?').join(', ');
  const rows = await queryAll<{ message_id: string }>(
    database,
    `SELECT message_id FROM g2_message_states
      WHERE user_id = ? AND state = 'deleted' AND message_id IN (${placeholders})`,
    [String(userId), ...messageIds],
  );
  for (const row of rows) result.add(String(row.message_id));
  return result;
}

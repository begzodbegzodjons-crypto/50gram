/**
 * Foydalanuvchi bloklari faqat yangi `g2_user_blocks` jadvalida saqlanadi.
 * Eski `nuri.blocks` jadvali faqat o'qiladi va hech qachon o'zgartirilmaydi.
 */
import type { ID } from '@50gram/shared';
import { execute, queryAll, type Database } from './db';
import { newId, nowDb } from './utils';

const CREATE_BLOCKS_TABLE = `CREATE TABLE IF NOT EXISTS g2_user_blocks (
  id VARCHAR(32) NOT NULL PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL,
  blocked_id VARCHAR(32) NOT NULL,
  state VARCHAR(8) NOT NULL DEFAULT 'on',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_g2_user_blocks_pair (user_id, blocked_id),
  KEY idx_g2_user_blocks_target (blocked_id, state)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

let blocksReady = false;

async function ensureBlocksTable(database: Database): Promise<void> {
  if (blocksReady) return;
  await execute(database, CREATE_BLOCKS_TABLE);
  blocksReady = true;
}

export async function loadBlockedIds(database: Database, userId: ID): Promise<ID[]> {
  await ensureBlocksTable(database);
  const rows = await queryAll<{ blocked_id: ID }>(
    database,
    "SELECT blocked_id FROM g2_user_blocks WHERE user_id = ? AND state = 'on'",
    [String(userId)],
  );
  return rows.map((row) => String(row.blocked_id));
}

export async function isBlockedEither(
  database: Database,
  first: ID,
  second: ID,
): Promise<boolean> {
  await ensureBlocksTable(database);
  const rows = await queryAll<{ user_id: ID; blocked_id: ID }>(
    database,
    `SELECT user_id, blocked_id FROM g2_user_blocks
      WHERE state = 'on'
        AND ((user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?))`,
    [String(first), String(second), String(second), String(first)],
  );
  return rows.length > 0;
}

/** `state='off'` bilan saqlaymiz — hech qanday qator o'chirilmaydi. */
export async function setBlocked(
  database: Database,
  userId: ID,
  blockedId: ID,
  blocked: boolean,
): Promise<void> {
  await ensureBlocksTable(database);
  await execute(
    database,
    `INSERT INTO g2_user_blocks (id, user_id, blocked_id, state, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE state = VALUES(state)`,
    [newId(), String(userId), String(blockedId), blocked ? 'on' : 'off', nowDb()],
  );
}

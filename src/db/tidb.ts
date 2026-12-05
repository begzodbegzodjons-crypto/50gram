/**
 * MySQL/TiDB uchun umumiy yordamchilar (RETURNING yo'qligini qoplaydi).
 * Drayver tanlovi: src/db/index.tidb.ts (Workers/HTTP) yoki src/db/index.mysql.ts (lokal TCP).
 * `node scripts/use-dialect.mjs <postgres|mysql|mysql-local>` orqali almashtiriladi.
 */
import type { MySqlTable } from "drizzle-orm/mysql-core";
import { db } from "@/db";
import { randomUUID } from "node:crypto";

export const uid = () => randomUUID();

/** INSERT → yangi AUTO_INCREMENT id (blocks, rtc_signals). */
export async function insertReturningId(table: MySqlTable, values: Record<string, unknown>): Promise<number> {
  type Insertable = { insert: (t: MySqlTable) => { values: (v: Record<string, unknown>) => { $returningId: () => Promise<{ id: number }[]> } } };
  const rows = await (db as unknown as Insertable).insert(table).values(values).$returningId();
  return Number(rows[0]?.id ?? 0);
}

/** INSERT → kiritilgan qator (UUID jadvallar; MySQL'da RETURNING yo'q). */
export async function insertOne<T extends Record<string, unknown>>(table: MySqlTable, values: T): Promise<T> {
  type Insertable = { insert: (t: MySqlTable) => { values: (v: T) => Promise<unknown> } };
  await (db as unknown as Insertable).insert(table).values(values);
  return values;
}

/** MySQL'da 2-argumentli MAX() yo'q → GREATEST() */
export const GREATEST = "GREATEST";

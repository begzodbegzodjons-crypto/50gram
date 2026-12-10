/**
 * MySQL/TiDB uchun umumiy yordamchilar (PostgreSQL RETURNING yo'qligini qoplaydi).
 *   • $returningId() — autoincrement id'ni qaytaradi (drizzle mysql-core)
 *   • INSERT IGNORE ekvivalenti: .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } })
 */
import { db } from "@/db";

/** INSERT → yangi AUTO_INCREMENT id. */
export async function insertReturningId(
  table: Parameters<typeof db.insert>[0],
  values: Record<string, unknown>,
): Promise<number> {
  const rows = await db
    .insert(table)
    .values(values as never)
    .$returningId() as unknown as Array<Record<string, unknown>>;
  const first = rows[0] ?? {};
  const idValue = Object.values(first)[0];
  return Number(idValue ?? 0);
}

/** INSERT (multi-row) → har bir qatorning AUTO_INCREMENT id'lari. */
export async function insertReturningIds(
  table: Parameters<typeof db.insert>[0],
  values: Array<Record<string, unknown>>,
): Promise<number[]> {
  const out: number[] = [];
  for (const value of values) {
    out.push(await insertReturningId(table, value));
  }
  return out;
}

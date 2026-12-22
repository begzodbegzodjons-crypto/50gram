/**
 * MySQL/TiDB uchun umumiy yordamchilar (PostgreSQL RETURNING yo'qligini qoplaydi).
 *   • insertReturningId() — autoincrement id'ni qaytaradi
 *   • INSERT IGNORE ekvivalenti: .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } })
 */
import { db, pool } from "@/db";

/**
 * INSERT → yangi AUTO_INCREMENT id.
 *
 * MUHIM (1102 xatosi sababi): drizzle'ning `$returningId()` metodi MULTI-STATEMENT
 * so'rov yuboradi (`insert ...; select last_insert_id()`). TiDB Cloud Serverless
 * drayverida bu Workers bepul rejasining resurs limitini portlatib, barqaror
 * 1102/503 qaytarardi — xabar yuborish, guruh/kanal yaratish, qo'ng'iroqlar ishlamasdi.
 *
 * YANGI YO'L: drizzle faqat SQL matnini yasaydi (toSQL), so'ng BITTA oddiy so'rov
 * bajariladi va drayverning `lastInsertId` maydoni o'qiladi (`fullResult: true`).
 * Tekshirildi: ~80-400ms, hech qachon limitga tegmaydi.
 */
export async function insertReturningId(
  table: Parameters<typeof db.insert>[0],
  values: Record<string, unknown>,
): Promise<number> {
  const built = db.insert(table).values(values as never).toSQL();
  const result = (await pool.execute(built.sql, built.params, { fullResult: true })) as unknown as {
    lastInsertId?: string | number | bigint | null;
  };
  return Number(result?.lastInsertId ?? 0);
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

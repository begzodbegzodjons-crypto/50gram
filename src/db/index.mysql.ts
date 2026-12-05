/**
 * Lokal MySQL/MariaDB drayveri (TCP) — TiDB portini sinovdan o'tkazish uchun.
 * Ishlab chiqarishda (Workers) index.tidb.ts ishlatiladi.
 */
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "./schema";

const databaseUrl = process.env.TIDB_DATABASE_URL || process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");

export const pool = mysql.createPool({
  uri: databaseUrl,
  connectionLimit: Number(process.env.MYSQL_POOL_SIZE ?? 8),
  charset: "utf8mb4_unicode_ci",
  timezone: "Z",
  decimalNumbers: true,
});

// schema turi dialekt almashtirilgandan keyin mos keladi (mysql varianti)
export const db = drizzle(pool, { schema: schema as never, logger: false });

export async function withReadRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = String((e as Error)?.message ?? e);
      if (!/429|5\d\d|ETIMEDOUT|ECONNRESET|ECONNREFUSED|Too many/i.test(msg) || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 120 * (i + 1)));
    }
  }
  throw lastErr;
}

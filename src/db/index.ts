/**
 * Lokal MySQL/MariaDB drayveri (TCP) — TiDB portini sinovdan o'tkazish uchun.
 * Ishlab chiqarishda (Workers) index.tidb.ts ishlatiladi.
 */
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "./schema";
import { newId } from "@/lib/crypto";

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
export const db = drizzle(pool, { schema: schema as never, mode: "default", logger: false });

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

/** MySQL'da RETURNING yo'q → id'ni oldindan generatsiya qilib, qatorni qaytaramiz. */
export async function insertReturning(table: any, values: any): Promise<any[]> {
  const rows = Array.isArray(values) ? values : [values];
  const out: Record<string, unknown>[] = [];
  for (const v of rows) {
    const row = { ...v } as Record<string, unknown>;
    const hasAuto = !("id" in row);
    if (hasAuto) {
      if (!row.createdAt) row.createdAt = new Date();
      const res = await db.insert(table as never).values(row as never).$returningId();
      out.push({ ...row, ...(res[0] ?? {}) });
    } else {
      if (!row.id) row.id = newId();
      if (!row.createdAt) row.createdAt = new Date();
      if ("lastSeen" in row && !row.lastSeen) row.lastSeen = new Date();
      try {
        await db.insert(table as never).values(row as never);
      } catch (e) {
        if (!/Duplicate|UNIQUE|duplicate/i.test(String((e as Error)?.message ?? e))) throw e;
      }
      out.push(row);
    }
  }
  return out;
}

/** UPDATE ... RETURNING o'rniga: yangilash → where bo'yicha qayta o'qish. */
export async function updateReturning(table: any, set: any, where: any): Promise<any[]> {
  await db.update(table as never).set(set as never).where(where as never);
  return db.select().from(table as never).where(where as never).limit(1) as unknown as Promise<Record<string, unknown>[]>;
}

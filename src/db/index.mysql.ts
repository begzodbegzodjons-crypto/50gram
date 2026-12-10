/**
 * Lokal MySQL/MariaDB drayveri (TCP) — `node scripts/use-dialect.mjs mysql-local`
 * bilan aktivlashtiriladi. LAZY: build vaqtida ulanish ochilmaydi.
 * Production'da src/db/index.ts (TiDB Serverless HTTP) ishlatiladi.
 */
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "./schema";

type Box = { pool: mysql.Pool; db: ReturnType<typeof drizzle<typeof schema>> };
const g = globalThis as typeof globalThis & { __g50mysql?: Box };

function init(): Box {
  if (!g.__g50mysql) {
    const url = process.env.TIDB_DATABASE_URL || process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL (mysql://) is not set");
    if (url.startsWith("postgres")) {
      throw new Error("DATABASE_URL must use mysql:// — TiDB does not support the postgres protocol");
    }
    const pool = mysql.createPool({
      uri: url,
      connectionLimit: Number(process.env.MYSQL_POOL_SIZE ?? 8),
      charset: "utf8mb4_unicode_ci",
      timezone: "Z",
      decimalNumbers: true,
    });
    const db = drizzle(pool, { schema: schema as never, mode: "default", logger: false }) as unknown as Box["db"];
    g.__g50mysql = { pool, db };
  }
  return g.__g50mysql!;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export const pool: mysql.Pool = new Proxy({} as mysql.Pool, {
  get(_t, prop) {
    const target = init().pool as any;
    const v = target[prop];
    return typeof v === "function" ? v.bind(target) : v;
  },
});

export const db = new Proxy({} as Box["db"], {
  get(_t, prop) {
    const target = init().db as any;
    return typeof target[prop] === "function" ? target[prop].bind(target) : target[prop];
  },
}) as Box["db"];

/** O'qish so'rovlari uchun tranzient xatolarda qayta urinish. */
export async function withReadRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = String((e as Error)?.message ?? e);
      if (!/429|5\d\d|ETIMEDOUT|ECONNRESET|Too many/i.test(msg) || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 120 * (i + 1)));
    }
  }
  throw lastErr;
}

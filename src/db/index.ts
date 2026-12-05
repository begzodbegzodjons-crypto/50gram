/**
 * TiDB Cloud Serverless drayveri (Cloudflare Workers — HTTP).
 * LAZY: build vaqtida ulanish ochilmaydi, birinchi so'rovda ochiladi.
 */
import { connect } from "@tidbcloud/serverless";
import { drizzle } from "drizzle-orm/tidb-serverless";
import * as schema from "./schema";
import { newId } from "@/lib/crypto";

const globalForDb = globalThis as typeof globalThis & { __gram50Tidb?: ReturnType<typeof connect> };

function createLazyPool(): ReturnType<typeof connect> {
  let real: ReturnType<typeof connect> | null = null;
  const get = () => {
    if (!real) {
      const url = process.env.TIDB_DATABASE_URL || process.env.DATABASE_URL;
      if (!url) throw new Error("DATABASE_URL is required");
      real = connect({ url });
    }
    return real;
  };
  return new Proxy({} as ReturnType<typeof connect>, {
    get(_t, prop) {
      const target = get() as unknown as Record<string | symbol, unknown>;
      const v = target[prop];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

export const pool = globalForDb.__gram50Tidb ?? createLazyPool();
// schema turi dialekt almashtirilgandan keyin mos keladi (mysql varianti)
export const db = drizzle(pool, { schema: schema as never, logger: false });

/** O'qish so'rovlari uchun tranzient xatolarda qayta urinish (yozishda dublikat xavfi bor). */
export async function withReadRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = String((e as Error)?.message ?? e);
      if (!/429|5\d\d|fetch failed|ETIMEDOUT|ECONNRESET|Too many/i.test(msg) || i === attempts - 1) throw e;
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

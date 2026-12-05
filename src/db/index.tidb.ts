/**
 * TiDB Cloud Serverless drayveri (Cloudflare Workers — HTTP).
 * LAZY: build vaqtida ulanish ochilmaydi, birinchi so'rovda ochiladi.
 */
import { connect } from "@tidbcloud/serverless";
import { drizzle } from "drizzle-orm/tidb-serverless";
import * as schema from "./schema";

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

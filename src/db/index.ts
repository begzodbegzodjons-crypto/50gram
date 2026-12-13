/**
 * TiDB Cloud Serverless drayveri (Cloudflare Workers — HTTP, bepul reja uchun ideal).
 * LAZY: build vaqtida ulanish OCHILMAYDI — birinchi so'rovda yaratiladi,
 * shuning uchun CI'da DATABASE_URL bo'lmasa ham build muvaffaqiyatli o'tadi.
 *
 * TCP yo'q: Workers'dan TiDB'ga HTTPS API orqali boradi (bepul reja limitlari
 * ichida, hyperdrive/socks talab qilmaydi).
 */
import { connect } from "@tidbcloud/serverless";
import { drizzle } from "drizzle-orm/tidb-serverless";
import * as schema from "./schema";

type Client = ReturnType<typeof connect>;
type Box = { client: Client; db: ReturnType<typeof drizzle<typeof schema>> };
const g = globalThis as typeof globalThis & { __g50tidb?: Box };

function init(): Box {
  if (!g.__g50tidb) {
    const url = process.env.TIDB_DATABASE_URL || process.env.DATABASE_URL;
    if (!url) throw new Error("TIDB_DATABASE_URL is not set");
    if (url.startsWith("postgres")) {
      throw new Error("TIDB_DATABASE_URL must use mysql:// — TiDB does not support the postgres protocol");
    }
    const client = connect({ url });
    const db = drizzle(client, { schema: schema as never, logger: false }) as unknown as Box["db"];
    g.__g50tidb = { client, db };
  }
  return g.__g50tidb!;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export const pool: Client = new Proxy({} as Client, {
  get(_t, prop) {
    const target = init().client as any;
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

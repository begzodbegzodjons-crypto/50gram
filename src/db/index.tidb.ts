/**
 * TiDB Cloud Serverless drayveri (Cloudflare Workers — HTTP). LAZY: build vaqtida ulanmaydi.
 * Faqat MySQL wire protokoli: TIDB_DATABASE_URL ustuvor, DATABASE_URL zaxira.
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
    // schema turi dialekt almashtirilgandan keyin mos keladi (mysql varianti)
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
    const v = target[prop];
    return typeof v === "function" ? v.bind(target) : v;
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
      const res = await db.insert(table as never).values(row as never).$returningId();
      out.push({ ...row, ...(res[0] ?? {}) });
    } else {
      if (!row.id) row.id = newIdSafe();
      if (!row.createdAt) row.createdAt = new Date();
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

/** UPDATE … RETURNING o'rniga: yangilash → where bo'yicha qayta o'qish. */
export async function updateReturning(table: any, set: any, where: any): Promise<any[]> {
  await db.update(table as never).set(set as never).where(where as never);
  return db.select().from(table as never).where(where as never).limit(1) as unknown as Promise<any[]>;
}

function newIdSafe(): string {
  const { newId } = require("@/lib/crypto") as typeof import("@/lib/crypto");
  return newId();
}

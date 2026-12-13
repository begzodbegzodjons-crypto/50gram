/**
 * Prisma klient — TiDB Cloud Serverless HTTP drayveri orqali.
 * Cloudflare Workers'da ishlaydi (TCP yo'q — HTTPS API), engine binary kerak emas.
 * LAZY: build vaqtida ulanmaydi — birinchi so'rovda yaratiladi.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaTiDBCloud } from "@tidbcloud/prisma-adapter";

type Box = { prisma: PrismaClient };
const g = globalThis as typeof globalThis & { __g50admin?: Box };

function init(): Box {
  if (!g.__g50admin) {
    const url = process.env.TIDB_DATABASE_URL || process.env.DATABASE_URL;
    if (!url) throw new Error("TIDB_DATABASE_URL o'rnatilmagan");
    const adapter = new PrismaTiDBCloud({ url });
    const prisma = new PrismaClient({ adapter });
    g.__g50admin = { prisma };
  }
  return g.__g50admin!;
}

export function getPrisma(): PrismaClient {
  return init().prisma;
}

/** Qulaylik: modullar uchun qisqa import. */
export const prisma = new Proxy({} as PrismaClient, {
  get(_t, prop, receiver) {
    const client = getPrisma() as unknown as Record<string | symbol, unknown>;
    return Reflect.get(client, prop, receiver);
  },
});

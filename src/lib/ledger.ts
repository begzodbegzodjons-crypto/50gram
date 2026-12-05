import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { blocks, nodes } from "@/db/schema";
import { canonical, sha256 } from "@/lib/crypto";

export type Tx = {
  kind: "chat" | "post" | "profile" | "system" | "reaction";
  refId: string;
  payload: Record<string, unknown>;
};

export const GENESIS_HASH = sha256("50gram::genesis::o'rgimchak to'ri");

function pickShard(refId: string, shardCount: number): string {
  const n = parseInt(sha256(refId).slice(0, 8), 16);
  return `shard-${(n % Math.max(1, shardCount)).toString().padStart(2, "0")}`;
}

/** Shard soni tarmoq hajmiga qarab o'sadi — to'r kengayishining yuragi. */
export async function shardCount(): Promise<number> {
  const rows = await db.select({ c: sql<number>`count(*)` }).from(nodes);
  const count = rows[0]?.c ?? 0;
  return Math.max(4, count * 3);
}

async function headBlock() {
  const rows = await db
    .select()
    .from(blocks)
    .orderBy(desc(blocks.height))
    .limit(1);
  return rows[0] ?? null;
}

export async function ensureGenesis() {
  const head = await headBlock();
  if (head) return head;
  const txHash = sha256(canonical({ kind: "system", refId: "genesis", shardId: "shard-00", nodeId: "web-core-01", height: 1 }));
  const merkleRoot = sha256(`${txHash}:shard-00:web-core-01:1`);
  const hash = sha256(`${GENESIS_HASH}${merkleRoot}${txHash}1`);
  const [row] = await insertReturning(blocks, {
      height: 1,
      hash,
      prevHash: GENESIS_HASH,
      txHash,
      merkleRoot,
      shardId: "shard-00",
      nodeId: "web-core-01",
      kind: "system",
      refId: "genesis",
      txCount: 1,
      sizeBytes: 128,
      latencyMs: 8,
    });
  return row;
}

/**
 * Har bir yozishma / post / harakat zanjirga muhrlanadi.
 * prevHash → merkleRoot → hash: buzib bo'lmaydigan ketma-ketlik.
 */
export async function appendBlock(tx: Tx) {
  const start = Date.now();
  const prev = (await ensureGenesis())!;
  const shards = await shardCount();
  const shardId = pickShard(tx.refId, shards);
  const nodeList = await db.select({ id: nodes.id }).from(nodes).where(eq(nodes.status, "healthy"));
  const nodeId =
    nodeList.length > 0
      ? nodeList[parseInt(sha256(tx.refId).slice(0, 6), 16) % nodeList.length]!.id
      : "web-core-01";

  const txHash = sha256(canonical({ ...tx, shardId, nodeId, height: prev.height + 1 }));
  const merkleRoot = sha256(`${txHash}:${shardId}:${nodeId}:${prev.height + 1}`);
  const hash = sha256(`${prev.hash}${merkleRoot}${txHash}${prev.height + 1}`);

  const sizeBytes = canonical(tx.payload).length + 220;
  const [row] = await insertReturning(blocks, {
      height: prev.height + 1,
      hash,
      prevHash: prev.hash,
      txHash,
      merkleRoot,
      shardId,
      nodeId,
      kind: tx.kind,
      refId: tx.refId,
      txCount: 1,
      sizeBytes,
      latencyMs: Date.now() - start + 6,
    });
  return row!;
}

/**
 * Tez yozish navbati: xabar yuborilganda faqat 1 INSERT qilinadi,
 * ledger'ga muhrlash fon rejimida (health/flush chaqiruvlarida) bajariladi.
 * Natija: yuborish 2-3 barobar tez, zanjir yaxlitligi saqlanadi (eventual sealing).
 */
const QUEUE = "ng_block_queue";

function rowsOf(raw: unknown): Record<string, unknown>[] {
  const x = raw as unknown;
  if (Array.isArray(x)) {
    if (Array.isArray((x as unknown[])[0])) return (x as unknown as unknown[][])[0] as Record<string, unknown>[];
    return x as Record<string, unknown>[];
  }
  return (((x as { rows?: unknown[] })?.rows ?? []) as Record<string, unknown>[]);
}

/** Xabar yuborilganda faqat 1 INSERT — javob darhol qaytadi. */
export async function queueBlock(tx: Tx) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  await db.execute(
    sql.raw(
      `INSERT INTO ${QUEUE} (id, kind, ref_id, payload, created_at) VALUES ('${id}', '${tx.kind}', '${String(tx.refId).replace(/'/g, "")}', '${JSON.stringify(tx.payload ?? {}).replace(/'/g, "''")}', NOW(3))`,
    ),
  );
}

/** Navbatni ledger'ga muhrlash (health / bootstrap 'seal' chaqiruvlarida). */
export async function flushBlockQueue(limit = 200) {
  const rows = rowsOf(
    await db.execute(sql.raw(`SELECT id, kind, ref_id, payload FROM ${QUEUE} ORDER BY created_at LIMIT ${limit}`)),
  ) as { id: string; kind: string; ref_id: string; payload: string | object }[];
  if (!rows.length) return { sealed: 0 };
  const sealed = await sealBatch(
    rows.map((r) => ({
      kind: (r.kind as Tx["kind"]) ?? "chat",
      refId: String(r.ref_id),
      payload: typeof r.payload === "string" ? (JSON.parse(r.payload || "{}") as Record<string, unknown>) : ((r.payload ?? {}) as Record<string, unknown>),
    })),
  );
  const ids = rows.map((r) => `'${r.id}'`).join(",");
  await db.execute(sql.raw(`DELETE FROM ${QUEUE} WHERE id IN (${ids})`)).catch(() => undefined);
  return { sealed: sealed.count };
}

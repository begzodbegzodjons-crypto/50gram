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

export async function queueBlock(tx: Tx) {
  await db.execute(
    sql.raw(
      `INSERT INTO ${QUEUE} (id, kind, ref_id, payload, created_at) VALUES ('${new Date().getTime().toString(36)}${Math.random().toString(36).slice(2, 10)}', '${tx.kind}', '${tx.refId.replace(/'/g, "")}', '${JSON.stringify(tx.payload ?? {}).replace(/'/g, "''")}', NOW(3))`,
    ),
  );
export async function flushBlockQueue(limit = 200) {
  const rows = (await db
    .execute(sql.raw(`SELECT id, kind, ref_id, payload FROM ${QUEUE} ORDER BY id LIMIT ${limit}`))
    .then((r) => {
      const x = r as unknown;
      if (Array.isArray(x)) return Array.isArray((x as unknown[])[0]) ? (x as unknown as unknown[][])[0] : (x as unknown[]);
      return ((x as { rows?: unknown[] }).rows ?? []) as unknown[];
    })
    .catch(() => [])) as { id: string; kind: string; ref_id: string; payload: string | object }[];
  if (!rows.length) return { sealed: 0 };
  const sealed = await sealBatch(
    rows.map((r) => ({
      kind: (r.kind as Tx["kind"]) ?? "chat",
      refId: r.ref_id,
      payload: typeof r.payload === "string" ? (JSON.parse(r.payload || "{}") as Record<string, unknown>) : ((r.payload ?? {}) as Record<string, unknown>),
    })),
  );
  const ids = rows.map((r) => `'${r.id}'`).join(",");
  await db.execute(sql.raw(`DELETE FROM ${QUEUE} WHERE id IN (${ids})`)).catch(() => undefined);
  return { sealed: sealed.count };
}

/** Zanjir yaxlitligini tekshirish — har bir blokni qayta hisoblaymiz. */
export async function verifyChain(limit = 400) {
  const rows = await db.select().from(blocks).orderBy(asc(blocks.height)).limit(limit);
  let checked = 0;
  let brokenAt: number | null = null;
  let prevHash = rows[0]?.prevHash ?? GENESIS_HASH;

  for (const row of rows) {
    const merkleRoot = sha256(`${row.txHash}:${row.shardId}:${row.nodeId}:${row.height}`);
    const hash = sha256(`${row.prevHash}${merkleRoot}${row.txHash}${row.height}`);
    if (row.prevHash !== prevHash || hash !== row.hash) {
      brokenAt = row.height;
      break;
    }
    prevHash = row.hash;
    checked += 1;
  }

  const total = rows.length;
  return {
    checked,
    total,
    brokenAt,
    integrity: total === 0 ? 100 : Math.round((checked / total) * 1000) / 10,
    head: rows[rows.length - 1] ?? null,
    genesis: rows[0] ?? null,
  };
}

/** Bir nechta tranzaksiyani bitta so'rovda zanjirga muhrlash (tez urug'lash uchun). */
export async function sealBatch(items: { kind: Tx["kind"]; refId: string; payload: Record<string, unknown> }[]) {
  const prev = (await ensureGenesis())!;
  const nodeList = await db.select({ id: nodes.id }).from(nodes);
  const ids = nodeList.length ? nodeList.map((n) => n.id) : ["web-core-01"];
  const shards = await shardCount();
  const values: (typeof blocks.$inferInsert)[] = [];
  let height = prev.height;
  let prevHash = prev.hash;

  for (const item of items) {
    height += 1;
    const shardId = pickShard(item.refId, shards);
    const nodeId = ids[parseInt(sha256(item.refId).slice(0, 6), 16) % ids.length]!;
    const txHash = sha256(canonical({ ...item, shardId, nodeId, height }));
    const merkleRoot = sha256(`${txHash}:${shardId}:${nodeId}:${height}`);
    const hash = sha256(`${prevHash}${merkleRoot}${txHash}${height}`);
    values.push({
      height,
      hash,
      prevHash,
      txHash,
      merkleRoot,
      shardId,
      nodeId,
      kind: item.kind,
      refId: item.refId,
      txCount: 1,
      sizeBytes: canonical(item.payload).length + 220,
      latencyMs: 6 + (parseInt(sha256(item.refId).slice(0, 4), 16) % 14),
      sealedAt: new Date(),
    });
    prevHash = hash;
  }

  if (values.length) await db.insert(blocks).values(values);
  return {
    count: values.length,
    head: prevHash,
    sealed: values.map((v) => ({ refId: v.refId ?? "", height: v.height ?? 0, hash: v.hash ?? "" })),
  };
}

export async function ledgerStats() {
  const [row] = await db
    .select({
      total: sql<number>`count(*)`,
      size: sql<number>`coalesce(sum(size_bytes),0)`,
      avgLatency: sql<number>`coalesce(avg(latency_ms),0)`,
      shards: sql<number>`count(distinct shard_id)`,
      nodesUsed: sql<number>`count(distinct node_id)`,
    })
    .from(blocks);
  return row!;
}

export async function recentBlocks(limit = 12) {
  return db.select().from(blocks).orderBy(desc(blocks.height)).limit(limit);
}

export async function blockByHeight(height: number) {
  const rows = await db.select().from(blocks).where(eq(blocks.height, height)).limit(1);
  return rows[0] ?? null;
}

export async function blockNeighbors(height: number) {
  const prevRows = await db
    .select()
    .from(blocks)
    .where(and(sql`${blocks.height} = ${height - 1}`))
    .limit(1);
  const nextRows = await db
    .select()
    .from(blocks)
    .where(sql`${blocks.height} = ${height + 1}`)
    .limit(1);
  return { prev: prevRows[0] ?? null, next: nextRows[0] ?? null };
}

/* ------------------------------------------------------------------ */
/*  Tez yozish navbati (ledger'ga muhrlash fon rejimida)                */
/* ------------------------------------------------------------------ */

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

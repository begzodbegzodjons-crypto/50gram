/**
 * WebRTC signalizatsiyasi — TiDB orqali (Cloudflare bepul reja: Durable Objects yo'q).
 * Signal rows: scope (qongiroq|jonli) + scope_id + to_user_id bo'yicha polling.
 */
import { and, asc, eq, gt, lt } from "drizzle-orm";
import { db } from "@/db";
import { rtcSignals } from "@/db/schema-rtc";
import { insertReturningId } from "@/db/tidb";

export type SignalKind = "hello" | "offer" | "answer" | "ice" | "bye";
export type SignalScope = "qongiroq" | "jonli";

export type IncomingSignal = {
  id: number;
  from: number;
  kind: SignalKind;
  payload: unknown;
};

const SIGNAL_TTL_MS = 5 * 60_000;

export async function sendSignal(
  scope: SignalScope,
  scopeId: number,
  fromUserId: number,
  toUserId: number,
  kind: SignalKind,
  payload: unknown,
): Promise<void> {
  await insertReturningId(rtcSignals, {
    scope,
    scopeId,
    fromUserId,
    toUserId,
    kind,
    payload: JSON.stringify(payload ?? null),
  });
  // Davriy tozalash (signal 5 daqiqadan eskirgan bo'lsa kerak emas)
  if (Math.random() < 0.06) {
    try {
      await db.delete(rtcSignals).where(lt(rtcSignals.createdAt, new Date(Date.now() - SIGNAL_TTL_MS)));
    } catch {
      /* tozalash muhim emas */
    }
  }
}

export async function listSignals(
  scope: SignalScope,
  scopeId: number,
  toUserId: number,
  since: number,
): Promise<IncomingSignal[]> {
  const rows = await db
    .select()
    .from(rtcSignals)
    .where(
      and(
        eq(rtcSignals.scope, scope),
        eq(rtcSignals.scopeId, scopeId),
        eq(rtcSignals.toUserId, toUserId),
        gt(rtcSignals.id, since),
      ),
    )
    .orderBy(asc(rtcSignals.id))
    .limit(60);
  return rows.map((row) => {
    let payload: unknown = null;
    try {
      payload = JSON.parse(row.payload);
    } catch {
      payload = row.payload;
    }
    return { id: row.id, from: row.fromUserId, kind: row.kind as SignalKind, payload };
  });
}

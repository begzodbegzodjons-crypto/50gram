import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { userBlocks as blocks, users } from "@/db/schema";
import { newId } from "@/lib/crypto";

export type BlockSets = { iBlock: Set<string>; blockedMe: Set<string> };

/** Ikkala yo'nalishdagi bloklarni bitta so'rovda olish. */
export async function blockSets(userId: string): Promise<BlockSets> {
  const rows = await db.select().from(blocks).where(or(eq(blocks.userId, userId), eq(blocks.blockedId, userId)));
  const iBlock = new Set<string>();
  const blockedMe = new Set<string>();
  for (const r of rows) {
    if (r.userId === userId) iBlock.add(r.blockedId);
    else blockedMe.add(r.userId);
  }
  return { iBlock, blockedMe };
}

export async function isBlockedBetween(a: string, b: string): Promise<boolean> {
  if (!a || !b || a === b) return false;
  const rows = await db
    .select({ id: blocks.id })
    .from(blocks)
    .where(or(and(eq(blocks.userId, a), eq(blocks.blockedId, b)), and(eq(blocks.userId, b), eq(blocks.blockedId, a))))
    .limit(1);
  return rows.length > 0;
}

export async function blockUser(userId: string, blockedId: string, reason?: string) {
  if (userId === blockedId) throw new Error("O'zingizni bloklay olmaysiz");
  await db
    .insert(blocks)
    .values({ id: newId(), userId, blockedId, reason: reason ?? null })
    .onDuplicateKeyUpdate({ set: { reason: reason ?? null } });
  return true;
}

export async function unblockUser(userId: string, blockedId: string) {
  await db.delete(blocks).where(and(eq(blocks.userId, userId), eq(blocks.blockedId, blockedId)));
  return true;
}

export async function listBlocked(userId: string) {
  const rows = await db.select().from(blocks).where(eq(blocks.userId, userId));
  if (!rows.length) return [];
  const people = await db.select().from(users).where(inArray(users.id, rows.map((r) => r.blockedId)));
  const map = new Map(people.map((p) => [p.id, p]));
  return rows.map((r) => {
    const u = map.get(r.blockedId);
    return {
      id: r.id,
      blockedId: r.blockedId,
      reason: r.reason,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
      user: u ? { id: u.id, name: u.name, username: u.username, avatarUrl: u.avatarUrl } : null,
    };
  });
}

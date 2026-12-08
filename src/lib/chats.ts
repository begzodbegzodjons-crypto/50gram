import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, chats, posts } from "@/db/schema";
import { newId } from "@/lib/crypto";

/**
 * Chat yordamchilari (TASK 7, perf): avval @/lib/legacy'dan import qilinardi —
 * bu /api/chats bundle'iga butun legacy generatorini tortib kirardi. Endi
 * arzon, mustaqil modul: /api/chats faqat shu fayldan import qiladi.
 */

/** Direct chat topish (yo'q bo'lsa yaratish) — /api/chats POST, /api/contacts. */
export async function ensureChatExists(userId: string, peerId: string) {
  const rows = await db
    .select({ chatId: chats.id })
    .from(chats)
    .innerJoin(chatMembers, eq(chatMembers.chatId, chats.id))
    .where(and(eq(chats.type, "direct"), eq(chatMembers.userId, userId)));
  for (const r of rows) {
    const members = await db.select().from(chatMembers).where(eq(chatMembers.chatId, r.chatId));
    if (members.some((m) => m.userId === peerId)) return r.chatId;
  }
  const chatId = newId();
  await db.insert(chats).values({ id: chatId, type: "direct", ownerId: userId, membersCount: 2, lastMessageAt: new Date() });
  await db.insert(chatMembers).values([
    { id: newId(), chatId, userId },
    { id: newId(), chatId, userId: peerId },
  ]);
  return chatId;
}

/** Story ko'rish sanash (viewers + views) — /api/interactions. */
export async function addStoryView(postId: string, userId: string) {
  const rows = await db.select().from(posts).where(sql`${posts.id} = ${postId} and ${posts.kind} = 'story'`).limit(1);
  const p = rows[0];
  if (!p || (p.viewers ?? []).includes(userId)) return;
  await db.update(posts).set({ viewers: [...(p.viewers ?? []), userId], views: p.views + 1 }).where(sql`${posts.id} = ${postId}`);
}

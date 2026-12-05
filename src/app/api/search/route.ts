import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, chats, messages, posts, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { serializeMessages, userLite } from "@/lib/dto";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await requireUser();
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (q.length < 1) return Response.json({ users: [], chats: [], messages: [], posts: [], tags: [] });

  const like = `%${q}%`;

  const [userRows, chatRows, msgRows, postRows] = await Promise.all([
    db
      .select()
      .from(users)
      .where(sql`${users.username} ilike ${like} or ${users.name} ilike ${like} or ${users.city} ilike ${like} or ${users.phone} ilike ${like} or regexp_replace(coalesce(${users.phone}, ''), '\D', '', 'g') like ${`%${q.replace(/\D/g, "") || "____"}%`}`)
      .limit(8),
    db
      .select()
      .from(chats)
      .innerJoin(chatMembers, eq(chatMembers.chatId, chats.id))
      .where(sql`${chatMembers.userId} = ${user.id} and (${chats.title} ilike ${like} or ${chats.about} ilike ${like})`)
      .limit(6),
    db
      .select({ row: messages })
      .from(messages)
      .innerJoin(chatMembers, eq(chatMembers.chatId, messages.chatId))
      .where(sql`${chatMembers.userId} = ${user.id} and ${messages.body} ilike ${like}`)
      .orderBy(desc(messages.createdAt))
      .limit(10),
    db
      .select()
      .from(posts)
      .where(sql`${posts.caption} ilike ${like} or ${posts.location} ilike ${like}`)
      .orderBy(desc(posts.createdAt))
      .limit(8),
  ]);

  const authorIds = Array.from(new Set(postRows.map((p) => p.authorId)));
  const postAuthors = authorIds.length ? await db.select().from(users).where(inArray(users.id, authorIds)) : [];

  return Response.json({
    users: userRows.map((u) => userLite(u)),
    chats: chatRows.map((c) => ({ id: c.chats.id, title: c.chats.title, avatarUrl: c.chats.avatarUrl, type: c.chats.type })),
    messages: await serializeMessages(msgRows.map((m) => m.row), user.id),
    posts: postRows.map((p) => ({
      id: p.id,
      kind: p.kind,
      caption: p.caption,
      mediaUrl: p.mediaUrl,
      thumbUrl: p.thumbUrl,
      mediaType: p.mediaType,
      likesCount: p.likesCount,
      views: p.views,
      author: postAuthors.find((a) => a.id === p.authorId) ? userLite(postAuthors.find((a) => a.id === p.authorId)!) : null,
      createdAt: p.createdAt.toISOString(),
    })),
    tags: Array.from(new Set(postRows.flatMap((p) => p.hashtags).filter((t) => t.includes(q.toLowerCase())))),
    phoneQuery: q.replace(/\D/g, "").length >= 6,
  });
}

import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { comments, likes, postReactions, posts, users } from "@/db/schema";
import { userLite } from "@/lib/dto";
import { memo } from "@/lib/dto";
import type { LentaItem, UserLite } from "@/lib/types";

/** Butun ilova bo'ylab yagona lenta: e'lonlar, maqolalar, rasmlar + story va yangi rasm qo'yganlar. */
export async function buildLenta(userId: string, limit = 30): Promise<LentaItem[]> {
  return memo(`lenta:${userId}:${limit}`, 12_000, () => buildLentaRaw(userId, limit));
}

async function buildLentaRaw(userId: string, limit: number): Promise<LentaItem[]> {
  const since = new Date(Date.now() - 14 * 864e5);

  const [postRows, storyRows, avatarRows, myLikes, myReactions] = await Promise.all([
    db
      .select()
      .from(posts)
      .where(and(inArray(posts.kind, ["announcement", "article", "feed", "short"]), gt(posts.createdAt, since)))
      .orderBy(desc(posts.createdAt))
      .limit(limit),
    db
      .select()
      .from(posts)
      .where(and(eq(posts.kind, "story"), gt(posts.createdAt, new Date(Date.now() - 24 * 36e5))))
      .orderBy(desc(posts.createdAt))
      .limit(24),
    db
      .select()
      .from(users)
      .where(sql`${users.avatarUpdatedAt} is not null and ${users.avatarUpdatedAt} > ${new Date(Date.now() - 7 * 864e5)}`)
      .orderBy(desc(users.avatarUpdatedAt))
      .limit(16),
    db.select().from(likes).where(and(eq(likes.userId, userId), eq(likes.targetType, "post"))),
    db.select().from(postReactions).where(eq(postReactions.userId, userId)),
  ]);

  const authorIds = Array.from(
    new Set([...postRows.map((p) => p.authorId), ...storyRows.map((s) => s.authorId), ...avatarRows.map((a) => a.id)]),
  );
  const authors = authorIds.length ? await db.select().from(users).where(inArray(users.id, authorIds)) : [];
  const authorMap = new Map(authors.map((a) => [a.id, a]));
  const lite = (id: string): UserLite => {
    const a = authorMap.get(id);
    return a
      ? userLite(a)
      : { id, username: "user", name: "Foydalanuvchi", avatarUrl: null, verified: false, premium: false, status: "offline" };
  };

  const likedSet = new Set(myLikes.map((l) => l.targetId));
  const myReactionSet = new Set(myReactions.map((r) => `${r.postId}:${r.emoji}`));

  // reaksiyalar va izohlar (bitta so'rovda, guruhlab)
  const postIds = postRows.map((p) => p.id);
  const [reactionRows, commentRows] = postIds.length
    ? await Promise.all([
        db.select().from(postReactions).where(inArray(postReactions.postId, postIds)),
        db.select().from(comments).where(inArray(comments.postId, postIds)).orderBy(desc(comments.createdAt)).limit(300),
      ])
    : [[], []];

  const reactionMap = new Map<string, { emoji: string; count: number; mine: boolean }[]>();
  for (const r of reactionRows) {
    const arr = reactionMap.get(r.postId) ?? [];
    const found = arr.find((x) => x.emoji === r.emoji);
    if (found) {
      found.count += 1;
      found.mine = found.mine || myReactionSet.has(`${r.postId}:${r.emoji}`);
    } else arr.push({ emoji: r.emoji, count: 1, mine: myReactionSet.has(`${r.postId}:${r.emoji}`) });
    reactionMap.set(r.postId, arr);
  }

  const commentUsers = commentRows.length
    ? await db.select().from(users).where(inArray(users.id, Array.from(new Set(commentRows.map((c) => c.userId)))))
    : [];
  const cuMap = new Map(commentUsers.map((u) => [u.id, u]));
  const commentMap = new Map<string, { id: string; body: string; createdAt: string; user: UserLite }[]>();
  for (const c of commentRows) {
    const arr = commentMap.get(c.postId) ?? [];
    if (arr.length < 3) {
      const u = cuMap.get(c.userId);
      arr.push({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
        user: u ? userLite(u) : { id: c.userId, username: "user", name: "Foydalanuvchi", avatarUrl: null, verified: false, premium: false, status: "offline" },
      });
    }
    commentMap.set(c.postId, arr);
  }

  const items: (LentaItem & { at: number })[] = [];

  for (const p of postRows) {
    items.push({
      type: "post",
      id: p.id,
      kind: p.kind,
      title: p.title ?? null,
      text: p.caption ?? null,
      mediaUrl: p.mediaUrl || null,
      thumbUrl: p.thumbUrl ?? null,
      mediaType: p.mediaType,
      hashtags: (p.hashtags ?? []) as string[],
      location: p.location ?? null,
      views: p.views,
      likes: p.likesCount,
      liked: likedSet.has(p.id),
      commentsCount: p.commentsCount,
      reactions: (reactionMap.get(p.id) ?? []).sort((a, b) => b.count - a.count),
      author: lite(p.authorId),
      createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : new Date().toISOString(),
      comments: commentMap.get(p.id) ?? [],
      at: p.createdAt ? new Date(p.createdAt).getTime() : 0,
    });
  }

  const seenStoryUser = new Set<string>();
  for (const s of storyRows) {
    if (seenStoryUser.has(s.authorId)) continue;
    seenStoryUser.add(s.authorId);
    items.push({
      type: "story",
      id: s.id,
      userId: s.authorId,
      mediaUrl: s.mediaUrl,
      caption: s.caption ?? null,
      author: lite(s.authorId),
      views: s.views,
      createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : new Date().toISOString(),
      at: s.createdAt ? new Date(s.createdAt).getTime() : 0,
    });
  }

  for (const a of avatarRows) {
    items.push({
      type: "avatar",
      id: `avatar-${a.id}`,
      userId: a.id,
      avatarUrl: a.avatarUrl ?? "",
      author: userLite(a),
      createdAt: a.avatarUpdatedAt ? new Date(a.avatarUpdatedAt).toISOString() : new Date().toISOString(),
      at: a.avatarUpdatedAt ? new Date(a.avatarUpdatedAt).getTime() : 0,
    });
  }

  return items.sort((x, y) => y.at - x.at).slice(0, limit + 12) as LentaItem[];
}

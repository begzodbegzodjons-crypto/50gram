import { and, eq, sql } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { comments, follows, likes, notifications, postReactions, posts, users } from "@/db/schema";
import { isBlockedBetween } from "@/lib/blocks";
import { requireUser } from "@/lib/auth";
import { invalidate, serializePostComments } from "@/lib/dto";
import { addStoryView } from "@/lib/chats";

export const dynamic = "force-dynamic";

type Body = {
  action: "like" | "comment" | "follow" | "unfollow" | "share" | "story_view" | "post_view" | "delete_post" | "delete_comment" | "react_post";
  targetId?: string;
  targetType?: "post" | "comment";
  body?: string;
};

/**
 * TASK 9 (perf): to'liq izohlar — FAQAT izoh oynasi ochilganda so'raladi
 * (feed/shorts ro'yxatlarida faqat 2 ta preview bor).
 * GET /api/interactions?commentsOf=<postId>
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const postId = url.searchParams.get("commentsOf") ?? "";
    if (!postId) return Response.json({ comments: [] });
    const list = await serializePostComments(postId, user.id);
    return Response.json({ comments: list });
  } catch (e) {
    return Response.json({ comments: [], error: String((e as Error)?.message ?? e).slice(0, 120) }, { status: 200 });
  }
}

export async function POST(req: Request) {
  try {
    return await handle(req);
  } catch (e) {
    const err = e as Error & { cause?: { sqlMessage?: string; message?: string } };
    const detail = [err?.message ?? String(e), err?.cause ? String(err.cause.sqlMessage ?? err.cause.message ?? err.cause) : ""].filter(Boolean).join(" | ");
    console.error("[50gram][interactions]", detail);
    return Response.json({ error: "Amal bajarilmadi", detail: detail.slice(0, 300) }, { status: 500 });
  }
}

async function handle(req: Request) {
  const user = await requireUser();
  const data = (await req.json().catch(() => ({}))) as Body;
  const targetId = data.targetId ?? "";
  if (!targetId) return Response.json({ error: "targetId kerak" }, { status: 400 });

  if (data.action === "react_post") {
    const emoji = String((data as { emoji?: string }).emoji ?? "❤").slice(0, 8);
    const existing = await db
      .select()
      .from(postReactions)
      .where(and(eq(postReactions.postId, targetId), eq(postReactions.userId, user.id), eq(postReactions.emoji, emoji)))
      .limit(1);
    if (existing.length) {
      await db.delete(postReactions).where(eq(postReactions.id, existing[0]!.id));
      return Response.json({ ok: true, removed: emoji });
    }
    const { newId } = await import("@/lib/crypto");
    await db.insert(postReactions).values({ id: newId(), postId: targetId, userId: user.id, emoji });
    return Response.json({ ok: true, added: emoji });
  }

  if (data.action === "delete_post") {
    const rows = await db.select().from(posts).where(eq(posts.id, targetId)).limit(1);
    const post = rows[0];
    if (!post) return Response.json({ error: "Post topilmadi" }, { status: 404 });
    if (post.authorId !== user.id && !user.owner) return Response.json({ error: "Faqat muallif o'chira oladi" }, { status: 403 });
    await db.delete(comments).where(eq(comments.postId, targetId));
    await db.delete(likes).where(eq(likes.targetId, targetId));
    await db.delete(posts).where(eq(posts.id, targetId));
    return Response.json({ ok: true, deleted: true });
  }

  if (data.action === "delete_comment") {
    const rows = await db.select().from(comments).where(eq(comments.id, targetId)).limit(1);
    const c = rows[0];
    if (!c) return Response.json({ error: "Izoh topilmadi" }, { status: 404 });
    if (c.userId !== user.id && !user.owner) return Response.json({ error: "Faqat muallif o'chira oladi" }, { status: 403 });
    await db.delete(comments).where(eq(comments.id, targetId));
    await db.update(posts).set({ commentsCount: sql`GREATEST(${posts.commentsCount} - 1, 0)` }).where(eq(posts.id, c.postId));
    return Response.json({ ok: true, deleted: true });
  }

  if (data.action === "like") {
    const type = data.targetType ?? "post";
    const existing = await db
      .select()
      .from(likes)
      .where(and(eq(likes.userId, user.id), eq(likes.targetId, targetId), eq(likes.targetType, type)))
      .limit(1);

    if (existing.length) {
      await db.delete(likes).where(eq(likes.id, existing[0]!.id));
      if (type === "post") await db.update(posts).set({ likesCount: sql`greatest(${posts.likesCount} - 1, 0)` }).where(eq(posts.id, targetId));
      invalidate("posts:");
    return Response.json({ ok: true, liked: false });
    }

    await insertReturning(likes, { userId: user.id, targetId, targetType: type });
    if (type === "post") {
      await db.update(posts).set({ likesCount: sql`${posts.likesCount} + 1` }).where(eq(posts.id, targetId));
      const [author] = await db.select({ authorId: posts.authorId }).from(posts).where(eq(posts.id, targetId)).limit(1);
      if (author && author.authorId !== user.id) {
        await db.insert(notifications).values({
          userId: author.authorId,
          type: "like",
          title: `${user.name} postingizni yoqtirdi`,
          body: "❤",
          refId: targetId,
        });
      }
    }
    return Response.json({ ok: true, liked: true });
  }

  if (data.action === "comment") {
    const text = (data.body ?? "").trim();
    if (!text) return Response.json({ error: "Izoh bo'sh" }, { status: 400 });
    const [row] = await insertReturning(comments, { postId: targetId, userId: user.id, body: text });
    await db.update(posts).set({ commentsCount: sql`${posts.commentsCount} + 1` }).where(eq(posts.id, targetId));
    // TASK 1 (Spider Mesh): izoh — ledger yozuvi YO'Q
    console.info(JSON.stringify({ level: "info", domain: "social", event: "comment.created", commentId: row!.id, postId: targetId }));
    invalidate("posts:");
    return Response.json({
      ok: true,
      comment: {
        id: row!.id,
        postId: targetId,
        body: text,
        likesCount: 0,
        liked: false,
        createdAt: (row!.createdAt ? new Date(row!.createdAt).toISOString() : new Date().toISOString()),
        user: { id: user.id, username: user.username, name: user.name, avatarUrl: user.avatarUrl, verified: user.verified, premium: user.premium, status: user.status },
      },
    });
  }

  if (data.action === "follow" || data.action === "unfollow") {
    if (await isBlockedBetween(user.id, targetId)) return Response.json({ error: "Bu foydalanuvchi bilan aloqa bloklangan" }, { status: 403 });
    const target = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (!target.length) return Response.json({ error: "Foydalanuvchi topilmadi" }, { status: 404 });
    if (targetId === user.id) return Response.json({ error: "O'zingizni kuzata olmaysiz" }, { status: 400 });

    if (data.action === "follow") {
      await db.insert(follows).values({ followerId: user.id, followingId: targetId }).onDuplicateKeyUpdate({ set: { id: sql`id` } });
      await db.insert(notifications).values({
        userId: targetId,
        type: "follow",
        title: `${user.name} sizni kuzatmoqda`,
        body: user.bio ?? "",
        refId: user.id,
      });
      console.info(JSON.stringify({ level: "info", domain: "social", event: "follow.created", followerId: user.id, targetId }));
      return Response.json({ ok: true, following: true });
    }
    await db.delete(follows).where(and(eq(follows.followerId, user.id), eq(follows.followingId, targetId)));
    return Response.json({ ok: true, following: false });
  }

  if (data.action === "share") {
    await db.update(posts).set({ sharesCount: sql`${posts.sharesCount} + 1` }).where(eq(posts.id, targetId));
    return Response.json({ ok: true });
  }

  if (data.action === "story_view") {
    await addStoryView(targetId, user.id);
    return Response.json({ ok: true });
  }

  if (data.action === "post_view") {
    await db.update(posts).set({ views: sql`${posts.views} + 1` }).where(eq(posts.id, targetId));
    return Response.json({ ok: true });
  }

  return Response.json({ error: "noma'lum action" }, { status: 400 });
}

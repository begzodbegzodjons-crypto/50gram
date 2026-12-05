import { eq } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { posts, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { fetchPosts, invalidate, memo } from "@/lib/dto";
import { appendBlock } from "@/lib/ledger";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await requireUser();
  const url = new URL(req.url);
  const kind = (url.searchParams.get("kind") ?? "feed") as "feed" | "short" | "story";
  const authorId = url.searchParams.get("authorId") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? 24);
  const offset = Number(url.searchParams.get("offset") ?? 0);

  if (kind === "story") {
    const all = await fetchPosts(user.id, "story", { limit: 40 });
    const byAuthor = new Map<string, (typeof all)[number]>();
    for (const p of all) if (!byAuthor.has(p.author.id)) byAuthor.set(p.author.id, p);
    const stories = Array.from(byAuthor.values());
    const counts = new Map<string, number>();
    for (const p of all) counts.set(p.author.id, (counts.get(p.author.id) ?? 0) + 1);
    return Response.json({ stories: stories.map((s) => ({ ...s, storyCount: counts.get(s.author.id) ?? 1 })), all });
  }

  const list = await memo(`${kind}:${user.id}:${offset}:${authorId ?? ""}`, 15_000, () => fetchPosts(user.id, kind, { limit, offset, authorId }));
  return Response.json({ posts: list, kind });
}

export async function POST(req: Request) {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as {
    kind?: "feed" | "short" | "story";
    caption?: string;
    mediaUrl?: string;
    mediaType?: "image" | "video";
    location?: string;
    music?: string;
    thumbUrl?: string;
    durationSec?: number;
  };

  const kind = body.kind ?? "feed";
  const mediaUrl = body.mediaUrl?.trim();
  if (kind !== "story" && !mediaUrl && !(body.caption ?? "").trim()) {
    return Response.json({ error: "Media yoki matn kiriting" }, { status: 400 });
  }

  const hashtags = Array.from(new Set(((body.caption ?? "").match(/#[\p{L}\d_]+/gu) ?? []).map((h) => h.slice(1).toLowerCase())));

  const [row] = await insertReturning(posts, {
      authorId: user.id,
      kind,
      caption: body.caption?.trim() || null,
      mediaUrl: mediaUrl || "https://images.pexels.com/photos/39662656/pexels-photo-39662656.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
      thumbUrl: body.thumbUrl ?? null,
      mediaType: mediaUrl?.match(/\.(mp4|webm|mov)/i) ? "video" : (body.mediaType ?? "image"),
      location: body.location ?? null,
      music: body.music ?? null,
      hashtags,
      durationSec: body.durationSec ?? null,
      expiresAt: kind === "story" ? new Date(Date.now() + 24 * 3600_000) : null,
    });

  const block = await appendBlock({
    kind: "post",
    refId: row!.id,
    payload: { authorId: user.id, kind, hashtags },
  }).catch(() => null);

  if (block) await db.update(posts).set({ blockHash: block.hash }).where(eq(posts.id, row!.id));
  invalidate("feed:");
  invalidate("stories:");

  await db
    .update(users)
    .set({ bio: user.bio })
    .where(eq(users.id, user.id));

  return Response.json({ post: row, block });
}

import { eq } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { posts, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { fetchPosts, fetchPostsCursor, invalidate, memo } from "@/lib/dto";
import { buildLenta } from "@/lib/lenta";
import { applyPerfDebugHeaders, createPerf, logRequestDone, timed } from "@/lib/observability";

function perfRes(perf: ReturnType<typeof createPerf>, req: Request, res: Response): Response {
  logRequestDone(perf, res.status);
  const h = new Headers(res.headers);
  h.set("x-request-id", perf.requestId);
  const res2 = new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  // TASK 11: PERF_DEBUG=1 + owner kaliti — x-perf-* sarlavhalari
  return applyPerfDebugHeaders(res2, perf, req);
}

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const perf = createPerf(req);
  try {
  const user = await timed(perf, "auth", () => requireUser());
  const url = new URL(req.url);
  const kindParam = url.searchParams.get("kind") ?? "feed";

  // LENTA: butun ilova bo'ylab yagona taymlayn (e'lon, maqola, rasm + story + yangi avatar)
  if (kindParam === "lenta") {
    const items = await timed(perf, "db.lenta", () => buildLenta(user.id, Number(url.searchParams.get("limit") ?? 30)));
    return perfRes(perf, req, Response.json({ kind: "lenta", items }));
  }

  const kind = kindParam as "feed" | "short" | "story";
  const authorId = url.searchParams.get("authorId") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? 20);

  if (kind === "story") {
    const all = await fetchPosts(user.id, "story", { limit: 40 });
    const byAuthor = new Map<string, (typeof all)[number]>();
    for (const p of all) if (!byAuthor.has(p.author.id)) byAuthor.set(p.author.id, p);
    const stories = Array.from(byAuthor.values());
    const counts = new Map<string, number>();
    for (const p of all) counts.set(p.author.id, (counts.get(p.author.id) ?? 0) + 1);
    return Response.json({ stories: stories.map((s) => ({ ...s, storyCount: counts.get(s.author.id) ?? 1 })), all });
  }

  // TASK 5: cursor paginatsiya (before=) — offset param qo'llab-quvvatlanadi (moslik)
  const before = url.searchParams.get("before") ?? undefined;
  const list = await timed(perf, "db.feed", () => fetchPostsCursor(user.id, kind, { before, limit, authorId }));
  return perfRes(perf, req, Response.json({ posts: list.posts, kind, nextCursor: list.nextCursor }));
  } catch (e) { logRequestDone(perf, 500); throw e; }
}

export async function POST(req: Request) {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as {
    kind?: "feed" | "short" | "story" | "announcement" | "article";
    title?: string;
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
  const allowed = ["feed", "short", "story", "announcement", "article"];
  if (!allowed.includes(kind)) return Response.json({ error: "Noto'g'ri tur" }, { status: 400 });
  if ((kind === "announcement" || kind === "article") && !(body.title ?? "").trim()) {
    return Response.json({ error: kind === "article" ? "Maqola sarlavhasi kerak" : "E'lon sarlavhasi kerak" }, { status: 400 });
  }
  if (kind !== "story" && !mediaUrl && !(body.caption ?? "").trim()) {
    return Response.json({ error: "Media yoki matn kiriting" }, { status: 400 });
  }

  const hashtags = Array.from(new Set(((body.caption ?? "").match(/#[\p{L}\d_]+/gu) ?? []).map((h) => h.slice(1).toLowerCase())));

  const [row] = await insertReturning(posts, {
      authorId: user.id,
      kind,
      title: (body.title ?? "").trim() ? (body.title ?? "").trim().slice(0, 200) : null,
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

  // TASK 1 (Spider Mesh): post yaratish — ledger navbati YO'Q (DB yozuvi manba)
  console.info(JSON.stringify({ level: "info", domain: "feed", event: "post.created", postId: row!.id, authorId: user.id, kind }));
  invalidate("feed:");
  invalidate("stories:");
  invalidate("lenta:");

  await db
    .update(users)
    .set({ bio: user.bio })
    .where(eq(users.id, user.id));

  return Response.json({ post: row, sealed: "queued" });
}

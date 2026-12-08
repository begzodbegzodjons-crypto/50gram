import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, chats, messages, posts, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { serializeMessages, userLite } from "@/lib/dto";
import { applyPerfDebugHeaders, createPerf, logRequestDone, timed } from "@/lib/observability";
import { rateLimit, rateLimitedResponse } from "@/lib/ratelimit";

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
  const rl = await rateLimit(`search:${user.id}`, { limit: 120, windowSec: 60 });
  if (!rl.ok) return rateLimitedResponse(rl);
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (q.length < 1) return Response.json({ users: [], chats: [], messages: [], posts: [], tags: [] });

  const like = `%${q}%`;

  const [userRows, chatRows, msgRows, postRows] = await timed(perf, "db.search", () => Promise.all([
    db
      .select()
      .from(users)
      .where(sql`${users.username} like ${like} or ${users.name} like ${like} or ${users.city} like ${like} or ${users.phone} like ${like}`)
      .limit(8),
    db
      .select()
      .from(chats)
      .innerJoin(chatMembers, eq(chatMembers.chatId, chats.id))
      .where(sql`${chatMembers.userId} = ${user.id} and (${chats.title} like ${like} or ${chats.about} like ${like})`)
      .limit(6),
    db
      .select({ row: messages })
      .from(messages)
      .innerJoin(chatMembers, eq(chatMembers.chatId, messages.chatId))
      .where(sql`${chatMembers.userId} = ${user.id} and ${messages.body} like ${like}`)
      .orderBy(desc(messages.createdAt))
      .limit(10),
    db
      .select()
      .from(posts)
      .where(sql`${posts.caption} like ${like} or ${posts.location} like ${like}`)
      .orderBy(desc(posts.createdAt))
      .limit(8),
  ]));

  const authorIds = Array.from(new Set(postRows.map((p) => p.authorId)));
  const postAuthors = authorIds.length ? await db.select().from(users).where(inArray(users.id, authorIds)) : [];

  return perfRes(perf, req, Response.json({
    users: userRows.map((u) => userLite(u)),
    chats: chatRows.map((c) => ({ id: c.ng_chats.id, title: c.ng_chats.title, avatarUrl: c.ng_chats.avatarUrl, type: c.ng_chats.type })),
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
    tags: Array.from(new Set(postRows.flatMap((p) => p.hashtags ?? []).filter((t) => t.includes(q.toLowerCase())))),
    phoneQuery: q.replace(/\D/g, "").length >= 6,
  }));
  } catch (e) { logRequestDone(perf, 500); throw e; }
}

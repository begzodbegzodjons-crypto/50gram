import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { follows, notifications, posts, users } from "@/db/schema";
import { getCurrentUser, publicUser, requireUser } from "@/lib/auth";
import { fetchPosts, userLite } from "@/lib/dto";
import { mergeSettings } from "@/lib/types";
import { normalizePhone, prettyPhone } from "@/lib/authflow";

export const dynamic = "force-dynamic";

async function statsFor(id: string) {
  const [row] = await db
    .select({
      followers: sql<number>`(select count(*) from follows where following_id = ${id})`,
      following: sql<number>`(select count(*) from follows where follower_id = ${id})`,
      postsCount: sql<number>`(select count(*) from ng_posts where author_id = ${id} and kind <> 'story')`,
    })
    .from(users)
    .where(eq(users.id, id));
  return row ?? { followers: 0, following: 0, postsCount: 0 };
}

export async function POST(req: Request) {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action === "clear_notifications") {
    await db.delete(notifications).where(eq(notifications.userId, user.id));
    return Response.json({ ok: true, cleared: true });
  }

  if ((body.action ?? "read_all") === "read_all") {
    await db.update(notifications).set({ read: true }).where(sql`${notifications.userId} = ${user.id} and ${notifications.read} = false`);
    return Response.json({ ok: true });
  }
  return Response.json({ error: "noma'lum action" }, { status: 400 });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope");
  const me = await getCurrentUser();

  if (scope === "notifications") {
    const user = await requireUser();
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, user.id))
      .orderBy(desc(notifications.createdAt))
      .limit(30);
    return Response.json({
      notifications: rows.map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        body: r.body,
        refId: r.refId,
        read: r.read,
        createdAt: (r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()),
      })),
      unread: rows.filter((r) => !r.read).length,
    });
  }

  const phoneParam = url.searchParams.get("phone");
  if (phoneParam) {
    const normalized = normalizePhone(phoneParam);
    if (!normalized) return Response.json({ error: "Telefon raqam formati noto'g'ri" }, { status: 400 });
    const rows = await db.select().from(users).where(eq(users.phone, normalized)).limit(1);
    const u = rows[0];
    if (!u) return Response.json({ error: "Bu raqam 50gram'da ro'yxatdan o'tmagan", found: false, phone: prettyPhone(normalized) }, { status: 404 });
    const stats = await statsFor(u.id);
    const isFollowing = me
      ? (await db.select().from(follows).where(sql`${follows.followerId} = ${me.id} and ${follows.followingId} = ${u.id}`)).length > 0
      : false;
    const feed = me ? await fetchPosts(me.id, "feed", { authorId: u.id, limit: 12 }) : [];
    return Response.json({ found: true, phone: prettyPhone(u.phone ?? normalized), user: { ...publicUser(u), ...stats, isFollowing }, posts: feed, shorts: [] });
  }

  const username = url.searchParams.get("username");
  if (username) {
    const rows = await db.select().from(users).where(eq(users.username, username.replace(/^@/, "").toLowerCase())).limit(1);
    const u = rows[0];
    if (!u) return Response.json({ error: "Foydalanuvchi topilmadi" }, { status: 404 });
    const stats = await statsFor(u.id);
    const isFollowing = me
      ? (await db.select().from(follows).where(sql`${follows.followerId} = ${me.id} and ${follows.followingId} = ${u.id}`)).length > 0
      : false;
    const feed = me ? await fetchPosts(me.id, "feed", { authorId: u.id, limit: 12 }) : [];
    const shorts = me ? await fetchPosts(me.id, "short", { authorId: u.id, limit: 6 }) : [];
    return Response.json({ user: { ...publicUser(u), ...stats, isFollowing }, posts: feed, shorts });
  }

  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const rows = await db
    .select()
    .from(users)
    .where(
      q
        ? sql`${users.username} like ${`%${q}%`} or ${users.name} like ${`%${q}%`} or ${users.city} like ${`%${q}%`} or ${users.phone} like ${`%${q.replace(/\s/g, "")}%`}`
        : sql`1=1`,
    )
    .limit(40);

  const followingSet = me ? new Set((await db.select().from(follows).where(eq(follows.followerId, me.id))).map((f) => f.followingId)) : new Set<string>();

  const enriched = await Promise.all(
    rows.map(async (u) => {
      const s = await statsFor(u.id);
      return { ...userLite(u, { ...s, isFollowing: followingSet.has(u.id) }), isMe: me?.id === u.id };
    }),
  );

  const trending = await db
    .select({ username: users.username, count: sql<number>`count(*)` })
    .from(posts)
    .innerJoin(users, eq(users.id, posts.authorId))
    .groupBy(users.username)
    .orderBy(sql`count(*) desc`)
    .limit(6);

  return Response.json({ users: enriched, trending, me: me ? { ...publicUser(me), settings: mergeSettings(me.settings) } : null });
}

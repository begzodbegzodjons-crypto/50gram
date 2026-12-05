import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { follows, posts, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { userLite } from "@/lib/dto";
import { PeopleClient } from "@/components/PeopleClient";
import { isolate } from "@/modules/registry";

export const dynamic = "force-dynamic";

export default async function PeoplePage() {
  const me = await getCurrentUser();
  if (!me) return null;

  const [rows, followRows, trending] = await Promise.all([
    db.select().from(users).limit(60),
    db.select().from(follows).where(eq(follows.followerId, me.id)),
    db
      .select({ username: users.username, count: sql<number>`count(*)` })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.authorId))
      .groupBy(users.username)
      .orderBy(sql`count(*) desc`)
      .limit(8),
  ]);

  const followingSet = new Set(followRows.map((f) => f.followingId));

  // Bitta so'rovda barcha statistika (Workers subrequest limiti 50 — ko'p so'rov xato beradi)
  const rowsWithStats = await db
    .select({
      u: users,
      followers: sql<number>`(select count(*) from ng_follows where following_id = ${users.id})`,
      following: sql<number>`(select count(*) from ng_follows where follower_id = ${users.id})`,
      postsCount: sql<number>`(select count(*) from ng_posts where author_id = ${users.id} and kind <> 'story')`,
    })
    .from(users)
    .limit(60);

  const enriched = rowsWithStats.map((r) => ({
    ...userLite(r.u, {
      followers: Number(r.followers ?? 0),
      following: Number(r.following ?? 0),
      postsCount: Number(r.postsCount ?? 0),
      isFollowing: followingSet.has(r.u.id),
    }),
    isMe: r.u.id === me.id,
  }));

  return <PeopleClient initial={enriched} trending={trending} />;
}

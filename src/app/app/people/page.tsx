import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { follows, posts, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { userLite } from "@/lib/dto";
import { PeopleClient } from "@/components/PeopleClient";

export const dynamic = "force-dynamic";

export default async function PeoplePage() {
  const me = await getCurrentUser();
  if (!me) return null;

  const [rows, followRows, trending] = await Promise.all([
    db.select().from(users).limit(60),
    db.select().from(follows).where(eq(follows.followerId, me.id)),
    db
      .select({ username: users.username, count: sql<number>`count(*)::int` })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.authorId))
      .groupBy(users.username)
      .orderBy(sql`count(*) desc`)
      .limit(8),
  ]);

  const followingSet = new Set(followRows.map((f) => f.followingId));

  const enriched = await Promise.all(
    rows.map(async (u) => {
      const [s] = await db
        .select({
          followers: sql<number>`(select count(*)::int from follows where following_id = ${u.id})`,
          following: sql<number>`(select count(*)::int from follows where follower_id = ${u.id})`,
          postsCount: sql<number>`(select count(*)::int from posts where author_id = ${u.id} and kind <> 'story')`,
        })
        .from(users)
        .where(eq(users.id, u.id));
      return { ...userLite(u, { ...(s ?? {}), isFollowing: followingSet.has(u.id) }), isMe: u.id === me.id };
    }),
  );

  return <PeopleClient initial={enriched} trending={trending} />;
}

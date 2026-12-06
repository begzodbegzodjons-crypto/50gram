import { eq } from "drizzle-orm";
import { db } from "@/db";
import { follows, users } from "@/db/schema";
import { getCurrentUser, publicUser } from "@/lib/auth";
import { fetchPosts } from "@/lib/dto";
import { ProfileClient } from "@/components/ProfileClient";

export const dynamic = "force-dynamic";

/* TASK 3 — Profil tab: o'z profilingiz */
export default async function MyProfilePage() {
  const me = await getCurrentUser();
  if (!me) return null;

  const [posts, shorts] = await Promise.all([
    fetchPosts(me.id, "feed", { authorId: me.id, limit: 24 }),
    fetchPosts(me.id, "short", { authorId: me.id, limit: 12 }),
  ]);

  const stats = {
    followers: (await db.select().from(follows).where(eq(follows.followingId, me.id))).length,
    following: (await db.select().from(follows).where(eq(follows.followerId, me.id))).length,
    postsCount: posts.length + shorts.length,
  };

  return (
    <ProfileClient
      profile={{ ...publicUser(me), ...stats, isFollowing: false }}
      posts={posts}
      shorts={shorts}
    />
  );
}

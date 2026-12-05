import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { follows, users } from "@/db/schema";
import { getCurrentUser, publicUser } from "@/lib/auth";
import { fetchPosts } from "@/lib/dto";
import { ProfileClient } from "@/components/ProfileClient";

export const dynamic = "force-dynamic";

export default async function ProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const me = await getCurrentUser();
  if (!me) return null;

  const rows = await db.select().from(users).where(eq(users.username, username.replace(/^@/, "").toLowerCase())).limit(1);
  const profile = rows[0];
  if (!profile) notFound();

  const [posts, shorts, isFollowing] = await Promise.all([
    fetchPosts(me.id, "feed", { authorId: profile.id, limit: 24 }),
    fetchPosts(me.id, "short", { authorId: profile.id, limit: 12 }),
    db.select().from(follows).where(eq(follows.followerId, me.id)).then((r) => r.some((f) => f.followingId === profile.id)),
  ]);

  const stats = {
    followers: (await db.select().from(follows).where(eq(follows.followingId, profile.id))).length,
    following: (await db.select().from(follows).where(eq(follows.followerId, profile.id))).length,
    postsCount: posts.length + shorts.length,
  };

  return (
    <ProfileClient
      profile={{ ...publicUser(profile), ...stats, isFollowing, createdAt: profile.createdAt.toISOString() }}
      posts={posts}
      shorts={shorts}
    />
  );
}

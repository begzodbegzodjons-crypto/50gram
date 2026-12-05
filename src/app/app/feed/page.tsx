import { getCurrentUser } from "@/lib/auth";
import { fetchPosts } from "@/lib/dto";
import { FeedClient } from "@/components/FeedClient";
import { isolate } from "@/modules/registry";

export const dynamic = "force-dynamic";

export default async function FeedPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  const [posts, storyRes] = await Promise.all([
    isolate("feed", () => fetchPosts(user.id, "feed", { limit: 30 }), []),
    isolate("stories", () => fetchPosts(user.id, "story", { limit: 40 }), []),
  ]);

  const seen = new Set<string>();
  const stories = storyRes.filter((s) => (seen.has(s.author.id) ? false : (seen.add(s.author.id), true)));

  return <FeedClient initialPosts={posts} stories={stories} />;
}

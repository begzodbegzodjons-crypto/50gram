import { getCurrentUser } from "@/lib/auth";
import { fetchPosts } from "@/lib/dto";
import { ShortsClient } from "@/components/ShortsClient";

export const dynamic = "force-dynamic";

export default async function ShortsPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  const posts = await fetchPosts(user.id, "short", { limit: 30 });
  return <ShortsClient initial={posts} />;
}

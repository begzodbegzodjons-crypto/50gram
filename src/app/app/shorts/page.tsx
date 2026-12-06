import { getCurrentUser } from "@/lib/auth";
import { fetchPosts, memo } from "@/lib/dto";
import { isolate } from "@/modules/registry";
import dynamicImports from "next/dynamic";

/* TASK 14 — Shorts birinchi paint'dan tashqarida */
const ShortsClient = dynamicImports(() => import("@/components/ShortsClient").then((m) => m.ShortsClient));

export const dynamic = "force-dynamic";

export default async function ShortsPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  const posts = await isolate("shorts", () => memo(`posts:short:${user.id}`, 15_000, () => fetchPosts(user.id, "short", { limit: 30 })), [], 1200);
  return <ShortsClient initial={posts} />;
}

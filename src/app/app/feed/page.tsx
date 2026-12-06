import { getCurrentUser } from "@/lib/auth";
import { buildLenta } from "@/lib/lenta";
import { isolate } from "@/modules/registry";
import { LentaClient } from "@/components/LentaClient";

export const dynamic = "force-dynamic";

/* TASK 3 — Lenta tab: /app/feed */
export default async function FeedPage() {
  const me = await getCurrentUser();
  if (!me) return null;
  const items = await isolate("feed", () => buildLenta(me.id, 30), [], 1500);
  return <LentaClient initial={items} />;
}

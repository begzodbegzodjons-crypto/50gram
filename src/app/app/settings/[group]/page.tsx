import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { SettingsGroupClient } from "@/components/settings/SettingsGroupClient";
import { isolate } from "@/modules/registry";

export const dynamic = "force-dynamic";

const VALID = new Set(["hisob", "maxfiylik", "bildirishnomalar", "chatlar", "xotira", "yordam"]);

export default async function SettingsGroupPage({ params }: { params: Promise<{ group: string }> }) {
  const { group } = await params;
  if (!VALID.has(group)) return null;
  const me = await getCurrentUser();
  if (!me) return null;

  const rows =
    group === "hisob"
      ? await isolate(
          "settings",
          () => db.select().from(sessions).where(eq(sessions.userId, me.id)).orderBy(sessions.createdAt).limit(8),
          [],
          1200,
        )
      : [];

  return (
    <SettingsGroupClient
      group={group}
      sessions={rows.reverse().map((s) => ({
        id: s.id,
        device: s.device,
        region: s.region,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      }))}
    />
  );
}

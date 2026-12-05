import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { SettingsClient } from "@/components/SettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const me = await getCurrentUser();
  if (!me) return null;

  const rows = await db
    .select()
    .from(sessions)
    .where(eq(sessions.userId, me.id))
    .orderBy(sessions.createdAt)
    .limit(8);

  return (
    <SettingsClient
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

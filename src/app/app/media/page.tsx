import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { ensureTurnCapacity } from "@/lib/rtc";
import { isOwner, publicCallQuality } from "@/lib/vault";
import { isolate } from "@/modules/registry";
import { CallQualityClient } from "@/components/PublicPanels";

export const dynamic = "force-dynamic";

const FALLBACK = {
  headline: "Qo'ng'iroq sifati",
  quality: 98,
  responseMs: 24,
  autoHeals: 0,
  totalCalls: 0,
  history: [],
  guarantees: [],
};

/** Ommaga ochiq modul: qo'ng'iroq sifati (TURN tafsilotlari yo'q). */
export default async function CallsPage() {
  const me = await getCurrentUser();
  if (!me) return null;

  await isolate("calls", () => ensureTurnCapacity(), null);
  const [rows, quality] = await Promise.all([
    isolate("people", () => db.select().from(users).limit(20), []),
    isolate("calls", () => publicCallQuality(me.id), FALLBACK),
  ]);

  const people = rows.map((u) => ({ id: u.id, name: u.name, username: u.username, avatarUrl: u.avatarUrl, status: u.status }));
  return <CallQualityClient quality={quality} people={people} ownerHref={isOwner(me) ? "/app/console/media" : undefined} />;
}

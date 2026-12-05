import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { ensureTurnCapacity, relaySnapshot, SESSIONS_PER_RELAY } from "@/lib/rtc";
import { isOwner } from "@/lib/vault";
import { isolate } from "@/modules/registry";
import { MediaGridClient } from "@/components/MediaGridClient";

export const dynamic = "force-dynamic";

/** MAXFIY QUTI: MediaGrid TURN/WebRTC konsoli — faqat loyiha egasi uchun. */
export default async function ConsoleMediaPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!isOwner(me)) redirect("/app/media");

  await isolate("calls", () => ensureTurnCapacity(), null);

  const [rows, snap] = await Promise.all([
    isolate("people", () => db.select().from(users).limit(20), []),
    isolate("media", () => relaySnapshot(), null),
  ]);

  if (!snap) redirect("/app/media");

  const people = rows.map((u) => ({ id: u.id, name: u.name, username: u.username, avatarUrl: u.avatarUrl, status: u.status }));

  return (
    <MediaGridClient
      initial={{
        ...snap,
        rule: `Har ${SESSIONS_PER_RELAY} parallel qo'ng'iroq → +1 TURN relay · limit yo'q`,
        config: {
          secretRef: "TURN_STATIC_AUTH_SECRET",
          credentialScheme: "HMAC-SHA1 · ephemeral (coturn use-auth-secret)",
          ttlSec: 43200,
          audioFirst: true,
          iceRestartOnFail: true,
          congestion: "GCC-adaptive",
          transport: ["udp:3478", "tcp:3478", "tls:5349"],
          unlimitedScale: true,
        } as Record<string, unknown>,
        live: snap.summary.active,
      }}
      people={people}
    />
  );
}

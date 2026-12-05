import { getCurrentUser } from "@/lib/auth";
import { ensureMeshCapacity } from "@/lib/mesh";
import { isOwner, publicHealth } from "@/lib/vault";
import { isolate } from "@/modules/registry";
import { StatusClient } from "@/components/PublicPanels";

export const dynamic = "force-dynamic";

const FALLBACK = {
  status: "degraded",
  headline: "Tizim tekshirilmoqda",
  responseMs: 0,
  callResponseMs: 0,
  uptimePct: 0,
  callQuality: 98,
  protection: "Shifrlangan",
  community: 0,
  activity: 0,
  services: [],
  assurance: [],
};

/** Ommaga ochiq modul: faqat agregat sog'liq ma'lumotlari. */
export default async function StatusPage() {
  const me = await getCurrentUser();
  if (!me) return null;

  await isolate("mesh", () => ensureMeshCapacity(), null);
  const health = await isolate("mesh", publicHealth, FALLBACK);

  // Ega to'g'ridan-to'g'ri ichki konsolga yo'naltiriladi
  if (isOwner(me)) {
    return <StatusClient health={health} ownerHref="/app/console/mesh" />;
  }
  return <StatusClient health={health} />;
}

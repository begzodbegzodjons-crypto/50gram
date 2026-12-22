import type { ReactNode } from "react";
import { SyncProvider } from "@/components/SyncProvider";

/**
 * QO'NG'IROQ XONASI LAYOUTI.
 *
 * MANTIQ (Telegram kabi): qo'ng'iroq sahifasi to'liq ekran bo'ladi (suhbat
 * ro'yxati/sidebarga ega (app) guruhiga kirmaydi), LEKIN WebRTC signalizatsiyasi
 * /api/sync uzun-poll oqimi orqali ishlaydi — SyncProvider shu yerda ham kerak.
 * Ushbu layout yo'q bo'lsa setRtc() no-op bo'lib qoladi: offer/answer/ICE
 * signallari hech qachon yetib bormaydi va ulanish umuman o'rnatilmaydi.
 */
export default function QongiroqLayout({ children }: { children: ReactNode }) {
  return <SyncProvider>{children}</SyncProvider>;
}

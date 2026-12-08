"use client";

/**
 * TASK 4: CallButtons — chat header qo'ng'iroq tugmalari.
 * DIQQAT (perf): useCall konteksti FAQAT shu fayl import qiladi — butun chat
 * daraxti CallEngine holatiga bog'lanmaydi, faqat header tugmalari qayta render
 * bo'lishi mumkin.
 */
import { Phone, Video } from "lucide-react";
import { useCall } from "@/components/CallEngine";
import type { UserLite } from "@/lib/types";

export function CallButtons({ peer, onError }: { peer: UserLite; onError: () => void }) {
  const call = useCall();
  return (
    <>
      <button aria-label="Audio qo'ng'iroq" onClick={() => void call.start({ id: peer.id, name: peer.name, avatarUrl: peer.avatarUrl, username: peer.username }, "audio").catch(onError)} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}>
        <Phone size={18} />
      </button>
      <button aria-label="Video qo'ng'iroq" onClick={() => void call.start({ id: peer.id, name: peer.name, avatarUrl: peer.avatarUrl, username: peer.username }, "video").catch(onError)} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}>
        <Video size={18} />
      </button>
    </>
  );
}

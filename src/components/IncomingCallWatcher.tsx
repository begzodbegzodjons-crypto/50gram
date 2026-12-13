"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Phone, PhoneOff, Video } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { kelmoqdaQabulAction, qongiroqniRadAction } from "@/lib/actions";
import { startRingtone } from "@/lib/ringtone";
import { g50On } from "@/lib/sync-events";

type IncomingCall = {
  callId: number;
  kind: string;
  chatId: number;
  chatTitle: string;
  chatEmoji: string;
  initiatorName: string;
  initiatorEmoji: string;
  initiatorColor: string;
};

/**
 * Kelayotgan qo'ng'iroq bildirishnomasi.
 * Yangilanishlar /api/sync uzun-poll oqimidan "g50:call" hodisasi orqali keladi —
 * interval polling o'rniga push-style tezlik (Cloudflare bepul reja: DO yo'q).
 * Sync ishlamasa (offline) — 5s orqali ehtiyot poll qilinadi.
 */
export function IncomingCallWatcher() {
  const pathname = usePathname();
  const [call, setCall] = useState<IncomingCall | null>(null);
  const [hidden, setHidden] = useState(false);
  const [syncOnline, setSyncOnline] = useState(true);
  const hiddenRef = useRef(false);

  useEffect(() => {
    hiddenRef.current = hidden;
  }, [hidden]);

  // Qo'ng'iroq sahifasida bo'lsa bildirishnomani ko'rsatmaslik
  const onCallPage = pathname.startsWith("/qongiroq/");

  useEffect(() => {
    const offCall = g50On<{ call: IncomingCall | null }>("g50:call", (detail) => {
      setCall(detail.call ?? null);
      setHidden(false);
    });
    const offStatus = g50On<{ online: boolean }>("g50:sync", (detail) => setSyncOnline(detail.online));
    return () => {
      offCall();
      offStatus();
    };
  }, []);

  // Ehtiyot fallback: sync uzilganida sekin poll
  useEffect(() => {
    if (syncOnline) return;
    let alive = true;
    const check = async () => {
      try {
        const response = await fetch("/api/kelayotgan-qongiroq", { cache: "no-store" });
        if (!response.ok) return;
        const json = (await response.json()) as { active: IncomingCall | null };
        if (!alive) return;
        setCall(json.active ?? null);
        setHidden(false);
      } catch {
        /* tarmoq */
      }
    };
    void check();
    const timer = setInterval(() => void check(), 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [syncOnline]);

  // Jiringlash (kelayotgan qo'ng'iroq ekranda ko'rinsa)
  useEffect(() => {
    if (call && !hidden && !onCallPage) {
      const stop = startRingtone("incoming");
      return () => stop();
    }
    return undefined;
  }, [call, hidden, onCallPage]);

  if (!call || hidden || onCallPage) return null;

  return (
    <div className="fixed inset-x-0 top-4 z-[80] mx-auto w-[min(420px,94vw)]" role="dialog" aria-label="Kelayotgan qo'ng'iroq">
      <div
        className="card overflow-hidden rounded-2xl p-3"
        style={{
          background: "var(--panel)",
          border: "1px solid color-mix(in srgb, var(--accent) 40%, transparent)",
          boxShadow: "0 18px 44px rgba(0,0,0,.45)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <span className="relative">
            <span className="absolute inset-0 animate-ping rounded-full" style={{ background: "color-mix(in srgb, var(--accent) 30%, transparent)" }} />
            <Avatar emoji={call.initiatorEmoji} color={call.initiatorColor} size={44} label={call.initiatorName} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold" style={{ fontSize: 13.5 }}>{call.initiatorName}</div>
            <div className="muted flex items-center gap-1 truncate" style={{ fontSize: 11.5 }}>
              {call.kind === "video" ? <Video size={12} /> : <Phone size={12} />}
              {call.kind === "video" ? "Video qo'ng'iroq" : "Ovozli qo'ng'iroq"} · {call.chatTitle}
            </div>
          </div>
        </div>
        <div className="mt-2.5 flex gap-2">
          <form action={kelmoqdaQabulAction} className="flex-1">
            <input type="hidden" name="callId" value={call.callId} />
            <button type="submit" className="btn btn-primary w-full" style={{ height: 38 }}>
              <Phone size={15} /> Qabul qilish
            </button>
          </form>
          <form action={qongiroqniRadAction}>
            <input type="hidden" name="callId" value={call.callId} />
            <button
              type="submit"
              onClick={() => setHidden(true)}
              className="btn"
              style={{ height: 38, padding: "0 14px", background: "linear-gradient(135deg, #ff5a66, #c81e34)", color: "#fff" }}
              aria-label="Rad etish"
            >
              <PhoneOff size={15} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

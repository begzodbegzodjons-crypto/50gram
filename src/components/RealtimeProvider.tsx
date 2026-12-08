"use client";

/**
 * TASK 3 (perf/system-wide-speed-fix) — app darajasidagi real-time WebSocket
 * provayderi. Har sessiya uchun BITTA ulanish (barcha tab'lar uchun yagona),
 * komponentlarga subscribe API va ulanish statusi beradi.
 *
 * WsRealtime uzilsa — eksponensial backoff bilan qayta ulanadi. Polling faqat
 * "disconnected" holatda fallback sifatida ishlaydi (komponentlar qaraydi).
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { WsRealtime, type RealtimeEvent, type RealtimeStatus } from "@/lib/realtime";

type RealtimeCtx = {
  status: RealtimeStatus;
  subscribe: (h: (ev: RealtimeEvent) => void) => () => void;
};

const Ctx = createContext<RealtimeCtx | null>(null);

export function useRealtime(): RealtimeCtx {
  const v = useContext(Ctx);
  if (!v) return { status: "disconnected", subscribe: () => () => undefined };
  return v;
}

export function RealtimeProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const clientRef = useRef<WsRealtime | null>(null);
  const [status, setStatus] = useState<RealtimeStatus>("disconnected");

  useEffect(() => {
    if (!userId) return;
    const client = new WsRealtime(userId);
    clientRef.current = client;
    const off = client.onStatus(setStatus);
    client.start();

    // Visibility regain: yashirin tab'da uzilgan bo'lsa darhol qayta ulanish.
    const onVis = () => {
      if (document.visibilityState === "visible" && client.status !== "connected") {
        client.stop();
        client.start();
      }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      document.removeEventListener("visibilitychange", onVis);
      off();
      client.stop();
      clientRef.current = null;
    };
  }, [userId]);

  const value = useMemo<RealtimeCtx>(
    () => ({
      status,
      subscribe: (h) => clientRef.current?.subscribe(h) ?? (() => undefined),
    }),
    [status],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

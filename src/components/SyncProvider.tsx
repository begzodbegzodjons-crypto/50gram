"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { g50Emit, type SyncChatsEvent, type SyncRoomEvent, type SyncSignalsEvent } from "@/lib/sync-events";

type SyncContextValue = {
  /** Qo'ng'iroq/efir rejimiga kirish — sync bu obyekt uchun signalarni ham kuzatadi */
  setRtc: (scope: "qongiroq" | "jonli" | null, id: number | null) => void;
  /** RTC signal kursorini sinxronlash (boshlang'ich catch-up GET dan keyin) */
  setSignalCursor: (cursor: number) => void;
  /** Sync ishonchliligi (true = uzun-poll ishlayapti) */
  online: boolean;
};

const SyncContext = createContext<SyncContextValue>({
  setRtc: () => undefined,
  setSignalCursor: () => undefined,
  online: true,
});

export function useSync(): SyncContextValue {
  return useContext(SyncContext);
}

const MAX_BACKOFF = 8_000;

/**
 * UZUN-POLL SYNC KLIENTI — Cloudflare bepul reja uchun "jonli" kanal.
 * Bir vaqtda BITTA /api/sync uzun-poll ulanishi: yangi xabar, suhbat ro'yxati,
 * kelayotgan qo'ng'iroq, WebRTC signalari — barchasi bitta oqimdan.
 * Javob kelganda darhol navbatdagi so'rov yuboriladi (push-like tezlik).
 * Xatolikda eksponensial kutish; tab yashirin bo'lsa to'xtatiladi (rtc faol bo'lsa
 * davom etadi — qo'ng'iroq fon rejimida ham ishlashi kerak).
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const rtcRef = useRef<{ scope: "qongiroq" | "jonli"; id: number } | null>(null);
  const cursorRef = useRef(0);
  const rsigRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const onlineRef = useRef(true);
  const [online, setOnline] = useState(true);

  const setOnlineSafe = (value: boolean) => {
    if (onlineRef.current !== value) {
      onlineRef.current = value;
      setOnline(value);
      g50Emit("g50:sync", { online: value });
    }
  };

  useEffect(() => {
    let alive = true;
    let failures = 0;

    const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

    const waitForVisible = async () => {
      if (document.visibilityState === "visible" || rtcRef.current) return;
      while (alive && document.visibilityState === "hidden" && !rtcRef.current) {
        await wait(900);
      }
    };

    const run = async () => {
      while (alive) {
        await waitForVisible();
        if (!alive) break;

        const controller = new AbortController();
        controllerRef.current = controller;
        const rtc = rtcRef.current;
        const params = new URLSearchParams({ since: String(cursorRef.current) });
        if (rtc) {
          params.set("rtc", `${rtc.scope}:${rtc.id}`);
          params.set("rsince", String(rsigRef.current));
        }

        try {
          const startedAt = Date.now();
          const response = await fetch(`/api/sync?${params.toString()}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          controllerRef.current = null;
          if (!alive) break;

          if (response.status === 401) {
            // Admin panel "sessiyalarni uzish" amali — foydalanuvchini chiqarib yuborish
            let revoked = false;
            try {
              const body = (await response.json()) as { revoked?: boolean };
              revoked = !!body.revoked;
            } catch {
              /* body yo'q */
            }
            if (revoked) {
              try {
                window.sessionStorage.removeItem("gram50_token");
              } catch {
                /* ignore */
              }
              window.location.href = `/kirish?xato=${encodeURIComponent("Sessiya administrator tomonidan uzilgan")}`;
              return;
            }
            setOnlineSafe(false);
            await wait(4_000);
            continue;
          }
          if (!response.ok) throw new Error(`sync ${response.status}`);

          const json = (await response.json()) as {
            ok?: boolean;
            cursor?: number;
            messages?: unknown[];
            chats?: SyncChatsEvent["chats"] | null;
            unread?: number | null;
            call?: Record<string, unknown> | null;
            signals?: SyncSignalsEvent["signals"];
            rsig?: number;
            room?: SyncRoomEvent | null;
            live?: { status: string } | null;
          };

          failures = 0;
          setOnlineSafe(true);

          if (typeof json.cursor === "number" && json.cursor > cursorRef.current) {
            cursorRef.current = json.cursor;
          }

          if (json.messages && json.messages.length > 0) {
            g50Emit("g50:messages", json.messages);
          }
          if (json.chats && json.chats.length >= 0 && json.unread !== null && json.unread !== undefined) {
            g50Emit("g50:chats", { chats: json.chats, unread: json.unread });
          }
          if (json.call !== undefined) {
            g50Emit("g50:call", { call: json.call });
          }
          if (json.signals && json.signals.length > 0 && rtc) {
            if (typeof json.rsig === "number" && json.rsig > rsigRef.current) rsigRef.current = json.rsig;
            const event: SyncSignalsEvent = {
              scope: rtc.scope,
              id: rtc.id,
              signals: json.signals,
              since: json.rsig ?? rsigRef.current,
            };
            g50Emit("g50:signals", event);
          }
          if (json.room) {
            g50Emit("g50:room", json.room);
          }
          if (json.live && rtc) {
            g50Emit("g50:livestatus", { streamId: rtc.id, status: json.live.status });
          }

          // BO'RONGA QARSHI DÄMPFER: juda tez kelgan BO'SH javobdan keyin darhol
          // qayta so'ramaymiz (server'da vaqtincha tez bo'sh javob qaytsa ham
          // klient kuniga ~7k so'rovda qoladi — bepul reja limitlari buzilmaydi).
          const hasPayload =
            (json.messages && json.messages.length > 0) ||
            !!json.chats ||
            !!json.call ||
            (json.signals && json.signals.length > 0) ||
            !!json.room ||
            !!json.live;
          if (!hasPayload && Date.now() - startedAt < 800) {
            await wait(1_500);
          }
        } catch {
          controllerRef.current = null;
          if (!alive) break;
          if (controller.signal.aborted) continue; // setRtc/visibility aborti — darhol davom
          failures += 1;
          setOnlineSafe(false);
          await wait(Math.min(MAX_BACKOFF, 900 * failures * failures));
        }
      }
    };

    void run();

    // Sahifa yashirin bo'lib chiqqanda faol ulanishni uzish (quota tejash)
    const onVisibility = () => {
      if (document.visibilityState === "hidden" && !rtcRef.current) {
        controllerRef.current?.abort();
        controllerRef.current = null;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisibility);
      controllerRef.current?.abort();
      controllerRef.current = null;
      g50Emit("g50:sync", { online: false });
    };
  }, []);

  const value: SyncContextValue = {
    setRtc: (scope, id) => {
      const next = scope && id ? { scope, id } : null;
      const prev = rtcRef.current;
      rtcRef.current = next;
      if (!next) rsigRef.current = 0;
      // Rejim almashsa — joriy uzun-pollni uzib, yangi parametr bilan darhol boshlash
      if ((prev?.scope !== next?.scope || prev?.id !== next?.id) && controllerRef.current) {
        controllerRef.current.abort();
        controllerRef.current = null;
      }
    },
    setSignalCursor: (cursor) => {
      if (cursor > rsigRef.current) rsigRef.current = cursor;
    },
    online,
  };

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

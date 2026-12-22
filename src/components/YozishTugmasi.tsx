"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * "Yozish" tugmasi — DM suhbatni API route orqali ochadi va o'tadi.
 * Server action EMAS: server action RSC render bilan kelib bepul reja
 * CPU limitiga tekkananda 503 berardi. Bu yo'l JSON-only — yengil.
 * Band holatda (503) eksponensial kutish bilan 4 marta qayta uriladi —
 * foydalanuvchi "yozish" bosilganidan keyin suhbat ochilishiga ishonadi.
 */
export function YozishTugmasi({
  peerId,
  className = "btn btn-soft shrink-0",
  style,
}: {
  peerId: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const ochish = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let chatId = 0;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        const response = await fetch("/api/suhbat-yaratish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ peerId }),
        });
        if (!response.ok) continue;
        const data = (await response.json()) as { chatId?: number };
        if (data.chatId) {
          chatId = data.chatId;
          break;
        }
      }
      if (chatId) router.push(`/suhbatlar/${chatId}`);
    } catch {
      /* tarmoq xatosi — tugma qayta bosiladi */
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className={className}
      style={style}
      onClick={() => void ochish()}
      disabled={busy}
      aria-label="Suhbat ochish"
    >
      {busy ? "…" : "Yozish"}
    </button>
  );
}

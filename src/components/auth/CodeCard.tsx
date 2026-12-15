"use client";

import { MessageSquareCheck } from "lucide-react";

/**
 * Tasdiqlash kodi — katta QIZIL raqamlar (SMS pullik, shuning uchun kod
 * SMS o'rnida ilova ichida ko'rsatiladi). Ro'yxatdan o'tish va kirish
 * (telefon + kod) oqimlarida umumiy ishlatiladi.
 */
export function CodeCard({ code, seconds, title = "TASDIQLASH KODI" }: { code: string; seconds: number; title?: string }) {
  return (
    <div
      className="rounded-2xl px-4 py-4 text-center"
      style={{
        background: "color-mix(in srgb, #ef4444 12%, var(--panel))",
        border: "1.5px solid color-mix(in srgb, #ef4444 45%, transparent)",
      }}
    >
      <div className="flex items-center justify-center gap-1.5" style={{ color: "#ff6b6b", fontSize: 11.5, fontWeight: 600 }}>
        <MessageSquareCheck size={13} /> {title}
      </div>
      <div
        className="mt-2 font-display"
        style={{
          fontSize: 40,
          fontWeight: 800,
          letterSpacing: "0.22em",
          color: "#ff2e2e",
          textShadow: "0 2px 14px rgba(239,68,68,.35)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {code.split("").join(" ")}
      </div>
      <div className="muted" style={{ fontSize: 10.5 }}>
        Bu kodni quyidagi maydoncha kiriting · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} qoldi
      </div>
    </div>
  );
}

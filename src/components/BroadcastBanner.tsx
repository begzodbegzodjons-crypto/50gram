"use client";

import { useEffect, useState } from "react";
import { Megaphone, X } from "lucide-react";

type Broadcast = { id: number; title: string; body: string };

/**
 * OMMVIY XABAR BANNERI — admin panel yuborgan rasmiy bildirishnoma.
 * Suhbat ro'yxati ustida ko'rinadi, foydalanuvchi yopishi mumkin.
 * Yetkazilganlik /api/bildirishnomalar orqali hisoblanadi.
 */
export function BroadcastBanner() {
  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/api/bildirishnomalar", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { broadcasts?: Broadcast[] };
        const first = data.broadcasts?.[0];
        if (alive && first) setBroadcast(first);
      } catch {
        /* banner muhim emas */
      }
    };
    void load();
    const timer = setInterval(load, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!broadcast || dismissed === broadcast.id) return null;

  return (
    <div
      className="flex items-start gap-2 px-3 py-2.5"
      style={{ background: "linear-gradient(120deg, color-mix(in srgb, var(--accent) 22%, transparent), transparent)", borderBottom: "1px solid var(--border)" }}
    >
      <Megaphone size={16} style={{ color: "var(--accent)", flexShrink: 0, marginTop: 2 }} />
      <div className="min-w-0 flex-1">
        {broadcast.title ? <p className="truncate font-semibold" style={{ fontSize: 12.5 }}>{broadcast.title}</p> : null}
        <p className="muted" style={{ fontSize: 11.5, whiteSpace: "pre-line" }}>{broadcast.body}</p>
      </div>
      <button onClick={() => setDismissed(broadcast.id)} aria-label="Yopish" className="muted" style={{ flexShrink: 0 }}>
        <X size={14} />
      </button>
    </div>
  );
}

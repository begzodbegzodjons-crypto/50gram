"use client";

import { useEffect, useState } from "react";

type AdData = { id: number; name: string; body: string; link: string; mediaUrl: string | null; mediaKind: string };

/**
 * REKLAMA KARTOCHKA — admin panel yaratgan reklama kanal/guruh postlari orasida
 * ko'rsatiladi (har 5/10 postdan keyin yoki vaqt rejimiga qarab — server hal qiladi).
 * Ko'rish va bosish hisoblanadi (ad_views / ad_clicks).
 */
export function AdCard({ chatId, postCount }: { chatId: number; postCount: number }) {
  const [ad, setAd] = useState<AdData | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch(`/api/reklama?chat_id=${chatId}&post_count=${postCount}`, { cache: "no-store" });
        const data = (await response.json()) as { ok?: boolean; ad?: AdData | null };
        if (alive && data.ok && data.ad) setAd(data.ad);
      } catch {
        /* reklama bo'lmasa hech narsa ko'rinmaydi */
      }
    })();
    return () => {
      alive = false;
    };
  }, [chatId, postCount]);

  if (!ad || hidden) return null;

  const onClick = async () => {
    if (!ad.link) return;
    try {
      await fetch("/api/reklama/klik", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adId: ad.id }),
        keepalive: true,
      });
    } catch {
      /* ignore */
    }
    window.open(ad.link, "_blank", "noopener");
  };

  return (
    <div className="mx-auto my-3 w-full max-w-md overflow-hidden rounded-2xl" style={{ border: "1px solid var(--border)", background: "var(--panel-2)" }}>
      <div className="flex items-center justify-between px-3 pt-2">
        <span className="muted" style={{ fontSize: 10, letterSpacing: 1 }}>
          REKLAMA
        </span>
        <button onClick={() => setHidden(true)} aria-label="Reklamani yopish" className="muted" style={{ fontSize: 12 }}>
          ✕
        </button>
      </div>
      <button onClick={() => void onClick()} className="block w-full text-left">
        {ad.mediaUrl ? (
          ad.mediaKind === "video" ? (
            <video src={ad.mediaUrl} controls playsInline className="mt-1 max-h-64 w-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ad.mediaUrl} alt={ad.name} className="mt-1 max-h-64 w-full object-cover" />
          )
        ) : null}
        <div className="px-3 py-2">
          <p className="font-semibold" style={{ fontSize: 13 }}>
            {ad.name}
          </p>
          {ad.body ? (
            <p className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              {ad.body}
            </p>
          ) : null}
          {ad.link ? (
            <span className="accent" style={{ fontSize: 12, fontWeight: 600, display: "inline-block", marginTop: 6 }}>
              Batafsil →
            </span>
          ) : null}
        </div>
      </button>
    </div>
  );
}

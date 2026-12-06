"use client";

import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { Button } from "@/components/ui/Button";
import { useDialog } from "@/components/ui/dialog";
import { makeT } from "@/i18n";
import { useApp } from "@/components/providers";

/*
 * TASK 12 — QR kod: to'liq ekran oq karta, QR + username + "Saqlash".
 * qrcode kutubxonasi lazy yuklanadi (bundle'ga kirmaydi).
 */
export function QrModal({ open, onClose, data, label }: { open: boolean; onClose: () => void; data: string; label?: string }) {
  const { settings } = useApp();
  const T = makeT(settings.language);
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useDialog(open, onClose, ref);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void (async () => {
      try {
        const QR = (await import("qrcode")).default;
        const url = await QR.toDataURL(data, {
          width: 640,
          margin: 2,
          color: { dark: "#111B21", light: "#FFFFFF" },
        });
        if (alive) setSrc(url);
      } catch {
        if (alive) setSrc(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, data]);

  if (!open) return null;

  function save() {
    if (!src) return;
    const a = document.createElement("a");
    a.href = src;
    a.download = `${data.replace(/^https?:\/\//, "").replace(/[^a-z0-9._-]/gi, "_")}.png`;
    a.click();
  }

  return (
    <div className="fixed inset-0 z-[86] grid place-items-center p-4" style={{ background: "rgba(11, 20, 26, 0.5)" }} onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className="pop w-full max-w-sm rounded-lg bg-white p-6 text-center shadow-[var(--shadow-md)] outline-none"
        onClick={(e) => e.stopPropagation()}
        style={{ color: "#111B21" }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="t-title" style={{ color: "#111B21" }}>{T("share.qr")}</h3>
          <IconButton icon="close" label="Yopish" onClick={onClose} className="!text-text-2" />
        </div>
        <div className="mx-auto w-full max-w-[280px]">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="QR kod" className="h-auto w-full" width={280} height={280} />
          ) : (
            <div className="grid h-[280px] w-full place-items-center rounded-md bg-[#F0F2F5] t-label" style={{ color: "#667781" }}>
              QR yuklanmoqda...
            </div>
          )}
        </div>
        <p className="mt-3 t-label" style={{ color: "#667781" }}>{label ?? data}</p>
        <Button variant="primary" className="mt-4 w-full" onClick={save} disabled={!src}>
          Saqlash
        </Button>
      </div>
    </div>
  );
}

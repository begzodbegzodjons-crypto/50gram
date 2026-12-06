"use client";
// TASK 12: MediaGrid faqat konsolda kerak — alohida chunk (lazy).
import dynamic from "next/dynamic";

const MediaGridClient = dynamic(() => import("@/components/MediaGridClient").then((m) => ({ default: m.MediaGridClient })), {
  loading: () => <div className="p-6 text-sm" style={{ color: "var(--text-dim)" }}>Yuklanmoqda…</div>,
});

export default MediaGridClient;

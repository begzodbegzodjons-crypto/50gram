"use client";
// TASK 12: VaultClient faqat ega sahifasida kerak — alohida chunk (lazy).
import dynamic from "next/dynamic";

const VaultClient = dynamic(() => import("@/components/VaultClient").then((m) => ({ default: m.VaultClient })), {
  loading: () => <div className="p-6 text-sm" style={{ color: "var(--text-dim)" }}>Yuklanmoqda…</div>,
});

export default VaultClient;

import { Suspense } from "react";
import { LiveClient } from "@/components/LiveClient";

export const dynamic = "force-dynamic";

/* YANGI DIZAYN — Jonli efir tab */
export default function LivePage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm" style={{ color: "var(--text-2)" }}>Jonli efirlar yuklanmoqda…</div>}>
      <LiveClient />
    </Suspense>
  );
}

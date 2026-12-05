import { Suspense } from "react";
import { ChatsClient } from "@/components/ChatsClient";

export const dynamic = "force-dynamic";

export default function ChatsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm" style={{ color: "var(--text-dim)" }}>Chatlar yuklanmoqda…</div>}>
      <ChatsClient />
    </Suspense>
  );
}

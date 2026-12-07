import { getCurrentUser } from "@/lib/auth";
import { ManageClient } from "@/components/ManageClient";

export const dynamic = "force-dynamic";

/* TASK 13 — Boshqaruv: guruh/kanal boshqaruvi bitta joyda */
export default async function ManagePage({ params }: { params: Promise<{ chatId: string }> }) {
  const { chatId } = await params;
  const me = await getCurrentUser();
  if (!me) return null;
  return <ManageClient chatId={chatId} />;
}

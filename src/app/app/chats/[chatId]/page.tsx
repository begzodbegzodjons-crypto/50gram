import { getCurrentUser } from "@/lib/auth";
import { ChatsClient } from "@/components/ChatsClient";

export const dynamic = "force-dynamic";

/* TASK 5 — /app/chats/[chatId] (spec route); ?c= parametri ham ishlaydi */
export default async function ChatThreadPage({ params }: { params: Promise<{ chatId: string }> }) {
  const { chatId } = await params;
  const me = await getCurrentUser();
  if (!me) return null;
  return <ChatsClient initialActiveId={chatId} />;
}

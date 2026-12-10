import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getChatPageData, getDiscoverUsers, getSettings } from "@/lib/data";
import { ChatView } from "@/components/chat/ChatView";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const user = await requireUser();
  const data = await getChatPageData(Number(id), user.id);
  if (!data) return { title: "Suhbat" };
  return { title: data.chat.title, description: data.chat.description || "50gram suhbati" };
}

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const chatId = Number(id);
  const user = await requireUser();
  if (!Number.isInteger(chatId)) notFound();

  const [data, settings] = await Promise.all([getChatPageData(chatId, user.id), getSettings(user.id)]);
  if (!data) notFound();

  const memberIds = new Set(data.members.map((member) => member.userId));
  const candidates =
    data.chat.kind === "guruh" && (data.myRole === "egasi" || data.myRole === "admin")
      ? (await getDiscoverUsers(user.id))
          .filter((person) => !memberIds.has(person.userId))
          .map((person) => ({ userId: person.userId, name: person.name, emoji: person.emoji, avatarColor: person.avatarColor }))
      : [];

  return (
    <ChatView
      data={data}
      candidates={candidates}
      wallpaper={settings.wallpaper}
      density={settings.density}
      me={{ id: user.id, name: user.name, emoji: user.emoji, avatarColor: user.avatarColor }}
    />
  );
}

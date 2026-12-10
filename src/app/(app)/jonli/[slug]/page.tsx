import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getChatPageData, getLiveStream } from "@/lib/data";
import { LiveRoom } from "@/components/live/LiveRoom";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const stream = await getLiveStream(slug);
  return { title: stream?.title ?? "Jonli efir", description: stream?.description };
}

export default async function LiveRoomPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const stream = await getLiveStream(slug);
  if (!stream) notFound();

  const chatData = await getChatPageData(stream.chatId, user.id);

  return (
    <LiveRoom
      stream={{
        id: stream.id,
        slug: stream.slug,
        title: stream.title,
        description: stream.description,
        coverUrl: stream.coverUrl,
        status: stream.status,
        quality: stream.quality,
        peakViewers: stream.peakViewers,
        startedAt: stream.startedAt,
        endedAt: stream.endedAt,
        chatTitle: stream.chatTitle,
        chatEmoji: stream.chatEmoji,
      }}
      host={{ id: stream.hostId, name: stream.hostName, emoji: stream.hostEmoji, color: stream.hostColor }}
      viewers={stream.viewers}
      me={{ id: user.id, name: user.name, emoji: user.emoji, color: user.avatarColor }}
      chat={
        chatData
          ? { id: chatData.chat.id, title: chatData.chat.title, canPost: chatData.canPost, messages: chatData.messages }
          : null
      }
      joined={stream.viewers.some((viewer) => viewer.userId === user.id)}
    />
  );
}

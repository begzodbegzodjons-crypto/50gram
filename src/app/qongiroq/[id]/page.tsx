import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getCallRoom } from "@/lib/data";
import { CallRoom } from "@/components/call/CallRoom";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Qo'ng'iroq" };

export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const callId = Number(id);
  const user = await requireUser();
  if (!Number.isInteger(callId)) notFound();
  const room = await getCallRoom(callId, user.id);
  if (!room) notFound();

  return (
    <CallRoom
      room={room}
      me={{ id: user.id, name: user.name, emoji: user.emoji, avatarColor: user.avatarColor }}
    />
  );
}

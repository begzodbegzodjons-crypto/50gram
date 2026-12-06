import { eq, and } from "drizzle-orm";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/db";
import { chats } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { isolate } from "@/modules/registry";
import { SharePreview } from "@/components/SharePreview";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `${slug} — 50gram`,
    openGraph: {
      title: `${slug} — 50gram'da kanal/guruh`,
      description: "50gram'da kanal va guruhlarga qo'shiling.",
      url: `https://50gram.uz/c/${slug}`,
      siteName: "50gram",
      type: "website",
    },
    twitter: { card: "summary", title: `${slug} — 50gram` },
  };
}

export default async function PublicChannelPage({ params }: Props) {
  const me = await getCurrentUser();
  if (me) redirect("/app/chats");

  const { slug } = await params;

  /* Ommaviy kanallar/guruhlar: isPublic = true bo'lgan chat id bo'yicha (URL: /c/<chat-id>) */
  const rows = await isolate(
    "chat",
    () => db.select().from(chats).where(and(eq(chats.id, slug), eq(chats.isPublic, true))).limit(1),
    [],
    2000,
  );
  const chat = rows?.[0];
  if (!chat) {
    return (
      <SharePreview
        name="50gram"
        description="Kanal topilmadi yoki ochiq emas. 50gram'da ochiq kanallarni Chatlar bo'limidan toping."
      />
    );
  }
  return <SharePreview name={chat.title ?? "Kanal"} avatarUrl={chat.avatarUrl} description={chat.about} meta={`${chat.membersCount} a'zo`} />;
}

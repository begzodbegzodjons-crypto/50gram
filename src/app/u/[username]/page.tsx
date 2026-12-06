import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser, publicUser } from "@/lib/auth";
import { isolate } from "@/modules/registry";
import { SharePreview } from "@/components/SharePreview";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const clean = username.replace(/^@/, "").toLowerCase();
  return {
    title: `${clean} — 50gram`,
    openGraph: {
      title: `${clean} 50gram'da`,
      description: "Men 50gram'daman. Shu yerda yozing: https://50gram.uz",
      url: `https://50gram.uz/u/${clean}`,
      siteName: "50gram",
      type: "profile",
    },
    twitter: {
      card: "summary",
      title: `${clean} 50gram'da`,
      description: "Men 50gram'daman. Shu yerda yozing.",
    },
  };
}

export default async function PublicProfilePage({ params }: Props) {
  const me = await getCurrentUser();
  if (me) redirect("/app/chats"); // kirgan foydalanuvchi to'g'ridan-to'g'ri ilovaga

  const { username } = await params;
  const clean = username.replace(/^@/, "").toLowerCase();

  const row = await isolate(
    "people",
    () => db.select().from(users).where(eq(users.username, clean)).limit(1),
    [],
    2000,
  );
  const profile = row?.[0];
  if (!profile) {
    return <SharePreview name="50gram" description="Bu havola topilmadi — 50gram'da ro'yxatdan o'tib, do'stlaringizni toping." />;
  }
  const u = publicUser(profile);
  return (
    <SharePreview
      name={u.name}
      username={u.username}
      avatarUrl={u.avatarUrl}
      description={u.bio ?? `@${u.username} 50gram'da — xabar, feed va qo'ng'iroqlar bitta ilovada.`}
      verified={u.verified}
    />
  );
}

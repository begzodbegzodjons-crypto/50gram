import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { SharePreview } from "@/components/SharePreview";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  return {
    title: `Taklif ${code} — 50gram`,
    openGraph: {
      title: "50gram'ga taklif",
      description: "Taklif havolasi bilan 50gram'ga qo'shiling.",
      url: `https://50gram.uz/join/${code}`,
      siteName: "50gram",
      type: "website",
    },
    twitter: { card: "summary", title: "50gram'ga taklif" },
  };
}

/* Taklif havolalari API'da hozircha yo'q (feature-map'da) — preview sahifa baribir ishlaydi */
export default async function JoinPage({ params }: Props) {
  const me = await getCurrentUser();
  if (me) redirect("/app/chats");
  await params;
  return (
    <SharePreview
      name="50gram'ga taklif"
      description="Bu taklif havolasi hozircha faol emas. 50gram'ni bepul o'rnatib, do'stlaringizni toping."
    />
  );
}

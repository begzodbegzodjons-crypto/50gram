import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/data";
import { SettingsView } from "@/components/settings/SettingsView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sozlamalar",
  description: "50gram messenjeri sozlamalari: mavzu, ranglar, fon, shrift, maxfiylik va jonli efir.",
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; saqlandi?: string }>;
}) {
  const user = await requireUser();
  const [settings, params] = await Promise.all([getSettings(user.id), searchParams]);

  return (
    <SettingsView
      settings={settings}
      initialTab={params.tab}
      saqlandi={params.saqlandi === "1"}
      user={{
        id: user.id,
        name: user.name,
        username: user.username,
        phone: user.phone,
        emoji: user.emoji,
        avatarColor: user.avatarColor,
        bio: user.bio,
        verified: user.verified,
      }}
    />
  );
}

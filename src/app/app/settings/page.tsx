import { getCurrentUser } from "@/lib/auth";
import { SettingsHub } from "@/components/settings/SettingsHub";

export const dynamic = "force-dynamic";

/* TASK 6 — hub: olti guruh ro'yxati */
export default async function SettingsPage() {
  const me = await getCurrentUser();
  if (!me) return null;
  return <SettingsHub />;
}

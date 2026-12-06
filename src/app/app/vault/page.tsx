import { getCurrentUser } from "@/lib/auth";
import VaultClient from "@/components/VaultClientLazy";

export const dynamic = "force-dynamic";

export default async function VaultPage() {
  const me = await getCurrentUser();
  if (!me) return null;
  return <VaultClient />;
}

import { getCurrentUser } from "@/lib/auth";
import UIKitClient from "@/components/UIKitClient";

export const dynamic = "force-dynamic";

/* Developer-only: vault bilan bir xil owner qo'riqlovchi */
export default async function UIKitPage() {
  const me = await getCurrentUser();
  if (!me || !me.owner) return null;
  return <UIKitClient />;
}

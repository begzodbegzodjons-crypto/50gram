import { getCurrentUser } from "@/lib/auth";
import dynamicImports from "next/dynamic";

/* TASK 14 — UI kit bundle'dan tashqarida */
const UIKitClient = dynamicImports(() => import("@/components/UIKitClient"));

export const dynamic = "force-dynamic";

/* Developer-only: vault bilan bir xil owner qo'riqlovchi */
export default async function UIKitPage() {
  const me = await getCurrentUser();
  if (!me || !me.owner) return null;
  return <UIKitClient />;
}

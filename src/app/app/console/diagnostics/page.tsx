import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isOwner } from "@/lib/vault";
import { DiagnosticsClient } from "@/components/DiagnosticsClient";

export const dynamic = "force-dynamic";

export default async function DiagnosticsPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!isOwner(me)) redirect("/app/mesh");
  return <DiagnosticsClient />;
}

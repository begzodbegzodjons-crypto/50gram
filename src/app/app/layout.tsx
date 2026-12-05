import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser, publicUser } from "@/lib/auth";
import { mergeSettings } from "@/lib/types";
import { ensureLegacyImport } from "@/lib/legacy";
import { ensureMeshCapacity } from "@/lib/mesh";
import { AppProvider } from "@/components/providers";
import { Shell } from "@/components/Shell";
import { CallProvider } from "@/components/CallEngine";
import { RouteBoundary } from "@/components/ModuleBoundary";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  await ensureLegacyImport().catch(() => null);
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  await ensureMeshCapacity().catch(() => null);

  const session = { ...publicUser(user), settings: mergeSettings(user.settings) };

  return (
    <AppProvider user={session}>
      <CallProvider>
        <Shell>
          <RouteBoundary>{children}</RouteBoundary>
        </Shell>
      </CallProvider>
    </AppProvider>
  );
}

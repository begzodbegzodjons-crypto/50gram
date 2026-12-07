import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser, publicUser } from "@/lib/auth";
import { isolate } from "@/modules/registry";
import { mergeSettings } from "@/lib/types";
import { AppProvider } from "@/components/providers";
import { AppShell } from "@/components/shell/AppShell";
import { CallProvider } from "@/components/CallEngine";
import { RouteBoundary } from "@/components/ModuleBoundary";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await isolate("auth", () => getCurrentUser(), null, 2500);
  if (!user) redirect("/login");

  const session = { ...publicUser(user), settings: mergeSettings(user.settings) };

  return (
    <AppProvider user={session}>
      <CallProvider>
        <AppShell>
          <RouteBoundary>{children}</RouteBoundary>
        </AppShell>
      </CallProvider>
    </AppProvider>
  );
}

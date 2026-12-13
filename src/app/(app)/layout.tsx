import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth";
import { ensureWorkspaceLazy, getChatSummaries, getSettings } from "@/lib/data";
import { AppShell } from "@/components/AppShell";
import { SyncProvider } from "@/components/SyncProvider";
import { IncomingCallWatcher } from "@/components/IncomingCallWatcher";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  // Yangi ro'yxatdan o'tgan foydalanuvchi uchun ish maydoni birinchi renderda
  // yaratiladi. Agar SHU renderda yaratilgan bo'lsa — og'ir so'rovlarni
  // o'tkazib yuboramiz (Workers bepul reja 10ms CPU limiti 1102 xatosini
  // beradi); klient darhol router.refresh() qilib to'liq ro'yxatni oladi.
  let chats: Awaited<ReturnType<typeof getChatSummaries>> = [];
  let settings: Awaited<ReturnType<typeof getSettings>> | null = null;
  try {
    const ws = await ensureWorkspaceLazy(user.id);
    if (!ws.created) {
      [chats, settings] = await Promise.all([getChatSummaries(user.id), getSettings(user.id)]);
    } else {
      settings = await getSettings(user.id);
    }
  } catch {
    try {
      chats = await getChatSummaries(user.id);
    } catch {
      chats = [];
    }
  }
  const unreadTotal = chats.reduce((total, chat) => total + chat.unread, 0);

  return (
    <SyncProvider>
      <IncomingCallWatcher />
      <AppShell
        user={{
          id: user.id,
          name: user.name,
          username: user.username,
          emoji: user.emoji,
          avatarColor: user.avatarColor,
        }}
        chats={chats}
        theme={settings?.theme ?? "dark"}
        unreadTotal={unreadTotal}
      >
        {children}
      </AppShell>
    </SyncProvider>
  );
}

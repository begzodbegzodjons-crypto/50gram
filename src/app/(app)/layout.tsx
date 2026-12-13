import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth";
import { ensureWorkspaceLazy, getChatSummaries, getSettings } from "@/lib/data";
import { AppShell } from "@/components/AppShell";
import { SyncProvider } from "@/components/SyncProvider";
import { IncomingCallWatcher } from "@/components/IncomingCallWatcher";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  // Yangi ro'yxatdan o'tgan foydalanuvchi uchun ish maydoni (saqlangan suhbat,
  // xizmat suhbati) birinchi renderda yaratiladi — ro'yxatdan o'tish so'rovi
  // Cloudflare bepul reja CPU limitidan o'tishi uchun shu yerga ko'chirildi.
  await ensureWorkspaceLazy(user.id);
  const [chats, settings] = await Promise.all([getChatSummaries(user.id), getSettings(user.id)]);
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
        theme={settings.theme}
        unreadTotal={unreadTotal}
      >
        {children}
      </AppShell>
    </SyncProvider>
  );
}

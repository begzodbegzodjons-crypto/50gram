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
  // TiDB throttling bo'lsa ham sahifa ochiladi (keyingi renderda qayta uriniladi).
  try {
    await ensureWorkspaceLazy(user.id);
  } catch {
    /* davom etamiz */
  }
  // Suhbat ro'yxati ham throttling'da yiqilmaydi — bo'sh ro'yxat bilan render
  let chats: Awaited<ReturnType<typeof getChatSummaries>> = [];
  let settings: Awaited<ReturnType<typeof getSettings>> | null = null;
  try {
    [chats, settings] = await Promise.all([getChatSummaries(user.id), getSettings(user.id)]);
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

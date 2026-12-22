import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth";
import { ensureWorkspaceLazy, getChatSummaries, getSettings } from "@/lib/data";
import { getAccent } from "@/lib/constants";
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

  // Mavzu/aksen CSS o'zgaruvchilari html elementida bo'lishi kerak — ildiz
  // layaut endi statik (default: tungi), shuning uchun foydalanuvchi
  // sozlamalari shu sahifa renderidan OLDIN (bo'yalishdan oldin) skript
  // bilan qo'llanadi — mavzu chaqnashi bo'lmaydi.
  const theme = settings?.theme === "light" ? "light" : "dark";
  const anim = settings && !settings.animations ? "off" : "on";
  const accent = getAccent(settings?.accent);
  const radius = `${settings?.bubbleRadius ?? 18}px`;
  const msgFont = `${settings?.fontSize ?? 15}px`;
  const themeScript =
    `try{var d=document.documentElement;` +
    `d.dataset.theme=${JSON.stringify(theme)};` +
    `d.dataset.anim=${JSON.stringify(anim)};` +
    `d.style.setProperty("--accent",${JSON.stringify(accent.color)});` +
    `d.style.setProperty("--accent-2",${JSON.stringify(accent.color2)});` +
    `d.style.setProperty("--radius",${JSON.stringify(radius)});` +
    `d.style.setProperty("--msg-font",${JSON.stringify(msgFont)})` +
    `}catch(e){}`;

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: themeScript }} />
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
          theme={theme}
          unreadTotal={unreadTotal}
        >
          {children}
        </AppShell>
      </SyncProvider>
    </>
  );
}

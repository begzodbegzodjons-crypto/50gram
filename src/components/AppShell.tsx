"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { g50On } from "@/lib/sync-events";
import { MobileNav, Sidebar } from "./Sidebar";
import { ChatList } from "./ChatList";
import { BroadcastBanner } from "./BroadcastBanner";
import type { ChatSummary } from "@/lib/data";

type ShellUser = { id: number; name: string; username: string; emoji: string; avatarColor: string };

export function AppShell({
  user,
  chats,
  theme,
  unreadTotal,
  children,
}: {
  user: ShellUser;
  chats: ChatSummary[];
  theme: string;
  unreadTotal: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  // Suhbat ro'yxati real-vaqtda yangilanadi (sync oqimi: unread/preview/tartib)
  const [liveChats, setLiveChats] = useState(chats);
  const [liveUnread, setLiveUnread] = useState(unreadTotal);
  useEffect(() => {
    const off = g50On<{ chats: typeof chats; unread: number }>("g50:chats", (detail) => {
      if (detail.chats && detail.chats.length >= 0) {
        setLiveChats(detail.chats);
        setLiveUnread(detail.unread);
      }
    });
    return off;
  }, []);
  const isListRoute = pathname === "/suhbatlar" || pathname === "/";
  const isChatRoom = /^\/(suhbatlar\/\d+|jonli\/[^/]+)/.test(pathname);
  const match = pathname.match(/^\/suhbatlar\/(\d+)/);
  const activeChatId = match ? Number(match[1]) : null;

  return (
    <div className="flex h-dvh w-full overflow-hidden" style={{ background: "var(--app-bg)" }}>
      <Sidebar user={user} isLight={theme === "light"} />
      <section
        className={`${isListRoute ? "flex" : "hidden"} panel h-dvh w-full shrink-0 flex-col border-r line pb-[62px] md:flex md:w-[356px] md:pb-0 xl:w-[390px]`}
      >
        <BroadcastBanner />
        <ChatList user={user} chats={liveChats} activeChatId={activeChatId} unreadTotal={liveUnread} />
      </section>
      <main
        className={`${isListRoute ? "hidden" : "flex"} relative min-w-0 flex-1 flex-col md:flex ${isChatRoom ? "" : "pb-[62px] md:pb-0"}`}
      >
        {children}
      </main>
      {!isChatRoom ? <MobileNav unread={liveUnread} /> : null}
    </div>
  );
}

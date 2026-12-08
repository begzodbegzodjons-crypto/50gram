"use client";

/**
 * TASK 4: MessageList — xabarlar ro'yxati.
 * TASK 5 (perf): windowing — DOM'da bir vaqtda ko'pi bilan `windowSize` bubble
 * (boshlanishda 60, tepaga skroll qilinganda +40); 10 000 xabarli chat ham
 * muzlamaydi. Yangi xabarda faqat foydalanuvchi pastga yaqin bo'lsa
 * avtomatik skroll qilinadi.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageDTO } from "@/lib/types";
import { MessageBubble } from "./MessageBubble";

const START_WINDOW = 60;
const WINDOW_STEP = 40;

export function MessageList({
  messages, chatType, myId, typing, handlers, onLoadOlder,
}: {
  messages: MessageDTO[];
  chatType: string;
  myId: string;
  typing: boolean;
  handlers: { onReact: (m: MessageDTO, emoji: string) => void; onReply: (m: MessageDTO) => void; onDelete: (m: MessageDTO) => void };
  onLoadOlder?: () => Promise<void>;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const [windowSize, setWindowSize] = useState(START_WINDOW);
  const loadingOlderRef = useRef(false);

  const visible = messages.length > windowSize ? messages.slice(messages.length - windowSize) : messages;
  const hasOlder = messages.length > windowSize;

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    // TASK 5: tepaga skroll — eski xabarlarni DOM oynasiga qo'shish + serverdan
    // oldingi sahifa (before cursor) kerak bo'lsa yuklanadi.
    if (el.scrollTop < 120) {
      setWindowSize((w) => w + WINDOW_STEP);
      if (hasOlder === false && onLoadOlder && !loadingOlderRef.current) {
        loadingOlderRef.current = true;
        void onLoadOlder().finally(() => { loadingOlderRef.current = false; });
      }
    }
  }, [hasOlder, onLoadOlder]);

  // Yangi xabar kelganda — faqat foydalanuvchi pastga yaqin bo'lsa skroll.
  const count = messages.length;
  const chatKey = `${chatType}`;
  useEffect(() => {
    if (!nearBottomRef.current) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    // chatKey faol chat almashganda ham pastga surish uchun
  }, [count, chatKey]);

  // Chat o'zgarganda oynani tiklash.
  useEffect(() => {
    setWindowSize(START_WINDOW);
    nearBottomRef.current = true;
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }));
  }, [chatKey]);

  return (
    <div ref={scrollRef} onScroll={onScroll} className="flex-1 space-y-1 overflow-y-auto p-4" style={{ background: "var(--bg-chat)" }}>
      {messages.length === 0 && (
        <p className="py-10 text-center text-sm" style={{ color: "var(--text-3)" }}>Hali xabar yo&apos;q — birinchi bo&apos;lib yozing!</p>
      )}
      {hasOlder && (
        <p className="pb-1 text-center text-xs" style={{ color: "var(--text-3)" }}>yuqoriga skroll — eski xabarlar</p>
      )}
      {visible.map((m, i) => (
        <MessageBubble
          key={m.id}
          m={m}
          prev={i > 0 ? visible[i - 1] : undefined}
          mine={m.senderId === myId}
          showSender={chatType !== "direct"}
          handlers={handlers}
        />
      ))}
      {typing && <p className="pl-2 text-xs italic" style={{ color: "var(--brand)" }}>yozmoqda…</p>}
    </div>
  );
}

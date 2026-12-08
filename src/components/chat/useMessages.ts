"use client";

/**
 * TASK 4: useMessages — faol chat xabarlari holati + yuklash.
 * Dedupe qoidasi: id bo'yicha (WS event + polling + optimistic birlashuvi).
 */
import { useCallback, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { MessageDTO } from "@/lib/types";

export function useMessages() {
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [typing, setTyping] = useState(false);
  const lastMsgId = useRef<string | null>(null);
  const oldestCursor = useRef<string | null>(null);

  const loadMessages = useCallback(async (chatId: string, since?: string | null) => {
    const url = since ? `/api/chats/${chatId}/messages?since=${encodeURIComponent(since)}&limit=50` : `/api/chats/${chatId}/messages?limit=50`;
    try {
      const r = await api<{ messages: MessageDTO[]; typing: boolean }>(url);
      setTyping(Boolean(r.typing));
      if (since) {
        const fresh = (r.messages ?? []).filter((m) => !m.deleted);
        if (fresh.length) setMessages((prev) => [...prev, ...fresh.filter((f) => !prev.some((p) => p.id === f.id))]);
      } else {
        setMessages(r.messages ?? []);
        lastMsgId.current = (r.messages ?? []).at(-1)?.id ?? null;
        oldestCursor.current = (r.messages ?? [])[0]?.id ?? null;
      }
    } catch { /* jim */ }
  }, []);

  /** TASK 5: eski xabarlarni tepadan yuklash (before cursor) — MessageList'dan. */
  const loadOlder = useCallback(async (chatId: string) => {
    const first = oldestCursor.current;
    if (!first) return;
    try {
      const r = await api<{ messages: MessageDTO[]; nextCursor: string | null }>(`/api/chats/${chatId}/messages?before=${encodeURIComponent(first)}&limit=50`);
      const older = r.messages ?? [];
      if (older.length) {
        oldestCursor.current = older[0]!.id;
        setMessages((prev) => [...older.filter((o) => !prev.some((p) => p.id === o.id)), ...prev]);
      }
    } catch { /* jim */ }
  }, []);

  return { messages, setMessages, typing, setTyping, loadMessages, loadOlder, lastMsgId };
}

"use client";

/**
 * TASK 4: ChatListPanel — qidiruv + storilar + takliflar + chat ro'yxati.
 * TASK 5 (perf): ro'yxat windowing — boshlanishida 30 qator, scroll tugaganda
 * keyingi 30 qo'shiladi (DOM hajmi chegaralangan).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Plus } from "lucide-react";
import type { ChatDTO, UserLite } from "@/lib/types";
import { ChatRow } from "./ChatRow";
import { StoryRail, } from "./StoryRail";
import { PAvatar, type StoryAuthor } from "./shared";

const PAGE = 30;

export function ChatListPanel({
  chats, activeId, stories, suggestions, loading, q, onQ, onOpen, onStartDirect, onOpenStory, onAddStory,
}: {
  chats: ChatDTO[];
  activeId: string | null;
  stories: StoryAuthor[];
  suggestions: UserLite[];
  loading: boolean;
  q: string;
  onQ: (v: string) => void;
  onOpen: (id: string) => void;
  onStartDirect: (peerId: string) => void;
  onOpenStory: (s: StoryAuthor) => void;
  onAddStory: () => void;
}) {
  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return chats;
    return chats.filter((c) => (c.title || c.peer?.name || "").toLowerCase().includes(qq));
  }, [chats, q]);

  // TASK 5: windowing — ko'rinadigan oyna + scroll pastida keyingi sahifa.
  const [windowSize, setWindowSize] = useState(PAGE);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => setWindowSize(PAGE), [q]);

  const visible = filtered.slice(0, windowSize);
  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
      setWindowSize((w) => (w < filtered.length ? w + PAGE : w));
    }
  };

  return (
    <div className="min-w-0 rounded-[28px] bg-surface p-3 shadow-sm" style={{ border: "1px solid var(--border)" }}>
      <div className="flex items-center gap-2 rounded-2xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
        <Search size={18} style={{ color: "var(--text-3)" }} />
        <input value={q} onChange={(e) => onQ(e.target.value)} placeholder="Qidiruv…" className="w-full bg-transparent text-sm outline-none" style={{ color: "var(--text)" }} />
      </div>

      <StoryRail stories={stories} onOpenStory={onOpenStory} onAddStory={onAddStory} />

      {suggestions.length > 0 && (
        <div className="no-scrollbar mt-2 flex gap-3 overflow-x-auto pb-2">
          {suggestions.slice(0, 8).map((s) => (
            <button key={s.id} onClick={() => onStartDirect(s.id)} className="flex shrink-0 flex-col items-center gap-1 rounded-2xl px-2 py-1.5 transition-colors hover:bg-surface-2">
              <PAvatar name={s.name} src={s.avatarUrl} size={40} />
              <span className="max-w-[56px] truncate text-[11px] font-medium" style={{ color: "var(--text-2)" }}>{s.name.split(" ")[0]}</span>
              <span className="flex items-center gap-0.5 text-[10px] font-bold" style={{ color: "var(--brand)" }}><Plus size={10} />chat</span>
            </button>
          ))}
        </div>
      )}

      <div className="mt-2 divide-y" style={{ borderColor: "var(--border)" }} ref={listRef} onScroll={onScroll}>
        {loading && <p className="px-2 py-6 text-center text-sm" style={{ color: "var(--text-3)" }}>Yuklanmoqda…</p>}
        {!loading && visible.length === 0 && (
          <p className="px-2 py-6 text-center text-sm" style={{ color: "var(--text-3)" }}>Chat topilmadi — yuqorida odam tanlab suhbat boshlang</p>
        )}
        {visible.map((c) => (
          <ChatRow key={c.id} chat={c} active={activeId === c.id} onOpen={onOpen} />
        ))}
        {windowSize < filtered.length && (
          <p className="px-2 py-2 text-center text-xs" style={{ color: "var(--text-3)" }}>yana {filtered.length - windowSize} chat — pastga skroll qiling</p>
        )}
      </div>
    </div>
  );
}

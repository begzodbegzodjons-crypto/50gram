"use client";

/**
 * TASK 4: StoryRail — storilar qatori (chat ro'yxati tepasida).
 */
import { PAvatar, type StoryAuthor } from "./shared";

export function StoryRail({ stories, onOpenStory, onAddStory }: { stories: StoryAuthor[]; onOpenStory: (s: StoryAuthor) => void; onAddStory: () => void }) {
  return (
    <div className="no-scrollbar mt-4 flex w-full max-w-full gap-3 overflow-x-auto pb-2">
      <button onClick={onAddStory} className="flex shrink-0 flex-col items-center gap-1">
        <span className="grid h-14 w-14 place-items-center rounded-full border-2 border-dashed text-2xl" style={{ borderColor: "var(--brand)", background: "var(--brand-soft)", color: "var(--brand)" }}>+</span>
        <span className="text-[11px] font-semibold" style={{ color: "var(--text)" }}>Qo&apos;shish</span>
      </button>
      {stories.map((s) => (
        <button key={s.id} onClick={() => onOpenStory(s)} className="flex shrink-0 flex-col items-center gap-1">
          <span className="rounded-full bg-gradient-to-tr from-violet-600 via-pink-500 to-amber-400 p-[2.5px]">
            <PAvatar name={s.author.name} src={s.author.avatarUrl} size={52} />
          </span>
          <span className="max-w-[56px] truncate text-[11px] font-semibold" style={{ color: "var(--text)" }}>{s.author.name.split(" ")[0]}</span>
        </button>
      ))}
    </div>
  );
}

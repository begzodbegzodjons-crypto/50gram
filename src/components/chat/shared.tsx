"use client";

/**
 * TASK 4 (perf): chat komponentlari uchun umumiy kichik qismlar.
 * Bir nechta chat faylida takrorlanmasligi uchun shu yerda to'plangan.
 */
import { hueFrom, initials } from "@/lib/client";
import type { MessageDTO, PostDTO } from "@/lib/types";

export type StoryAuthor = PostDTO & { storyCount: number };

export const QUICK = ["❤️", "👍", "🔥"];
export const EMOJIS = ["😍", "😂", "🔥", "❤️", "👍", "🎉", "😮", "👏", "✨", "💜", "🥰", "😅", "🤝", "🙏", "💯", "🌸"];

export function PAvatar({ name, src, size = 44, online }: { name: string; src?: string | null; size?: number; online?: boolean }) {
  const hue = hueFrom(name || "?");
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {src ? (
        <img src={src} alt={name} loading="lazy" decoding="async" className="h-full w-full rounded-full object-cover" />
      ) : (
        <span
          className="grid h-full w-full place-items-center rounded-full font-bold text-white"
          style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 60) % 360} 70% 45%))`, fontSize: size * 0.38 }}
        >
          {initials(name || "?")}
        </span>
      )}
      {online && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" style={{ borderColor: "var(--surface)" }} />}
    </span>
  );
}

export function previewOf(m: MessageDTO | null): string {
  if (!m) return "";
  if (m.deleted) return "Xabar o'chirildi";
  if (m.kind === "image") return "📷 rasm";
  if (m.kind === "video") return "🎬 video";
  if (m.kind === "circle") return "⭕ dumaloq video";
  if (m.kind === "voice") return "🎤 ovozli xabar";
  if (m.kind === "file") return `📎 ${m.body ?? "fayl"}`;
  return m.body ?? "";
}

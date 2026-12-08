"use client";

/**
 * TASK 4: VoiceRecorder — ovozli/dumaloq video yozish paneli (holat paneli).
 * Yozib olish MediaRecorder logikasi useRecorder hook'ida — bu faqat UI.
 */
export function VoiceRecorder({
  mode, seconds, onStop,
}: {
  mode: "voice" | "circle";
  seconds: number;
  onStop: (sendIt: boolean) => void;
}) {
  return (
    <div className="mx-4 mb-2 flex items-center justify-between rounded-2xl px-4 py-3" style={{ background: mode === "voice" ? "var(--voice-rec-bg)" : "var(--rec-dark-bg)", color: mode === "voice" ? "var(--voice-rec-ink)" : "var(--on-grad)", border: mode === "circle" ? "1px solid var(--border)" : undefined }}>
      <span className="flex items-center gap-2 text-sm font-bold">
        <span className="live-dot h-2.5 w-2.5 rounded-full bg-red-500" />
        {mode === "voice" ? "Ovozli xabar yozilmoqda…" : "Dumaloq video yozilmoqda…"} {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
      </span>
      <span className="flex gap-2">
        <button onClick={() => onStop(false)} className="rounded-full px-3 py-1.5 text-sm font-bold" style={{ background: "var(--surface)" }}>Bekor</button>
        <button onClick={() => onStop(true)} className="grad rounded-full px-4 py-1.5 text-sm font-bold text-white">Yuborish</button>
      </span>
    </div>
  );
}

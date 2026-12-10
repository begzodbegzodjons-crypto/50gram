import { LogoMark, Wordmark } from "@/components/Logo";

export default function AppLoading() {
  return (
    <div className="grid h-full min-h-[50vh] w-full place-items-center" style={{ background: "var(--app-bg)" }}>
      <div className="flex flex-col items-center gap-3">
        <LogoMark size={46} className="float-slow" />
        <Wordmark size={19} />
        <div className="flex items-center gap-1">
          <span className="typing-dot" />
          <span className="typing-dot" />
          <span className="typing-dot" />
        </div>
        <span className="muted" style={{ fontSize: 11 }}>Yuklanmoqda…</span>
      </div>
    </div>
  );
}

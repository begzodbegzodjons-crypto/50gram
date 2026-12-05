"use client";

import { useEffect, useState } from "react";
import { Avatar } from "@/components/providers";
import { Icon } from "@/components/icons";

const THREAD = [
  { me: false, name: "Aziza Karimova", text: "Registon kadrini ko'rdingmi? Ertalab 6:12 da oldim 📷", t: "06:14", tag: "muhrlangan" },
  { me: true, name: "Siz", text: "Ha! Ranglar juda tirik chiqqan — atlas kabi", t: "06:15" },
  { me: false, name: "Aziza Karimova", text: "Shahi-Zindaga ham boramizmi?", t: "06:15" },
  { me: true, name: "Siz", text: "Albatta. Stativni olib kelaman 🎒", t: "06:16" },
];

const STORIES = [
  { name: "Malika", hue: 12 },
  { name: "Jasur", hue: 168 },
  { name: "Nilufar", hue: 280 },
  { name: "Sardor", hue: 42 },
];

export function HeroVisual() {
  const [idx, setIdx] = useState(2);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const t = setInterval(() => {
      setTyping(true);
      setTimeout(() => {
        setTyping(false);
        setIdx((i) => (i + 1) % (THREAD.length + 1));
      }, 1100);
    }, 3200);
    return () => clearInterval(t);
  }, []);

  const visible = THREAD.slice(0, Math.max(1, idx));

  return (
    <div className="relative">
      <div
        className="absolute -inset-10 -z-10 rounded-[42px] opacity-70 blur-2xl"
        style={{ background: "radial-gradient(60% 60% at 70% 20%, color-mix(in srgb, var(--accent) 26%, transparent), transparent 70%)" }}
      />
      <div className="card relative mx-auto w-full max-w-[360px] overflow-hidden p-0 shadow-[var(--shadow)]">
        <div className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
          <Avatar name="Aziza Karimova" src="https://images.pexels.com/photos/15028891/pexels-photo-15028891.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=120&w=120&fit=crop" size={38} status="online" verified />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">Aziza Karimova</p>
            <p className="flex items-center gap-1.5 text-[11px]" style={{ color: "var(--accent)" }}>
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              onlayn · himoyalangan ulanish
            </p>
          </div>
          <Icon name="phone" size={17} />
          <Icon name="video" size={17} />
        </div>

        <div className="flex gap-2.5 px-4 pb-1 pt-3">
          {STORIES.map((s) => (
            <div key={s.name} className="flex flex-col items-center gap-1">
              <span className="grid h-11 w-11 place-items-center rounded-full p-[2px]" style={{ background: `conic-gradient(from 200deg, hsl(${s.hue} 80% 60%), var(--accent), hsl(${s.hue} 80% 60%))` }}>
                <span className="grid h-full w-full place-items-center rounded-full text-[11px] font-bold" style={{ background: "var(--surface)" }}>
                  {s.name.slice(0, 2).toUpperCase()}
                </span>
              </span>
              <span className="text-[10px]" style={{ color: "var(--text-dim)" }}>{s.name}</span>
            </div>
          ))}
          <div className="flex flex-col items-center gap-1">
            <span className="grid h-11 w-11 place-items-center rounded-full border border-dashed" style={{ borderColor: "var(--border-strong)", color: "var(--text-dim)" }}>
              <Icon name="plus" size={16} />
            </span>
            <span className="text-[10px]" style={{ color: "var(--text-dim)" }}>Yangi</span>
          </div>
        </div>

        <div className="flex min-h-[248px] flex-col gap-2.5 px-4 py-3">
          {visible.map((m, i) => (
            <div key={i} className={`pop flex ${m.me ? "justify-end" : "justify-start"}`}>
              <div
                className="max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-snug"
                style={{
                  background: m.me ? "linear-gradient(135deg, var(--accent), color-mix(in srgb,var(--accent) 60%, var(--accent-2)))" : "var(--surface-2)",
                  color: m.me ? "var(--accent-ink)" : "var(--text)",
                  borderBottomRightRadius: m.me ? 6 : 16,
                  borderBottomLeftRadius: m.me ? 16 : 6,
                }}
              >
                <p>{m.text}</p>
                <p className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-70">
                  {m.t}
                  {m.me && <Icon name="doubleCheck" size={12} />}
                </p>
              </div>
            </div>
          ))}
          {typing && (
            <div className="flex justify-start">
              <div className="flex gap-1 rounded-2xl px-3.5 py-3" style={{ background: "var(--surface-2)" }}>
                {[0, 1, 2].map((d) => (
                  <span key={d} className="blink h-1.5 w-1.5 rounded-full" style={{ background: "var(--text-dim)", animationDelay: `${d * 0.16}s` }} />
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t px-3 py-2.5" style={{ borderColor: "var(--border)" }}>
          <Icon name="clip" size={18} />
          <div className="flex-1 rounded-full px-3 py-1.5 text-[12px]" style={{ background: "var(--surface-2)", color: "var(--text-mute)" }}>
            Xabar yozing…
          </div>
          <Icon name="smile" size={18} />
          <span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
            <Icon name="mic" size={16} />
          </span>
        </div>
      </div>

      <div className="card absolute -left-2 top-16 hidden px-3 py-2 shadow-[var(--shadow)] lg:block" style={{ animation: "rise .6s .3s both" }}>
        <p className="text-[10px] uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>himoya</p>
        <p className="font-mono text-[11px]" style={{ color: "var(--accent)" }}>shifrlangan ✓</p>
      </div>
      <div className="card absolute -right-1 bottom-24 hidden px-3 py-2 shadow-[var(--shadow)] lg:block" style={{ animation: "rise .6s .5s both" }}>
        <p className="text-[10px] uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>javob vaqti</p>
        <p className="font-display text-sm font-bold">11 ms</p>
      </div>
    </div>
  );
}

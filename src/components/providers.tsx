"use client";

import type { ReactNode } from "react";
import { useCallback, createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client";
import { DEFAULT_SETTINGS, mergeSettings, WALLPAPERS, type Settings } from "@/lib/types";
import { Icon, Logo } from "@/components/icons";
import { initials, hueFrom } from "@/lib/client";

export type SessionUser = {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
  coverUrl?: string | null;
  bio?: string | null;
  city?: string | null;
  verified: boolean;
  premium: boolean;
  owner?: boolean;
  status: string;
  settings: Settings;
};

type Toast = { id: number; text: string; kind: "ok" | "err" | "info" };

type AppCtx = {
  user: SessionUser | null;
  setUser: (u: SessionUser | null) => void;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  saveProfile: (patch: Record<string, unknown>) => Promise<void>;
  toast: (text: string, kind?: Toast["kind"]) => void;
  toasts: Toast[];
  dismiss: (id: number) => void;
  nav: string;
  setNav: (n: string) => void;
  query: string;
  setQuery: (q: string) => void;
  chatOpen: boolean;
  setChatOpen: (v: boolean) => void;
};

const Ctx = createContext<AppCtx | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}

function applyToDocument(s: Settings) {
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  root.dataset.glass = s.glass ? "on" : "off";
  root.dataset.density = s.density;
  root.dataset.motion = s.motion ? "on" : "off";
  root.style.setProperty("--accent", s.accent);
  root.style.setProperty("--accent-ink", inkFor(s.accent));
  root.style.setProperty("--font-scale", String(s.fontScale));
  const wp = WALLPAPERS.find((w) => w.id === s.wallpaper) ?? WALLPAPERS[0]!;
  root.style.setProperty("--wallpaper", wp.css);
  root.style.setProperty("--accent-2", mixAccent(s.accent));
}

/* Urg'u rangi yorqin bo'lsa — to'q matn, to'q bo'lsa — oq matn (kontrast AA) */
function inkFor(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#FFFFFF";
  const h = m[1]!;
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.55 ? "#04120e" : "#FFFFFF";
}

function mixAccent(hex: string) {
  const h = hueFrom(hex);
  return `hsl(${(h + 46) % 360} 85% 60%)`;
}

export function AppProvider({ user, children }: { user: SessionUser | null; children: ReactNode }) {
  const [me, setMe] = useState<SessionUser | null>(user);
  const [settings, setSettings] = useState<Settings>(() => mergeSettings(user?.settings ?? DEFAULT_SETTINGS));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [nav, setNav] = useState("chats");
  const [query, setQuery] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    applyToDocument(settings);
    try {
      localStorage.setItem("g50-settings", JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const update = useCallback(
    (patch: Partial<Settings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          api("/api/settings", { method: "PATCH", body: { settings: next } })
            .then(() => undefined)
            .catch(() => toast("Sozlamani saqlab bo'lmadi", "err"));
        }, 650);
        return next;
      });
    },
    [toast],
  );

  const saveProfile = useCallback(
    async (patch: Record<string, unknown>) => {
      const res = await api<{ user: SessionUser }>("/api/settings", { method: "PATCH", body: patch });
      setMe((m) => ({ ...(m as SessionUser), ...res.user, settings: m?.settings ?? res.user.settings }));
      toast("Saqlandi", "ok");
    },
    [toast],
  );

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const value = useMemo<AppCtx>(
    () => ({ user: me, setUser: setMe, settings, update, saveProfile, toast, toasts, dismiss, nav, setNav, query, setQuery, chatOpen, setChatOpen }),
    [me, settings, update, saveProfile, toast, toasts, dismiss, nav, query, chatOpen],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-[90] flex w-full max-w-sm -translate-x-1/2 flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <button
            key={t.id}
            onClick={() => dismiss(t.id)}
            className="card pop pointer-events-auto flex w-full items-center gap-3 px-4 py-3 text-left text-sm shadow-[var(--shadow)]"
            style={{ borderColor: t.kind === "err" ? "color-mix(in srgb, var(--danger) 45%, transparent)" : "var(--border)" }}
          >
            <span
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full"
              style={{
                background: t.kind === "err" ? "color-mix(in srgb, var(--danger) 22%, transparent)" : "color-mix(in srgb, var(--accent) 20%, transparent)",
                color: t.kind === "err" ? "var(--danger)" : "var(--accent)",
              }}
            >
              <Icon name={t.kind === "err" ? "close" : "check"} size={15} />
            </span>
            <span className="font-medium">{t.text}</span>
          </button>
        ))}
      </div>
    </Ctx.Provider>
  );
}

/* ---------------------------------------------------------------- */

export function Avatar({
  name,
  src,
  size = 42,
  status,
  verified,
  ring,
  onClick,
  className = "",
}: {
  name: string;
  src?: string | null;
  size?: number;
  status?: string;
  verified?: boolean;
  ring?: "story" | "accent" | "none";
  onClick?: () => void;
  className?: string;
}) {
  const hue = hueFrom(name);
  const Wrapper = onClick ? "button" : "div";
  return (
    <Wrapper onClick={onClick} className={`relative shrink-0 ${onClick ? "cursor-pointer" : ""} ${className}`} style={{ width: size, height: size }}>
      <span
        className="block overflow-hidden rounded-full"
        style={{
          width: size,
          height: size,
          padding: ring === "none" || !ring ? 0 : 2.5,
          background:
            ring === "story"
              ? "conic-gradient(from 210deg, var(--accent), #ffb020, #ff5d73, #a06bff, var(--accent))"
              : ring === "accent"
                ? "var(--accent)"
                : "transparent",
        }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={name} className="h-full w-full rounded-full object-cover" loading="lazy" />
        ) : (
          <span
            className="grid h-full w-full place-items-center rounded-full text-[0.42em] font-bold"
            style={{
              fontSize: size * 0.4,
              background: `linear-gradient(140deg, hsl(${hue} 70% 42%), hsl(${(hue + 48) % 360} 72% 30%))`,
              color: "#fff",
            }}
          >
            {initials(name)}
          </span>
        )}
      </span>
      {status && (
        <span
          className="absolute bottom-0 right-0 rounded-full border-2"
          style={{
            width: Math.max(9, size * 0.26),
            height: Math.max(9, size * 0.26),
            borderColor: "var(--surface)",
            background: status === "online" ? "#22c55e" : status === "away" ? "#ffb020" : "var(--text-mute)",
          }}
        />
      )}
      {verified && (
        <span className="absolute -right-0.5 -top-0.5" style={{ color: "var(--accent-2)" }}>
          <Icon name="verified" size={Math.max(12, size * 0.34)} />
        </span>
      )}
    </Wrapper>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
      style={{ background: checked ? "var(--accent)" : "color-mix(in srgb, var(--text) 18%, transparent)" }}
    >
      <span
        className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
        style={{ left: checked ? 22 : 2 }}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
}: {
  options: { value: T; label: string; icon?: Parameters<typeof Icon>[0]["name"] }[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
}) {
  return (
    <div className="no-bar flex max-w-full gap-1 overflow-x-auto rounded-xl p-1" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-all ${size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-[13px]"}`}
          style={
            value === o.value
              ? { background: "var(--surface-3)", color: "var(--text)", boxShadow: "0 2px 10px rgba(0,0,0,.25)" }
              : { color: "var(--text-dim)" }
          }
        >
          {o.icon && <Icon name={o.icon} size={size === "sm" ? 13 : 15} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  suffix?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full"
        style={{
          background: `linear-gradient(90deg, var(--accent) ${((value - min) / (max - min)) * 100}%, color-mix(in srgb, var(--text) 15%, transparent) 0%)`,
          accentColor: "var(--accent)",
        }}
      />
      <span className="w-14 shrink-0 text-right text-xs font-semibold tabular-nums" style={{ color: "var(--text-dim)" }}>
        {value}
        {suffix}
      </span>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm sm:items-center sm:p-6" onClick={onClose}>
      <div
        className={`card rise max-h-[92vh] w-full ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"} overflow-hidden shadow-[var(--shadow)]`}
        onClick={(e) => e.stopPropagation()}
      >
        {title && (
          <div className="flex items-center justify-between gap-4 border-b px-5 py-4" style={{ borderColor: "var(--border)" }}>
            <h3 className="text-base font-bold">{title}</h3>
            <button className="btn btn-ghost !px-2 !py-1.5" onClick={onClose} aria-label="Yopish">
              <Icon name="close" size={17} />
            </button>
          </div>
        )}
        <div className="scroll-thin max-h-[68vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t px-5 py-3" style={{ borderColor: "var(--border)" }}>{footer}</div>}
      </div>
    </div>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <span
      className="inline-block animate-spin rounded-full border-2"
      style={{ width: size, height: size, borderColor: "color-mix(in srgb,var(--text) 22%, transparent)", borderTopColor: "var(--accent)" }}
    />
  );
}

export function EmptyState({ icon = "sparkle", title, hint, action }: { icon?: Parameters<typeof Icon>[0]["name"]; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>
        <Icon name={icon} size={24} />
      </span>
      <div>
        <p className="text-sm font-bold">{title}</p>
        {hint && <p className="mt-1 max-w-sm text-xs" style={{ color: "var(--text-dim)" }}>{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: string; icon?: Parameters<typeof Icon>[0]["name"] }) {
  return (
    <div className="card px-4 py-3">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
        {icon && <Icon name={icon} size={13} />}
        {label}
      </div>
      <div className="mt-1 font-display text-2xl font-bold tabular-nums">{value}</div>
      {hint && <div className="text-[11px]" style={{ color: "var(--text-dim)" }}>{hint}</div>}
    </div>
  );
}

export function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-3 last:border-0" style={{ borderColor: "var(--border)" }}>
      <div className="min-w-0 flex-1 basis-[180px]">
        <p className="text-sm font-semibold">{title}</p>
        {hint && <p className="mt-0.5 text-xs" style={{ color: "var(--text-dim)" }}>{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export { Logo, DEFAULT_SETTINGS };

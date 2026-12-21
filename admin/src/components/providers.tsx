"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { translate, type Lang } from "@/lib/i18n";

/* ---------------- Til ---------------- */

type LangCtx = { lang: Lang; setLang: (l: Lang) => void; t: (key: string) => string };
const LangContext = createContext<LangCtx>({ lang: "uz", setLang: () => undefined, t: (k) => k });

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("uz");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("admin_lang") as Lang | null;
      if (saved === "uz" || saved === "ru" || saved === "en") setLangState(saved);
    } catch {
      /* ignore */
    }
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("admin_lang", l);
      document.documentElement.lang = l;
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo<LangCtx>(() => ({ lang, setLang, t: (key: string) => translate(lang, key) }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangCtx {
  return useContext(LangContext);
}

/* ---------------- Brend (nom, logotip, rang, standart mavzu) ---------------- */

export type Branding = { appName: string; logo: string; accent: string; defaultTheme: "dark" | "light" };

const DEFAULT_BRANDING: Branding = { appName: "50gram", logo: "", accent: "", defaultTheme: "dark" };

const BrandingContext = createContext<Branding>(DEFAULT_BRANDING);

/** Hex (#rrggbb) → HSL. */
function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h, s, l };
}

function hslToRgbTriplet(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h / 360 + 1 / 3);
    g = hue2rgb(p, q, h / 360);
    b = hue2rgb(p, q, h / 360 - 1 / 3);
  }
  return `${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)}`;
}

/** Asosiy rangdan to'liq 10 bosqichli paletra (50..900) yaratadi. */
export function shadesFromHex(hex: string): Record<string, string> {
  const { h, s } = hexToHsl(hex);
  const sat = Math.min(1, Math.max(0.55, s));
  const lightness: Record<string, number> = {
    "50": 0.96,
    "100": 0.92,
    "200": 0.85,
    "300": 0.76,
    "400": 0.64,
    "500": 0.55,
    "600": 0.47,
    "700": 0.4,
    "800": 0.34,
    "900": 0.29,
  };
  const out: Record<string, string> = {};
  for (const [shade, l] of Object.entries(lightness)) {
    out[shade] = hslToRgbTriplet(h, sat, l);
  }
  return out;
}

/** Accent rangni DOM var'lariga yozadi. */
export function applyAccent(hex: string): void {
  if (typeof document === "undefined") return;
  const shades = shadesFromHex(hex);
  for (const [shade, triplet] of Object.entries(shades)) {
    document.documentElement.style.setProperty(`--brand-${shade}`, triplet);
  }
}

/** Accentni standart (CSS'dagi moviy) holatga qaytaradi. */
export function resetAccent(): void {
  if (typeof document === "undefined") return;
  for (const shade of ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900"]) {
    document.documentElement.style.removeProperty(`--brand-${shade}`);
  }
}

/** Brend keshini (localStorage + DOM) yangilaydi — Settings saqlagandan keyin. */
export function setCachedBranding(partial: Partial<Branding>): Branding {
  let next: Branding = { ...DEFAULT_BRANDING, ...partial };
  try {
    const raw = localStorage.getItem("admin_brand");
    if (raw) next = { ...JSON.parse(raw) as Branding, ...partial };
    localStorage.setItem("admin_brand", JSON.stringify(next));
  } catch {
    /* ignore */
  }
  if (next.accent) applyAccent(next.accent);
  else resetAccent();
  window.dispatchEvent(new CustomEvent("branding-updated", { detail: next }));
  return next;
}

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const [branding, setBranding] = useState<Branding>(DEFAULT_BRANDING);

  useEffect(() => {
    // Keshdan darhol chizish (indicator sakramasligi uchun)
    try {
      const raw = localStorage.getItem("admin_brand");
      if (raw) {
        const cached = JSON.parse(raw) as Branding;
        setBranding({ ...DEFAULT_BRANDING, ...cached });
        if (cached.accent) applyAccent(cached.accent);
      }
    } catch {
      /* ignore */
    }
    const load = () => {
      fetch("/api/branding", { cache: "no-store" })
        .then((r) => r.json())
        .then((data: Partial<Branding> & { ok?: boolean }) => {
          const next: Branding = {
            appName: (data.appName ?? "").trim().slice(0, 40) || "50gram",
            logo: data.logo ?? "",
            accent: data.accent ?? "",
            defaultTheme: data.defaultTheme === "light" ? "light" : "dark",
          };
          setBranding(next);
          try {
            localStorage.setItem("admin_brand", JSON.stringify(next));
          } catch {
            /* ignore */
          }
          if (next.accent) applyAccent(next.accent);
          else resetAccent();
        })
        .catch(() => undefined);
    };
    void load();
    window.addEventListener("branding-updated", load as EventListener);
    return () => window.removeEventListener("branding-updated", load as EventListener);
  }, []);

  const value = useMemo(() => branding, [branding]);
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

export function useBranding(): Branding {
  return useContext(BrandingContext);
}

/* ---------------- Mavzu (tungi/kunduzgi) ---------------- */

type ThemeCtx = { dark: boolean; toggle: () => void };
const ThemeContext = createContext<ThemeCtx>({ dark: true, toggle: () => undefined });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const branding = useBranding();
  const [dark, setDark] = useState<boolean>(true);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("admin_theme");
    } catch {
      saved = null;
    }
    const next = saved ? saved === "dark" : branding.defaultTheme !== "light";
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  }, [branding.defaultTheme]);

  const toggle = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("admin_theme", next ? "dark" : "light");
        document.documentElement.classList.toggle("dark", next);
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const value = useMemo<ThemeCtx>(() => ({ dark, toggle }), [dark, toggle]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeCtx {
  return useContext(ThemeContext);
}

/* ---------------- API fetch yordamchisi ---------------- */

export async function api<T extends object>(url: string, init?: RequestInit): Promise<T & { ok: boolean; xato?: string }> {
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  if (response.status === 401) {
    // Sessiya tugadi — login sahifasiga
    if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
    throw new Error("SESSION_EXPIRED");
  }
  return (await response.json()) as T & { ok: boolean; xato?: string };
}

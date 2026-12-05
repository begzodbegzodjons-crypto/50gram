"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { api } from "@/lib/client";

type Step = "phone" | "code" | "profile";

const CITIES = ["Toshkent", "Samarqand", "Buxoro", "Nukus", "Farg'ona", "Urganch", "Qarshi", "Termiz", "Andijon", "Navoiy", "Namangan", "Jizzax"];

export function AuthCard({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [phonePretty, setPhonePretty] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [suggested, setSuggested] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [city, setCity] = useState("Toshkent");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(300);
  const [resendIn, setResendIn] = useState(0);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const digits = useMemo(() => code.padEnd(6, " ").slice(0, 6).split(""), [code]);

  useEffect(() => {
    if (step !== "code") return;
    setLeft(300);
    setResendIn(30);
    const t = setInterval(() => {
      setLeft((v) => (v > 0 ? v - 1 : 0));
      setResendIn((v) => (v > 0 ? v - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [step, devCode]);

  const setDigit = (i: number, v: string) => {
    const clean = v.replace(/\D/g, "");
    if (!clean) {
      setCode((c) => c.slice(0, i) + c.slice(i + 1));
      boxes.current[Math.max(0, i - 1)]?.focus();
      return;
    }
    const next = (code.slice(0, i) + clean + code.slice(i + clean.length)).replace(/\s/g, "").slice(0, 6);
    setCode(next);
    const focusIdx = Math.min(5, i + clean.length);
    boxes.current[focusIdx]?.focus();
  };

  async function sendCode() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{
        phone: string; phonePretty: string; exists: boolean; channel: string;
        code: string; expiresInSec: number; hint: string;
      }>("/api/auth", { method: "POST", body: { action: "send_code", phone } });
      setPhonePretty(res.phonePretty);
      setDevCode(res.code);
      setCode("");
      setStep("code");
      setTimeout(() => boxes.current[0]?.focus(), 60);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kod yuborilmadi");
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (code.length < 6) return setError("6 xonali kodni to'liq kiriting");
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ status: string; token?: string; suggestedUsername?: string }>("/api/auth", {
        method: "POST",
        body: { action: "verify_code", phone, code },
      });
      if (res.status === "logged_in") {
        router.push("/app/chats");
        router.refresh();
        return;
      }
      setToken(res.token ?? "");
      setSuggested(res.suggestedUsername ?? "");
      setUsername(res.suggestedUsername ?? "");
      setStep("profile");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kod noto'g'ri");
      setCode("");
      boxes.current[0]?.focus();
    } finally {
      setBusy(false);
    }
  }

  async function register() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth", { method: "POST", body: { action: "register", phone, token, name, username, city } });
      router.push("/app/chats");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ro'yxatdan o'tish muvaffaqiyatsiz");
      setBusy(false);
    }
  }

  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <div className="card w-full max-w-md p-5 shadow-[var(--shadow)] sm:p-7">
      <Link href="/" className="mb-6 flex items-center gap-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-50gram.png" alt="50gram" width={44} height={44} className="h-11 w-11 rounded-[12px] object-cover" />
        <span className="font-display text-xl font-bold">
          gram<span style={{ color: "var(--accent)" }}>.</span>
        </span>
      </Link>

      {/* progress */}
      <div className="mb-5 flex items-center gap-2">
        {(["phone", "code", "profile"] as Step[]).map((s, i) => {
          const active = s === step;
          const done = ["phone", "code", "profile"].indexOf(step) > i;
          return (
            <div key={s} className="flex flex-1 items-center gap-2">
              <span
                className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold"
                style={{ background: done ? "var(--accent)" : active ? "color-mix(in srgb,var(--accent) 22%, transparent)" : "var(--surface-2)", color: done ? "var(--accent-ink)" : active ? "var(--accent)" : "var(--text-mute)" }}
              >
                {done ? <Icon name="check" size={12} /> : i + 1}
              </span>
              {i < 2 && <span className="h-0.5 flex-1 rounded-full" style={{ background: done ? "var(--accent)" : "var(--surface-3)" }} />}
            </div>
          );
        })}
      </div>

      {step === "phone" && (
        <>
          <h1 className="text-2xl font-bold">{mode === "register" ? "Ro'yxatdan o'tish" : "Kirish"}</h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--text-dim)" }}>
            Telefon raqamingizni kiriting — tasdiqlash kodi yuboriladi. Raqam allaqachon ro'yxatdan o'tgan bo'lsa, avtomatik kirasiz.
          </p>

          <div className="mt-6">
            <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
              <Icon name="phone" size={12} /> Telefon raqam
            </span>
            <div className="flex gap-2">
              <span className="grid h-[42px] shrink-0 place-items-center rounded-xl px-3 text-sm font-bold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                🇺🇿 +998
              </span>
              <input
                className="input flex-1 text-base tracking-wide"
                inputMode="tel"
                autoComplete="tel"
                placeholder="90 123 45 67"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s]/g, "").slice(0, 17))}
                onKeyDown={(e) => e.key === "Enter" && phone.replace(/\D/g, "").length >= 9 && sendCode()}
              />
            </div>
            <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-mute)" }}>
              Raqam faqat hisobingizni tiklash va kontaktlardan topish uchun ishlatiladi.
            </p>
          </div>

          {error && <ErrorNote text={error} />}

          <button className="btn btn-primary mt-5 w-full !py-3" disabled={busy || phone.replace(/\D/g, "").length < 9} onClick={sendCode}>
            {busy ? "Tayyorlanmoqda…" : "Tasdiqlash kodini olish"}
            {!busy && <Icon name="chevron" size={16} />}
          </button>
        </>
      )}

      {step === "code" && (
        <>
          <button onClick={() => setStep("phone")} className="btn btn-ghost mb-3 !px-2 !py-1 text-[12px]" style={{ color: "var(--text-dim)" }}>
            <Icon name="arrowLeft" size={14} /> Raqamni o'zgartirish
          </button>
          <h1 className="text-2xl font-bold">Kodni kiriting</h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--text-dim)" }}>
            <b style={{ color: "var(--text)" }}>{phonePretty}</b> raqami uchun 6 xonali tasdiqlash kodi ·{" "}
            <span className="font-semibold" style={{ color: "var(--accent)" }}>ilova ichida</span>
          </p>

          {/* ILOVA ICHIDAGI TASDIQLASH KODI — qizil, katta */}
          {devCode && (
            <div
              className="pop mt-5 overflow-hidden rounded-2xl border-2"
              style={{ borderColor: "#ff2d55", background: "linear-gradient(180deg, rgba(255,45,85,.12), rgba(255,45,85,.04))" }}
            >
              <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: "rgba(255,45,85,.3)" }}>
                <span className="grid h-6 w-6 place-items-center rounded-md" style={{ background: "#ff2d55", color: "#fff" }}>
                  <Icon name="send" size={12} />
                </span>
                <span className="min-w-0 flex-1 truncate text-[10.5px] font-bold uppercase leading-tight tracking-[0.08em]" style={{ color: "#ff2d55" }}>
                  50gram · tasdiqlash kodi
                </span>
                <span className="hidden shrink-0 text-[10px] min-[400px]:block" style={{ color: "var(--text-mute)" }}>ilova ichida</span>
              </div>
              <div className="px-3 py-4 text-center sm:px-4 sm:py-5">
                <p className="text-[11px] font-semibold" style={{ color: "var(--text-dim)" }}>Tasdiqlash kodi</p>
                <div
                  className="mt-1 flex w-full select-all items-center justify-center gap-[0.06em] font-display font-bold leading-none"
                  style={{ color: "#ff2d55", fontSize: "clamp(2rem, 12.5vw, 3.4rem)", textShadow: "0 0 34px rgba(255,45,85,.35)" }}
                  aria-label={`Tasdiqlash kodi ${devCode}`}
                >
                  {devCode.split("").map((d, i) => (
                    <span key={i} className="tabular-nums">{d}</span>
                  ))}
                </div>
                <p className="mt-2 text-[10.5px] leading-snug" style={{ color: "var(--text-mute)" }}>
                  SMS yuborilmaydi — kod shu yerda · {mm}:{ss} da bekor bo'ladi
                </p>
              </div>
            </div>
          )}

          <div className="mx-auto mt-5 flex w-full max-w-[320px] gap-1.5 px-0.5">
            {digits.map((d, i) => (
              <input
                key={i}
                ref={(el) => { boxes.current[i] = el; }}
                value={d.trim()}
                onChange={(e) => setDigit(i, e.target.value)}
                onPaste={(e) => {
                  e.preventDefault();
                  const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                  if (text) {
                    setCode(text);
                    boxes.current[Math.min(5, text.length)]?.focus();
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" && !code[i]) {
                    e.preventDefault();
                    setDigit(i - 1, "");
                  }
                  if (e.key === "Enter" && code.length === 6) verify();
                  if (e.key === "ArrowLeft" && i > 0) boxes.current[i - 1]?.focus();
                  if (e.key === "ArrowRight" && i < 5) boxes.current[i + 1]?.focus();
                }}
                inputMode="numeric"
                maxLength={6}
                aria-label={`${i + 1}-raqam`}
                className="h-12 min-w-0 flex-1 rounded-xl border text-center font-display text-xl font-bold outline-none transition-all focus:scale-[1.04] sm:h-14 sm:text-2xl"
                style={{
                  borderColor: d.trim() ? "var(--accent)" : "var(--border)",
                  background: "var(--surface-2)",
                  color: "var(--text)",
                  boxShadow: d.trim() ? "0 0 0 3px color-mix(in srgb,var(--accent) 16%, transparent)" : "none",
                }}
              />
            ))}
          </div>

          {error && <ErrorNote text={error} />}

          <button className="btn btn-primary mt-5 w-full !py-3" disabled={busy || code.length < 6} onClick={verify}>
            {busy ? "Tekshirilmoqda…" : "Tasdiqlash va davom etish"}
            {!busy && <Icon name="check" size={16} />}
          </button>

          <div className="mt-3 flex items-center justify-between text-[12px]">
            <span style={{ color: "var(--text-mute)" }}>Kod kelmadimi?</span>
            <button onClick={sendCode} disabled={busy || resendIn > 0} className="font-bold disabled:opacity-45" style={{ color: "var(--accent)" }}>
              {resendIn > 0 ? `${resendIn}s dan so'ng qayta` : "Qayta yuborish"}
            </button>
          </div>
        </>
      )}

      {step === "profile" && (
        <>
          <h1 className="text-2xl font-bold">Profilni to'ldiring</h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--text-dim)" }}>
            Raqam tasdiqlandi ✅ Endi ism va familiyangizni kiriting — kontaktlardagi do'stlaringiz sizni topadi.
          </p>

          <div className="mt-5 space-y-3.5">
            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
                <Icon name="users" size={12} /> Ism va familiya
              </span>
              <input className="input text-base" value={name} onChange={(e) => setName(e.target.value)} placeholder="Aziza Karimova" autoFocus />
            </label>

            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
                <Icon name="hash" size={12} /> Login (ixtiyoriy)
              </span>
              <div className="flex items-center gap-2">
                <span className="text-sm" style={{ color: "var(--text-mute)" }}>@</span>
                <input
                  className="input flex-1"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20))}
                  placeholder={suggested}
                />
              </div>
            </label>

            <div>
              <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
                <Icon name="map" size={12} /> Shahar
              </span>
              <div className="no-bar flex gap-1.5 overflow-x-auto pb-1">
                {CITIES.map((c) => (
                  <button
                    key={c}
                    onClick={() => setCity(c)}
                    className="shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors"
                    style={city === c ? { background: "var(--accent)", color: "var(--accent-ink)" } : { background: "var(--surface-2)", color: "var(--text-dim)" }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {error && <ErrorNote text={error} />}

          <button className="btn btn-primary mt-5 w-full !py-3" disabled={busy || name.trim().length < 3} onClick={register}>
            {busy ? "Yaratilmoqda…" : "Ro'yxatdan o'tish"}
            {!busy && <Icon name="sparkle" size={16} />}
          </button>
          <p className="mt-3 text-center text-[11px]" style={{ color: "var(--text-mute)" }}>
            {phonePretty} · tasdiqlangan raqam
          </p>
        </>
      )}
    </div>
  );
}

function ErrorNote({ text }: { text: string }) {
  return (
    <p className="mt-4 flex items-center gap-2 rounded-xl px-3 py-2.5 text-[13px]" style={{ background: "color-mix(in srgb,var(--danger) 14%, transparent)", color: "var(--danger)" }}>
      <Icon name="close" size={15} /> {text}
    </p>
  );
}

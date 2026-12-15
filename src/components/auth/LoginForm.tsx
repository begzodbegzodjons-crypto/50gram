"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, Loader2, Phone, RefreshCcw, ShieldCheck } from "lucide-react";
import { CodeCard } from "@/components/auth/CodeCard";

type LoginResponse = { ok?: boolean; xato?: string; token?: string; keyin?: string; ban?: { reason: string; expiresAt: string | null } | null };
type KodSorovResponse = { ok?: boolean; kod?: string; ticket?: string; ttl?: number; name?: string; xato?: string; topilmadi?: boolean };
type KodTasdiqlashResponse = { ok?: boolean; keyin?: string; token?: string; xato?: string; ban?: { reason: string; expiresAt: string | null } | null };

type Mode = "kod" | "parol";

function remember(token: string | undefined) {
  try {
    if (token) window.sessionStorage.setItem("gram50_token", token);
  } catch {
    /* sessionStorage bloklangan */
  }
}

function intoSuhbatlar(data: { token?: string; keyin?: string }, router: ReturnType<typeof useRouter>, startTransition: (fn: () => void) => void) {
  remember(data.token);
  const next = data.keyin ?? "/suhbatlar";
  startTransition(() => {
    router.push(data.token ? `${next}?s=${encodeURIComponent(data.token)}` : next);
    router.refresh();
  });
}

/* ------------------- TELEFON + KOD (asosiy kirish usuli) ------------------- */

function CodeLoginForm({ initialPhone = "" }: { initialPhone?: string }) {
  const router = useRouter();
  const [telefon, setTelefon] = useState(initialPhone);
  const [kod, setKod] = useState("");
  const [codeShown, setCodeShown] = useState("");
  const [ticket, setTicket] = useState("");
  const [seconds, setSeconds] = useState(600);
  const [step, setStep] = useState<"telefon" | "kod">("telefon");
  const [error, setError] = useState<string | null>(null);
  const [topilmadi, setTopilmadi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [pending, startTransition] = useTransition();
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === "kod") codeInputRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (step !== "kod") return;
    const timer = setInterval(() => setSeconds((value) => (value > 0 ? value - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [step]);

  async function requestCode(event?: React.FormEvent<HTMLFormElement>, isRetry = false) {
    event?.preventDefault();
    setError(null);
    setTopilmadi(false);
    setBusy(true);
    try {
      const response = await fetch("/api/kirish", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ step: "sorov", telefon }),
        credentials: "include",
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as KodSorovResponse;
      if (!response.ok || !data.ok || !data.kod || !data.ticket) {
        // CPU-limit (1102/503) yoki tarmoq uzilishi — bitta avtomatik qayta urinish
        if (!isRetry && (response.status >= 500 || !response.ok)) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return void requestCode(undefined, true);
        }
        setError(data.xato ?? "Kod olinmadi. Raqamni tekshiring.");
        if (data.topilmadi) setTopilmadi(true);
        return;
      }
      setCodeShown(data.kod);
      setTicket(data.ticket);
      setKod("");
      setSeconds(600);
      setStep("kod");
    } catch {
      if (!isRetry) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return void requestCode(undefined, true);
      }
      setError("Tarmoqda xatolik. Qayta urinib ko'ring.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(event: React.FormEvent<HTMLFormElement>, isRetry = false) {
    event.preventDefault();
    if (kod.trim().length < 6) {
      setError("6 raqamli kodni to'liq kiriting");
      return;
    }
    setError(null);
    setVerifying(true);
    try {
      const response = await fetch("/api/kirish", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ step: "tasdiqlash", ticket, kod: kod.trim() }),
        credentials: "include",
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as KodTasdiqlashResponse;
      if (!response.ok || !data.ok) {
        if (!isRetry && (response.status >= 500 || response.status === 0 || !response.ok)) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return void confirmCode(event, true);
        }
        setError(data.xato ?? "Tasdiqlanmadi. Qayta urinib ko'ring.");
        setVerifying(false);
        return;
      }
      intoSuhbatlar(data, router, startTransition);
    } catch {
      if (!isRetry) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return void confirmCode(event, true);
      }
      setError("Tarmoqda xatolik. Qayta urinib ko'ring.");
      setVerifying(false);
    }
  }

  if (step === "kod") {
    return (
      <div className="mt-4">
        <CodeCard code={codeShown} seconds={seconds} />
        <form onSubmit={confirmCode} className="mt-3 space-y-3">
          <div>
            <label className="label" htmlFor="kirish-kodi">Kodni kiriting (6 raqam)</label>
            <input
              id="kirish-kodi"
              ref={codeInputRef}
              className="input text-center"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              value={kod}
              onChange={(event) => setKod(event.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="••••••"
              style={{ fontSize: 22, letterSpacing: "0.3em", fontWeight: 700 }}
              required
            />
          </div>
          {error ? (
            <p className="rounded-lg px-2.5 py-1.5" style={{ background: "color-mix(in srgb, #ef4444 16%, transparent)", color: "#ff9b9b", fontSize: 12 }}>
              {error}
            </p>
          ) : null}
          <button type="submit" className="btn btn-primary w-full" style={{ height: 44 }} disabled={verifying || pending}>
            {verifying || pending ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
            {verifying || pending ? "Kirilmoqda…" : "Kod bilan kirish"}
          </button>
          <div className="flex items-center justify-between" style={{ fontSize: 11.5 }}>
            <button
              type="button"
              className="muted flex items-center gap-1"
              onClick={() => {
                setStep("telefon");
                setError(null);
              }}
            >
              <ArrowRight size={12} style={{ transform: "rotate(180deg)" }} /> Raqamni o&apos;zgartirish
            </button>
            <button
              type="button"
              className="accent flex items-center gap-1 font-semibold"
              onClick={() => void requestCode()}
              disabled={busy}
            >
              <RefreshCcw size={12} /> Yangi kod olish
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void requestCode(event)} className="mt-4 space-y-3">
      <div>
        <label className="label" htmlFor="kirish-telefon">Telefon raqam</label>
        <div className="relative">
          <Phone size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--muted)" }} />
          <input
            id="kirish-telefon"
            name="telefon"
            className="input pl-9"
            value={telefon}
            onChange={(event) => setTelefon(event.target.value)}
            placeholder="90 123 45 67"
            inputMode="tel"
            autoComplete="tel"
            required
          />
        </div>
      </div>
      {error ? (
        <div className="rounded-xl px-3 py-2.5" style={{ background: "color-mix(in srgb, #ef4444 16%, transparent)", fontSize: 12 }}>
          <p style={{ color: "#ff9b9b", lineHeight: 1.5 }}>{error}</p>
          {topilmadi ? (
            <button
              type="button"
              className="accent mt-1.5 flex items-center gap-1 font-semibold"
              onClick={() => router.push("/kirish?royxat=1")}
              style={{ fontSize: 12 }}
            >
              <ArrowRight size={12} /> Ro&apos;yxatdan o&apos;tish
            </button>
          ) : null}
        </div>
      ) : null}
      <button type="submit" className="btn btn-primary w-full" style={{ height: 44 }} disabled={busy || pending}>
        {busy || pending ? <Loader2 size={16} className="animate-spin" /> : null}
        {busy || pending ? "Kod tayyorlanmoqda…" : "Tasdiqlash kodini olish"}
      </button>
      <p className="muted" style={{ fontSize: 10.5, lineHeight: 1.6 }}>
        SMS pullik — tasdiqlash kodi to&apos;g&apos;ridan-to&apos;g&apos;ri ilovada <b style={{ color: "#ff6b6b" }}>qizil raqamlar</b> bilan ko&apos;rsatiladi.
      </p>
    </form>
  );
}

/* ------------------- PAROL BILAN KIRISH (eski hisoblar uchun) ------------------- */

function PasswordLoginForm() {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);
  const [ban, setBan] = useState<{ reason: string; expiresAt: string | null } | null>(null);
  const [appealText, setAppealText] = useState("");
  const [appealState, setAppealState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [appealError, setAppealError] = useState("");

  async function sendAppeal() {
    if (appealText.trim().length < 10) {
      setAppealError("Murojaat kamida 10 belgidan iborat bo'lishi kerak");
      return;
    }
    setAppealState("sending");
    setAppealError("");
    try {
      const response = await fetch("/api/apellyatsiya", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: appealText.trim() }),
        credentials: "include",
        cache: "no-store",
      });
      const data = (await response.json()) as { ok?: boolean; xato?: string };
      if (data.ok) {
        setAppealState("sent");
        setAppealText("");
      } else {
        setAppealState("error");
        setAppealError(data.xato ?? "Yuborilmadi");
      }
    } catch {
      setAppealState("error");
      setAppealError("Tarmoqda xatolik");
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const body = new URLSearchParams({ login, parol: password });
      const response = await fetch("/api/kirish", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body,
        credentials: "include",
        cache: "no-store",
      });
      const data = (await response.json()) as LoginResponse;
      if (!response.ok || !data.ok) {
        setError(data.xato ?? "Kirish amalga oshmadi");
        if (data.ban) setBan(data.ban);
        setSubmitting(false);
        return;
      }
      intoSuhbatlar(data, router, startTransition);
    } catch {
      setError("Tarmoqda xatolik. Qayta urinib ko'ring.");
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 space-y-3">
      <div>
        <label className="label" htmlFor="login">Login yoki telefon</label>
        <input
          id="login"
          name="login"
          className="input"
          value={login}
          onChange={(event) => setLogin(event.target.value)}
          placeholder="login yoki +998 90 123 45 67"
          autoComplete="username"
          required
        />
      </div>
      <div>
        <label className="label" htmlFor="parol">Parol</label>
        <div className="relative">
          <KeyRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--muted)" }} />
          <input
            id="parol"
            name="parol"
            type="password"
            className="input pl-9"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••"
            autoComplete="current-password"
            required
          />
        </div>
      </div>
      {error ? (
        <p className="rounded-lg px-2.5 py-1.5" style={{ background: "color-mix(in srgb, #ef4444 16%, transparent)", color: "#ff9b9b", fontSize: 12 }}>
          {error}
        </p>
      ) : null}
      {ban ? (
        <div className="rounded-xl px-3 py-3" style={{ background: "color-mix(in srgb, #ef4444 12%, transparent)", border: "1px solid color-mix(in srgb, #ef4444 30%, transparent)" }}>
          <p style={{ color: "#ff9b9b", fontSize: 12.5, fontWeight: 600 }}>Hisobingiz bloklangan</p>
          <p style={{ color: "#ff9b9b", fontSize: 11.5, marginTop: 4 }}>
            Sabab: {ban.reason || "ko'rsatilmagan"}
            {ban.expiresAt ? ` · ${new Date(ban.expiresAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })} gacha` : " · doimiy"}
          </p>
          {appealState !== "sent" ? (
            <div className="mt-2">
              <textarea
                value={appealText}
                onChange={(event) => setAppealText(event.target.value)}
                rows={3}
                placeholder="Apellyatsiya: nima uchun blokni olib tashlash kerakligini yozing (kamida 10 belgi)"
                style={{ width: "100%", fontSize: 12, borderRadius: 10, padding: 8, background: "rgba(0,0,0,.25)", color: "#fff", border: "1px solid rgba(255,255,255,.14)" }}
              />
              <button
                type="button"
                onClick={() => void sendAppeal()}
                disabled={appealState === "sending"}
                style={{ marginTop: 6, fontSize: 12, fontWeight: 600, background: "var(--accent)", color: "#fff", borderRadius: 10, padding: "8px 14px", opacity: appealState === "sending" ? 0.6 : 1 }}
              >
                {appealState === "sending" ? "Yuborilmoqda…" : "Apellyatsiya yuborish"}
              </button>
              {appealError ? <p style={{ color: "#ff9b9b", fontSize: 11, marginTop: 4 }}>{appealError}</p> : null}
            </div>
          ) : (
            <p style={{ color: "#86efac", fontSize: 12, marginTop: 8 }}>Apellyatsiya yuborildi — administrator javobini kuting</p>
          )}
        </div>
      ) : null}
      <button type="submit" className="btn btn-primary w-full" style={{ height: 44 }} disabled={submitting || pending}>
        {submitting || pending ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
        {submitting || pending ? "Kirilmoqda…" : "Kirish"}
      </button>
    </form>
  );
}

/* ------------------- UMUMIY FORMA: rejim tanlash ------------------- */

export function LoginForm({ initialPhone = "", initialMode = "kod" }: { initialPhone?: string; initialMode?: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);

  return (
    <div>
      <div className="flex rounded-xl p-1" style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
        <button
          type="button"
          onClick={() => setMode("kod")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 ${mode === "kod" ? "font-semibold" : "muted"}`}
          style={{ fontSize: 12.5, background: mode === "kod" ? "var(--panel)" : "transparent", boxShadow: mode === "kod" ? "var(--shadow)" : "none" }}
        >
          <ShieldCheck size={13} /> Telefon + kod
        </button>
        <button
          type="button"
          onClick={() => setMode("parol")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 ${mode === "parol" ? "font-semibold" : "muted"}`}
          style={{ fontSize: 12.5, background: mode === "parol" ? "var(--panel)" : "transparent", boxShadow: mode === "parol" ? "var(--shadow)" : "none" }}
        >
          <KeyRound size={13} /> Parol bilan
        </button>
      </div>

      {mode === "kod" ? <CodeLoginForm key={`kod-${initialPhone}`} initialPhone={initialPhone} /> : <PasswordLoginForm />}
    </div>
  );
}

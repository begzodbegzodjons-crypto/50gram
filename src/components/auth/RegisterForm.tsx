"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, MessageSquareCheck, RefreshCcw, ShieldCheck } from "lucide-react";

type Step = "forma" | "kod";

type SorovResponse = { ok?: boolean; kod?: string; ticket?: string; ttl?: number; xato?: string };
type TasdiqlashResponse = { ok?: boolean; keyin?: string; token?: string; xato?: string };

function remember(token: string | undefined) {
  try {
    if (token) window.sessionStorage.setItem("gram50_token", token);
  } catch {
    /* sessionStorage bloklangan */
  }
}

/** Tasdiqlash kodi — katta qizil raqamlar (SMS o'rnida ilova ichida ko'rsatiladi). */
function CodeCard({ code, seconds }: { code: string; seconds: number }) {
  return (
    <div
      className="rounded-2xl px-4 py-4 text-center"
      style={{
        background: "color-mix(in srgb, #ef4444 12%, var(--panel))",
        border: "1.5px solid color-mix(in srgb, #ef4444 45%, transparent)",
      }}
    >
      <div className="flex items-center justify-center gap-1.5" style={{ color: "#ff6b6b", fontSize: 11.5, fontWeight: 600 }}>
        <MessageSquareCheck size={13} /> TASDIQLASH KODI
      </div>
      <div
        className="mt-2 font-display"
        style={{
          fontSize: 40,
          fontWeight: 800,
          letterSpacing: "0.22em",
          color: "#ff2e2e",
          textShadow: "0 2px 14px rgba(239,68,68,.35)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {code.split("").join(" ")}
      </div>
      <div className="muted" style={{ fontSize: 10.5 }}>
        Bu kodni quyidagi maydoncha kiriting · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} qoldi
      </div>
    </div>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("forma");
  const [ism, setIsm] = useState("");
  const [login, setLogin] = useState("");
  const [telefon, setTelefon] = useState("");
  const [parol, setParol] = useState("");
  const [kod, setKod] = useState("");
  const [codeShown, setCodeShown] = useState("");
  const [ticket, setTicket] = useState("");
  const [seconds, setSeconds] = useState(600);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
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
    setBusy(true);
    try {
      const response = await fetch("/api/royxat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ step: "sorov", ism, login, telefon, parol }),
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as SorovResponse;
      if (!response.ok || !data.ok || !data.kod || !data.ticket) {
        // Cloudflare CPU-limit (1102/503) yoki TiDB to'satdan throttling — bitta avtomatik qayta urinish
        if (!isRetry && (response.status >= 500 || !response.ok)) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return void requestCode(undefined, true);
        }
        setError(data.xato ?? "Kod olinmadi. Ma'lumotlarni tekshiring.");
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
      const response = await fetch("/api/royxat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ step: "tasdiqlash", ticket, kod: kod.trim() }),
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as TasdiqlashResponse;
      if (!response.ok || !data.ok) {
        // Cloudflare bepul reja CPU-limiti (1102) yoki tarmoq to'satdan uzilsa —
        // bitta AVTOMATIK qayta urinish: xato ko'rsatishdan oldin yana so'raymiz.
        if (!isRetry && (response.status >= 500 || response.status === 0 || !response.ok)) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return void confirmCode(event, true);
        }
        setError(data.xato ?? "Tasdiqlanmadi. Qayta urinib ko'ring.");
        setVerifying(false);
        return;
      }
      remember(data.token);
      const next = data.keyin ?? "/suhbatlar";
      router.push(data.token ? `${next}?s=${encodeURIComponent(data.token)}` : next);
      // Birinchi renderda faqat ish maydoni yaratiladi (CPU-limit) — 1.2s dan
      // keyin yana refresh: suhbatlar to'liq ro'yxati yuklanadi.
      router.refresh();
      window.setTimeout(() => router.refresh(), 1200);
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
            <label className="label" htmlFor="tasdiqlash-kodi">Kodni kiriting (6 raqam)</label>
            <input
              id="tasdiqlash-kodi"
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
          <button type="submit" className="btn btn-primary w-full" style={{ height: 44 }} disabled={verifying}>
            {verifying ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
            {verifying ? "Tasdiqlanmoqda…" : "Tasdiqlash va kirish"}
          </button>
          <div className="flex items-center justify-between" style={{ fontSize: 11.5 }}>
            <button
              type="button"
              className="muted flex items-center gap-1"
              onClick={() => {
                setStep("forma");
                setError(null);
              }}
            >
              <ArrowRight size={12} style={{ transform: "rotate(180deg)" }} /> Ma&apos;lumotlarga qaytish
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
        <label className="label" htmlFor="ism">Ism va familiya</label>
        <input id="ism" name="ism" className="input" value={ism} onChange={(event) => setIsm(event.target.value)} placeholder="Aziza Rahimova" minLength={2} required />
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="label" htmlFor="yangi-login">Login</label>
          <input id="yangi-login" name="login" className="input" value={login} onChange={(event) => setLogin(event.target.value)} placeholder="aziza" pattern="[a-zA-Z0-9_]+" minLength={3} required />
        </div>
        <div>
          <label className="label" htmlFor="telefon">Telefon</label>
          <input id="telefon" name="telefon" className="input" value={telefon} onChange={(event) => setTelefon(event.target.value)} placeholder="901234567" inputMode="tel" required />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="yangi-parol">Parol</label>
        <input id="yangi-parol" name="parol" type="password" className="input" value={parol} onChange={(event) => setParol(event.target.value)} placeholder="Kamida 4 belgi" minLength={4} required />
      </div>
      {error ? (
        <p className="rounded-lg px-2.5 py-1.5" style={{ background: "color-mix(in srgb, #ef4444 16%, transparent)", color: "#ff9b9b", fontSize: 12 }}>
          {error}
        </p>
      ) : null}
      <button type="submit" className="btn btn-primary w-full" style={{ height: 44 }} disabled={busy}>
        {busy ? <Loader2 size={16} className="animate-spin" /> : null}
        {busy ? "Kod tayyorlanmoqda…" : "Tasdiqlash kodini olish"}
      </button>
      <p className="muted" style={{ fontSize: 10.5, lineHeight: 1.6 }}>
        SMS hozircha ishlatilmaydi (pullik xizmat) — tasdiqlash kodi to&apos;g&apos;ridan-to&apos;g&apos;ri ilovada qizil raqamlar bilan ko&apos;rsatiladi. Hisob yaratish orqali 50gram shartlariga rozilik bildirasiz.
      </p>
    </form>
  );
}

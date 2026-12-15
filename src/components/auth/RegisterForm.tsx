"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, Loader2, RefreshCcw, ShieldCheck } from "lucide-react";
import { CodeCard } from "@/components/auth/CodeCard";

type Step = "forma" | "kod";

type SorovResponse = { ok?: boolean; kod?: string; ticket?: string; ttl?: number; xato?: string; telefonBand?: boolean };
type TasdiqlashResponse = { ok?: boolean; keyin?: string; token?: string; xato?: string };

function remember(token: string | undefined) {
  try {
    if (token) window.sessionStorage.setItem("gram50_token", token);
  } catch {
    /* sessionStorage bloklangan */
  }
}

/**
 * Ro'yxatdan o'tish — FAQAT: ism familiya + telefon raqami.
 *  1-qadam: ma'lumotlar → server kod generatsiya qiladi, kod ILOVA ICHIDA
 *           qizil raqamlar bilan ko'rsatiladi (SMS pullik)
 *  2-qadam: kod tasdiqlanadi → hisob yaratiladi va suhbatlarga o'tiladi
 * Login avtomatik (u<telefon>), parol berilmaydi — kirish telefon + kod bilan.
 */
export function RegisterForm() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("forma");
  const [ism, setIsm] = useState("");
  const [telefon, setTelefon] = useState("");
  const [kod, setKod] = useState("");
  const [codeShown, setCodeShown] = useState("");
  const [ticket, setTicket] = useState("");
  const [seconds, setSeconds] = useState(600);
  const [error, setError] = useState<string | null>(null);
  const [telefonBand, setTelefonBand] = useState(false);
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
    setTelefonBand(false);
    setBusy(true);
    try {
      const response = await fetch("/api/royxat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ step: "sorov", ism, telefon }),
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
        if (data.telefonBand) setTelefonBand(true);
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
      <div>
        <label className="label" htmlFor="telefon">Telefon raqam</label>
        <div className="relative">
          <KeyRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--muted)" }} />
          <input
            id="telefon"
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
          {telefonBand ? (
            <button
              type="button"
              className="accent mt-1.5 flex items-center gap-1 font-semibold"
              onClick={() => router.push(`/kirish?kod=1&telefon=${encodeURIComponent(telefon.replace(/\D/g, ""))}`)}
              style={{ fontSize: 12 }}
            >
              <KeyRound size={12} /> Kod bilan kirishga o&apos;tish
            </button>
          ) : null}
        </div>
      ) : null}
      <button type="submit" className="btn btn-primary w-full" style={{ height: 44 }} disabled={busy}>
        {busy ? <Loader2 size={16} className="animate-spin" /> : null}
        {busy ? "Kod tayyorlanmoqda…" : "Tasdiqlash kodini olish"}
      </button>
      <p className="muted" style={{ fontSize: 10.5, lineHeight: 1.6 }}>
        SMS hozircha ishlatilmaydi (pullik xizmat) — tasdiqlash kodi to&apos;g&apos;ridan-to&apos;g&apos;ri ilovada <b style={{ color: "#ff6b6b" }}>qizil raqamlar</b> bilan ko&apos;rsatiladi. Keyingi kirishlar ham telefon + kod bilan bo&apos;ladi. Hisob yaratish orqali 50gram shartlariga rozilik bildirasiz.
      </p>
    </form>
  );
}

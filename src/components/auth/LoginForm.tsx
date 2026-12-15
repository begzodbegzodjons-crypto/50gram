"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, Loader2 } from "lucide-react";

type LoginResponse = { ok?: boolean; xato?: string; token?: string; keyin?: string; ban?: { reason: string; expiresAt: string | null } | null };

function remember(token: string | undefined) {
  try {
    if (token) window.sessionStorage.setItem("gram50_token", token);
  } catch {
    /* sessionStorage bloklangan */
  }
}

export function LoginForm() {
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
      remember(data.token);
      const next = data.keyin ?? "/suhbatlar";
      startTransition(() => {
        router.push(data.token ? `${next}?s=${encodeURIComponent(data.token)}` : next);
        router.refresh();
      });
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
          <p style={{ color: "#ff9b9b", fontSize: 12.5, fontWeight: 600 }}>🚫 Hisobingiz bloklangan</p>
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
            <p style={{ color: "#86efac", fontSize: 12, marginTop: 8 }}>✓ Apellyatsiya yuborildi — administrator javobini kuting</p>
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

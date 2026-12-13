"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, Loader2, Zap } from "lucide-react";
import { Avatar } from "@/components/Avatar";

type DemoAccount = {
  id: number;
  username: string;
  name: string;
  emoji: string;
  avatarColor: string;
  verified: boolean;
};

type LoginResponse = { ok?: boolean; xato?: string; token?: string; keyin?: string; ban?: { reason: string; expiresAt: string | null } | null };

function remember(token: string | undefined) {
  try {
    if (token) window.sessionStorage.setItem("gram50_token", token);
  } catch {
    /* sessionStorage bloklangan */
  }
}

export function DemoLoginButton({
  label = "Demo hisobga bir bosishda kirish",
  heroName = "ismoil",
  heroLogin,
}: {
  label?: string;
  /** Ekranda ko'rinadigan ism */
  heroName?: string;
  /** demo-kirish'ga yuboriladigan login (username) */
  heroLogin?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enter(login = "ismoil") {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/demo-kirish?login=${encodeURIComponent(login)}&format=json`, {
        headers: { Accept: "application/json" },
        credentials: "include",
        cache: "no-store",
      });
      const data = (await response.json()) as LoginResponse;
      if (!response.ok || !data.ok) {
        setError(data.xato ?? "Demo hisobga kirib bo'lmadi");
        setLoading(false);
        return;
      }
      remember(data.token);
      const next = data.keyin ?? "/suhbatlar";
      router.push(data.token ? `${next}?s=${encodeURIComponent(data.token)}` : next);
      router.refresh();
    } catch {
      setError("Tarmoqda xatolik. Qayta urinib ko'ring.");
      setLoading(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void enter(heroLogin ?? heroName)}
        disabled={loading}
        className="flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-transform hover:-translate-y-0.5 disabled:opacity-70"
        style={{
          background: "linear-gradient(120deg, var(--accent), var(--accent-2))",
          color: "#fff",
          boxShadow: "0 14px 32px color-mix(in srgb, var(--accent) 32%, transparent)",
        }}
      >
        <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: "rgba(255,255,255,.18)" }}>
          {loading ? <Loader2 size={19} className="animate-spin" /> : <Zap size={19} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold" style={{ fontSize: 13.5 }}>
            {loading ? "Kirilmoqda…" : label}
          </span>
          <span className="block" style={{ fontSize: 11, opacity: 0.86 }}>
            {heroName} · barcha suhbatlar, efir va qo&apos;ng&apos;iroqlar bilan
          </span>
        </span>
        <ArrowRight size={17} />
      </button>
      {error ? (
        <p className="mt-2 rounded-lg px-2.5 py-1.5" style={{ background: "color-mix(in srgb, #ef4444 16%, transparent)", color: "#ff9b9b", fontSize: 11.5 }}>
          {error} — pastdagi ro&apos;yxatdan hisob tanlab ko&apos;ring.
        </p>
      ) : null}
    </div>
  );
}

export function DemoAccountList({ accounts }: { accounts: DemoAccount[] }) {
  const router = useRouter();
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function enter(username: string, id: number) {
    setPending(id);
    setError(null);
    try {
      const response = await fetch(`/api/demo-kirish?login=${encodeURIComponent(username)}&format=json`, {
        headers: { Accept: "application/json" },
        credentials: "include",
        cache: "no-store",
      });
      const data = (await response.json()) as LoginResponse;
      if (!response.ok || !data.ok) {
        setError(data.xato ?? "Kirib bo'lmadi");
        setPending(null);
        return;
      }
      remember(data.token);
      const next = data.keyin ?? "/suhbatlar";
      router.push(data.token ? `${next}?s=${encodeURIComponent(data.token)}` : next);
      router.refresh();
    } catch {
      setError("Tarmoqda xatolik");
      setPending(null);
    }
  }

  return (
    <div className="space-y-1.5">
      {accounts.map((account) => (
        <button
          key={account.id}
          type="button"
          onClick={() => void enter(account.username, account.id)}
          disabled={pending !== null}
          className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-[var(--hover)] disabled:opacity-60"
          style={{ border: "1px solid var(--border)", background: "var(--panel-2)" }}
        >
          <Avatar emoji={account.emoji} color={account.avatarColor} size={32} label={account.name} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 truncate font-semibold" style={{ fontSize: 12.5 }}>
              {account.name}
            </span>
            <span className="muted block truncate" style={{ fontSize: 10.5 }}>@{account.username}</span>
          </span>
          {pending === account.id ? (
            <Loader2 size={14} className="animate-spin" style={{ color: "var(--accent)" }} />
          ) : (
            <span className="accent shrink-0" style={{ fontSize: 11 }}>Kirish →</span>
          )}
        </button>
      ))}
      {error ? <p style={{ color: "#ff9b9b", fontSize: 11.5 }}>{error}</p> : null}
    </div>
  );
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
          placeholder="ismoil yoki +998 90 123 45 67"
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

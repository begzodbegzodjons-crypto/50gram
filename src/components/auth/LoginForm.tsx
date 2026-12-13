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

type LoginResponse = { ok?: boolean; xato?: string; token?: string; keyin?: string };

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
      <button type="submit" className="btn btn-primary w-full" style={{ height: 44 }} disabled={submitting || pending}>
        {submitting || pending ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
        {submitting || pending ? "Kirilmoqda…" : "Kirish"}
      </button>
    </form>
  );
}

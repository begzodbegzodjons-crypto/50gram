"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { api, BrandingProvider, LangProvider, ThemeProvider, useBranding, useLang } from "@/components/providers";
import { LangSwitcher, ThemeToggle } from "@/components/kit";
import { Btn, Field } from "@/components/ui";

function LoginInner() {
  const { t } = useLang();
  const branding = useBranding();
  const router = useRouter();
  const [step, setStep] = useState<"creds" | "2fa">("creds");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [tmp, setTmp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const mapError = (code: string): string => {
    if (code === "WRONG") return t("login_wrong");
    if (code === "RATE_LIMIT") return t("login_rate_limit");
    if (code === "SERVER") return t("login_server");
    return t("err_network");
  };

  const submitCreds = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ twoFactor?: boolean; tmp?: string }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ phone, password }),
      });
      if (data.ok && data.twoFactor && data.tmp) {
        setTmp(data.tmp);
        setStep("2fa");
      } else {
        setError(mapError(data.xato ?? ""));
      }
    } catch {
      setError(t("err_network"));
    } finally {
      setBusy(false);
    }
  };

  const submit2fa = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ ok?: boolean }>("/api/auth/2fa", {
        method: "POST",
        body: JSON.stringify({ tmp, code }),
      });
      if (data.ok) {
        router.push("/");
        router.refresh();
      } else {
        setError(mapError(data.xato ?? ""));
      }
    } catch {
      setError(t("err_network"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-brand-50 to-slate-100 p-4 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={branding.logo || "/logo.png"} alt={branding.appName} width={44} height={44} className="rounded-2xl shadow" />
            <div>
              <p className="text-lg font-bold">{branding.appName}</p>
              <p className="text-xs text-slate-400">{t("login_subtitle")}</p>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
          {step === "creds" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitCreds();
              }}
              className="space-y-4"
            >
              <Field label={t("login_phone")}>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998 90 123 45 67" inputMode="tel" autoFocus />
              </Field>
              <Field label={t("login_password")}>
                <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" />
              </Field>
              {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">{error}</p> : null}
              <Btn type="submit" disabled={busy || !phone || !password} className="w-full">
                {busy ? t("loading") : t("login_btn")}
              </Btn>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit2fa();
              }}
              className="space-y-4"
            >
              <div className="flex items-center gap-2 text-brand-600 dark:text-brand-300">
                <ShieldCheck size={18} />
                <p className="text-sm font-semibold">{t("login_2fa_title")}</p>
              </div>
              <p className="text-xs text-slate-400">{t("login_2fa_hint")}</p>
              <Field label={t("login_code")}>
                <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" inputMode="numeric" maxLength={6} autoFocus className="text-center text-lg tracking-[0.4em]" />
              </Field>
              {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">{error}</p> : null}
              <Btn type="submit" disabled={busy || code.length !== 6} className="w-full">
                {busy ? t("loading") : t("login_verify")}
              </Btn>
              <button
                type="button"
                onClick={() => {
                  setStep("creds");
                  setCode("");
                  setError("");
                }}
                className="w-full text-center text-xs text-slate-400 hover:underline"
              >
                ← {t("login_back")}
              </button>
            </form>
          )}
        </div>
        <div className="mt-5 flex items-center justify-center gap-2">
          <LangSwitcher />
          <ThemeToggle />
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <BrandingProvider>
      <ThemeProvider>
        <LangProvider>
          <LoginInner />
        </LangProvider>
      </ThemeProvider>
    </BrandingProvider>
  );
}

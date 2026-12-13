"use client";

import { useState } from "react";
import { Btn } from "@/components/ui";
import { api, useLang, useTheme } from "@/components/providers";
import { LANGS, type Lang } from "@/lib/i18n";

/** Til almashtirgich (uz/ru/en). */
export function LangSwitcher() {
  const { lang, setLang } = useLang();
  const labels: Record<Lang, string> = { uz: "UZ", ru: "RU", en: "EN" };
  return (
    <div className="flex overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
      {LANGS.map((l) => (
        <button
          key={l}
          onClick={() => setLang(l)}
          className={`px-2 py-1 text-xs font-semibold transition ${lang === l ? "bg-brand-600 text-white" : "bg-transparent text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"}`}
        >
          {labels[l]}
        </button>
      ))}
    </div>
  );
}

/** Tungi/kunduzgi rejim tugmasi. */
export function ThemeToggle() {
  const { dark, toggle } = useTheme();
  const { t } = useLang();
  return (
    <button
      onClick={toggle}
      title={dark ? t("theme_light") : t("theme_dark")}
      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm transition hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
      aria-label={t("theme")}
    >
      {dark ? "🌙" : "☀️"}
    </button>
  );
}

/** Tasdiqlash oynasi (o'chirish kabi xavfli amallar uchun). */
export function ConfirmDialog({ open, title, text, danger, onConfirm, onCancel }: { open: boolean; title: string; text: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold">{title}</h3>
        <p className="mt-2 whitespace-pre-line text-sm text-slate-500 dark:text-slate-400">{text}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Btn tone="slate" onClick={onCancel}>
            Bekor
          </Btn>
          <Btn tone={danger ? "red" : "brand"} onClick={onConfirm}>
            Tasdiqlash
          </Btn>
        </div>
      </div>
    </div>
  );
}

/** Sabab kiritish oynasi (ogohlantirish/blok kabi amallar uchun). */
export function ReasonDialog({ open, title, action, onSubmit, onCancel }: { open: boolean; title: string; action: string; onSubmit: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold">{title}</h3>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          autoFocus
          className="mt-3 w-full resize-none"
          placeholder="Sabab..."
        />
        <div className="mt-3 flex justify-end gap-2">
          <Btn tone="slate" onClick={onCancel}>
            Bekor
          </Btn>
          <Btn
            onClick={() => {
              onSubmit(reason.trim());
              setReason("");
            }}
          >
            {action}
          </Btn>
        </div>
      </div>
    </div>
  );
}

/** Xatolik/muvaffaqiyat toast xabari. */
export function Toast({ message, tone }: { message: string; tone: "ok" | "err" }) {
  if (!message) return null;
  return (
    <div
      className={`fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg ${
        tone === "ok" ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"
      }`}
      role="status"
    >
      {message}
    </div>
  );
}

/** Umumiy amal yuboruvchi: API'ga POST + toast. */
export function useAction() {
  const [toast, setToast] = useState<{ message: string; tone: "ok" | "err" }>({ message: "", tone: "ok" });
  const [busy, setBusy] = useState(false);
  const { t } = useLang();

  const run = async (url: string, body: object, okMessage?: string, method: string = "POST"): Promise<boolean> => {
    setBusy(true);
    try {
      const result = await api<{ done?: boolean }>(url, { method, body: JSON.stringify(body) });
      if (result.ok) {
        setToast({ message: okMessage ?? t("act_done"), tone: "ok" });
        return true;
      }
      const mapped = result.xato === "REASON_REQUIRED" ? t("act_reason_required") : result.xato;
      setToast({ message: `${t("error")}: ${mapped}`, tone: "err" });
      return false;
    } catch (error) {
      setToast({ message: `${t("error")}: ${(error as Error).message === "SESSION_EXPIRED" ? t("err_session_expired") : t("err_network")}`, tone: "err" });
      return false;
    } finally {
      setBusy(false);
      setTimeout(() => setToast({ message: "", tone: "ok" }), 3500);
    }
  };

  return { run, busy, toast, setToast };
}

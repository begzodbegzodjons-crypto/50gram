"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, setCachedBranding, useLang } from "@/components/providers";
import { Btn, Card, CardTitle, Field, Spinner, Toggle } from "@/components/ui";
import { Toast, useAction } from "@/components/kit";

type SettingsMap = Record<string, string>;

const ACCENT_PRESETS: Array<{ hex: string; key: string }> = [
  { hex: "#1a7cff", key: "brand_accent_blue" },
  { hex: "#10b981", key: "brand_accent_green" },
  { hex: "#8b5cf6", key: "brand_accent_violet" },
  { hex: "#f43f5e", key: "brand_accent_rose" },
  { hex: "#f59e0b", key: "brand_accent_amber" },
  { hex: "#06b6d4", key: "brand_accent_cyan" },
  { hex: "#ec4899", key: "brand_accent_pink" },
  { hex: "#64748b", key: "brand_accent_slate" },
];

export default function SettingsPage() {
  const { t } = useLang();
  const [settings, setSettings] = useState<SettingsMap | null>(null);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const { run, toast } = useAction();

  const load = useCallback(async () => {
    try {
      const data = await api<{ settings: SettingsMap }>("/api/settings");
      if (data.ok) setSettings(data.settings);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (key: string, value: string) => setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
  const bool = (key: string) => (settings?.[key] ?? "0") === "1";

  const save = async () => {
    if (!settings) return;
    setBusy(true);
    const done = await run("/api/settings", { settings }, t("settings_saved"), "PUT");
    setBusy(false);
    if (done) {
      // Brend o'zgarishlarini darhol qo'llash (sidebar/login/accent)
      setCachedBranding({
        appName: (settings.brand_app_name ?? "").trim() || "50gram",
        logo: settings.brand_logo ?? "",
        accent: settings.panel_accent ?? "",
        defaultTheme: settings.panel_default_theme === "light" ? "light" : "dark",
      });
      await load();
    }
  };

  const pickLogo = async (file: File) => {
    setLogoError("");
    setLogoBusy(true);
    try {
      const dataUrl = await resizeLogo(file);
      set("brand_logo", dataUrl);
    } catch {
      setLogoError(t("brand_logo_error"));
    } finally {
      setLogoBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (!settings) return <Spinner label={t("loading")} />;

  const currentAccent = settings.panel_accent ?? "";

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">{t("settings_title")}</h1>
        <Btn onClick={save} disabled={busy}>
          {busy ? t("loading") : t("save")}
        </Btn>
      </div>

      <Card>
        <CardTitle>{t("brand_title")}</CardTitle>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <Field label={t("brand_app_name")} hint={t("brand_app_name_hint")}>
            <input value={settings.brand_app_name ?? ""} onChange={(e) => set("brand_app_name", e.target.value)} maxLength={40} className="w-full" />
          </Field>
          <Field label={t("brand_admin_name")} hint={t("brand_admin_name_hint")}>
            <input value={settings.brand_admin_name ?? ""} onChange={(e) => set("brand_admin_name", e.target.value)} maxLength={40} className="w-full" />
          </Field>
        </div>

        {/* Asosiy rang */}
        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">{t("brand_accent")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => set("panel_accent", "")}
              title={t("brand_accent_default")}
              className={`h-9 w-9 rounded-full border-2 text-[10px] font-bold ${currentAccent === "" ? "border-brand-600 ring-2 ring-brand-500/40" : "border-slate-200 dark:border-slate-700"}`}
              style={{ background: "linear-gradient(135deg, #1a7cff 0%, #005cf0 100%)" }}
            >
              ★
            </button>
            {ACCENT_PRESETS.map((preset) => (
              <button
                key={preset.hex}
                type="button"
                onClick={() => set("panel_accent", preset.hex)}
                title={t(preset.key)}
                className={`h-9 w-9 rounded-full border-2 ${currentAccent === preset.hex ? "border-brand-600 ring-2 ring-brand-500/40" : "border-transparent"}`}
                style={{ background: preset.hex }}
              />
            ))}
            <input
              value={currentAccent}
              onChange={(e) => set("panel_accent", e.target.value.trim())}
              placeholder="#3b82f6"
              className="w-28 font-mono text-xs"
              aria-label={t("brand_accent")}
            />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="h-6 w-6 rounded-md" style={{ background: currentAccent || "#1a7cff" }} />
            <span className="text-xs text-slate-400">{t("brand_accent_live")}</span>
          </div>
        </div>

        {/* Standart mavzu */}
        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">{t("brand_theme_default")}</p>
          <div className="flex gap-1">
            <Btn size="sm" tone={(settings.panel_default_theme ?? "dark") === "dark" ? "brand" : "slate"} onClick={() => set("panel_default_theme", "dark")}>
              🌙 {t("theme_dark")}
            </Btn>
            <Btn size="sm" tone={(settings.panel_default_theme ?? "dark") === "light" ? "brand" : "slate"} onClick={() => set("panel_default_theme", "light")}>
              ☀️ {t("theme_light")}
            </Btn>
          </div>
        </div>

        {/* Logotip */}
        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">{t("brand_logo")}</p>
          <div className="flex flex-wrap items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={settings.brand_logo || "/logo.png"}
              alt={t("brand_logo")}
              width={56}
              height={56}
              className="h-14 w-14 rounded-2xl border border-slate-200 object-cover dark:border-slate-700"
            />
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <Btn size="sm" tone="slate" onClick={() => fileRef.current?.click()} disabled={logoBusy}>
                  {logoBusy ? t("loading") : t("brand_logo_upload")}
                </Btn>
                {settings.brand_logo ? (
                  <Btn size="sm" tone="red" onClick={() => set("brand_logo", "")}>
                    {t("brand_logo_reset")}
                  </Btn>
                ) : null}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void pickLogo(file);
                }}
              />
              <p className="text-xs text-slate-400">{logoError || t("brand_logo_hint")}</p>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("settings_app_version")}</CardTitle>
        <div className="grid gap-3 p-4 sm:grid-cols-3">
          <Field label={t("settings_latest_version")}>
            <input value={settings.app_latest_version ?? ""} onChange={(e) => set("app_latest_version", e.target.value)} className="w-full font-mono" />
          </Field>
          <Field label={t("settings_min_version")}>
            <input value={settings.app_min_version ?? ""} onChange={(e) => set("app_min_version", e.target.value)} className="w-full font-mono" />
          </Field>
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{t("settings_force_update")}</span>
            <div className="flex items-center gap-2">
              <Toggle checked={bool("app_force_update")} onChange={(v) => set("app_force_update", v ? "1" : "0")} />
              <span className="text-xs text-slate-400">{t("settings_force_update_hint")}</span>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("settings_registration")}</CardTitle>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <Toggle checked={bool("reg_phone_required")} onChange={(v) => set("reg_phone_required", v ? "1" : "0")} />
            <span className="text-sm">{t("settings_phone_required")}</span>
          </div>
          <div className="flex items-center gap-2">
            <Toggle checked={bool("reg_one_phone_one_account")} onChange={(v) => set("reg_one_phone_one_account", v ? "1" : "0")} />
            <span className="text-sm">{t("settings_one_phone")}</span>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("settings_permissions")}</CardTitle>
        <div className="p-4">
          <Field label="JSON" hint={t("settings_permissions_hint")}>
            <textarea value={settings.default_group_permissions ?? ""} onChange={(e) => set("default_group_permissions", e.target.value)} rows={3} className="w-full resize-none font-mono text-xs" />
          </Field>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("settings_moderation")}</CardTitle>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <Field label={t("settings_spam_limit")}>
            <input value={settings.spam_same_text_limit ?? ""} onChange={(e) => set("spam_same_text_limit", e.target.value)} inputMode="numeric" className="w-full" />
          </Field>
          <Field label={t("settings_share_pct")}>
            <input value={settings.ads_revenue_share_pct ?? ""} onChange={(e) => set("ads_revenue_share_pct", e.target.value)} inputMode="numeric" className="w-full" />
          </Field>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("settings_maintenance")}</CardTitle>
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-2">
            <Toggle checked={bool("maintenance_mode")} onChange={(v) => set("maintenance_mode", v ? "1" : "0")} />
            <span className="text-sm font-semibold">{t("settings_maintenance_on")}</span>
          </div>
          <Field label={t("settings_maintenance_msg")} hint={t("settings_maintenance_hint")}>
            <textarea value={settings.maintenance_message ?? ""} onChange={(e) => set("maintenance_message", e.target.value)} rows={2} className="w-full resize-none" />
          </Field>
        </div>
      </Card>

      <div className="flex justify-end">
        <Btn onClick={save} disabled={busy}>
          {busy ? t("loading") : t("save")}
        </Btn>
      </div>
    </div>
  );
}

/** Logotipni 256px gacha kichraytirib data-URL qiladi (PNG); SVG o'lchamsiz qabul qilinadi. */
async function resizeLogo(file: File): Promise<string> {
  const readAsDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("read fail"));
      reader.readAsDataURL(file);
    });
  if (file.type === "image/svg+xml") {
    const dataUrl = await readAsDataUrl();
    if (dataUrl.length > 150_000) throw new Error("SVG too large");
    return dataUrl;
  }
  const bitmap = await createImageBitmap(file);
  const maxSide = 256;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas ctx");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL("image/png");
}

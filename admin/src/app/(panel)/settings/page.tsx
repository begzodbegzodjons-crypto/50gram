"use client";

import { useCallback, useEffect, useState } from "react";
import { api, useLang } from "@/components/providers";
import { Btn, Card, CardTitle, Field, Spinner, Toggle } from "@/components/ui";
import { Toast, useAction } from "@/components/kit";

type SettingsMap = Record<string, string>;

export default function SettingsPage() {
  const { t } = useLang();
  const [settings, setSettings] = useState<SettingsMap | null>(null);
  const [busy, setBusy] = useState(false);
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
    if (done) await load();
  };

  if (!settings) return <Spinner label={t("loading")} />;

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

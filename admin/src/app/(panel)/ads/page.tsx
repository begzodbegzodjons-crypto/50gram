"use client";

import { useCallback, useEffect, useState } from "react";
import { api, useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { LineChart } from "@/components/charts";
import { Badge, Btn, Card, CardTitle, Empty, Field, Modal, Spinner, Stat, Toggle } from "@/components/ui";
import { ConfirmDialog, Toast, useAction } from "@/components/kit";

type AdRow = ListRow & {
  name: string;
  advertiserName: string;
  advertiserPhone: string;
  link: string;
  mediaKind: string;
  startDate: string;
  endDate: string;
  bookedDays: number;
  bookedPrice: number;
  price1Day: number;
  price7Days: number;
  placement: string;
  placementKind: string;
  audience: string;
  autoMode: string;
  status: string;
  views: number;
  clicks: number;
  ctr: number;
  earned: number;
  created: string;
  activeNow: boolean;
};

type AdStats = {
  ad: { id: number; name: string; advertiserName: string; advertiserPhone: string; body: string | null; link: string; startDate: string; endDate: string; bookedDays: number; bookedPrice: number; placement: string; placementKind: string; audience: string; audienceCountry: string | null; audienceCity: string | null; autoMode: string; showInGroups: boolean; status: string; views: number; clicks: number; ctr: number };
  invoice: { no: string; advertiserName: string; advertiserPhone: string; amount: number; bookedDays: number; startDate: string; endDate: string; views: number; clicks: number };
  byChat: Array<{ chatId: number; title: string; kind: string; views: number; earned: number }>;
  byCountry: Array<{ country: string; views: number }>;
  dailyViews: Array<{ d: string; c: number }>;
  dailyClicks: Array<{ d: string; c: number }>;
  sharePct: number;
  ownerEarnedTotal: number;
};

const EMPTY_FORM = {
  name: "",
  advertiserName: "",
  advertiserPhone: "",
  body: "",
  link: "",
  mediaUrl: "",
  mediaKind: "rasm",
  startDate: "",
  endDate: "",
  price1Day: "",
  price7Days: "",
  bookedDays: "1",
  placement: "hamma",
  placementKind: "kanal",
  targetChatIds: "",
  audience: "hamma",
  audienceCountry: "",
  audienceCity: "",
  autoMode: "har_5_post",
  showInGroups: false,
};

export default function AdsPage() {
  const { t } = useLang();
  const [refreshKey, setRefreshKey] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [busyCreate, setBusyCreate] = useState(false);
  const [formError, setFormError] = useState("");
  const [stats, setStats] = useState<AdStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<AdRow | null>(null);
  const { run, toast, setToast } = useAction();

  const set = (key: keyof typeof form, value: string | boolean) => setForm((prev) => ({ ...prev, [key]: value }));

  const openStats = async (id: number) => {
    setStats(null);
    setStatsLoading(true);
    try {
      const data = await api<AdStats>(`/api/ads/${id}`);
      if (data.ok) setStats(data as unknown as AdStats);
    } finally {
      setStatsLoading(false);
    }
  };

  const create = async () => {
    setBusyCreate(true);
    setFormError("");
    try {
      const payload = {
        name: form.name,
        advertiserName: form.advertiserName,
        advertiserPhone: form.advertiserPhone,
        body: form.body,
        link: form.link,
        mediaUrl: form.mediaUrl.trim() || undefined,
        mediaKind: form.mediaKind,
        startDate: form.startDate ? new Date(form.startDate).toISOString() : "",
        endDate: form.endDate ? new Date(form.endDate).toISOString() : "",
        price1Day: Number(form.price1Day || 0),
        price7Days: Number(form.price7Days || 0),
        bookedDays: Number(form.bookedDays),
        placement: form.placement,
        placementKind: form.placementKind,
        targetChatIds: form.targetChatIds
          ? form.targetChatIds
              .split(",")
              .map((s) => Number(s.trim()))
              .filter((n) => Number.isInteger(n) && n > 0)
          : [],
        audience: form.audience,
        audienceCountry: form.audienceCountry,
        audienceCity: form.audienceCity,
        autoMode: form.autoMode,
        showInGroups: form.showInGroups,
      };
      const data = await api<{ id?: number }>("/api/ads", { method: "POST", body: JSON.stringify(payload) });
      if (data.ok) {
        setToast({ message: t("success"), tone: "ok" });
        setCreateOpen(false);
        setForm({ ...EMPTY_FORM });
        setRefreshKey((k) => k + 1);
      } else {
        setFormError(data.xato ?? t("error"));
      }
    } catch {
      setFormError(t("err_network"));
    } finally {
      setBusyCreate(false);
    }
  };

  const act = async (id: number, op: string) => {
    const done = await run(`/api/ads/${id}/action`, { op });
    if (done) setRefreshKey((k) => k + 1);
  };

  const deleteAd = async () => {
    const target = confirmDelete;
    setConfirmDelete(null);
    if (!target) return;
    const done = await run(`/api/ads/${target.id}/action`, { op: "ochirish" });
    if (done) setRefreshKey((k) => k + 1);
  };

  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "2-digit" });

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">{t("ads_title")}</h1>
        <Btn onClick={() => setCreateOpen(true)}>+ {t("ads_create")}</Btn>
      </div>
      <p className="text-xs text-slate-400">{t("ads_auto_delete_note")}</p>

      <DataTable<AdRow>
        fetchUrl="/api/ads"
        refreshKey={refreshKey}
        filters={[
          {
            key: "status",
            label: t("status"),
            options: [
              { value: "faol", label: t("ads_status_faol") },
              { value: "toxtatilgan", label: t("ads_status_toxtatilgan") },
              { value: "tugagan", label: t("ads_status_tugagan") },
              { value: "ochirilgan", label: t("ads_status_ochirilgan") },
            ],
          },
        ]}
        onRowClick={(row) => void openStats(row.id)}
        rowActions={(row) => (
          <>
            {row.status === "faol" ? (
              <Btn size="sm" tone="amber" onClick={() => void act(row.id, "toxtatish")}>
                {t("ads_pause")}
              </Btn>
            ) : null}
            {row.status === "toxtatilgan" ? (
              <Btn size="sm" tone="green" onClick={() => void act(row.id, "davom")}>
                {t("ads_resume")}
              </Btn>
            ) : null}
            {row.status !== "ochirilgan" ? (
              <Btn size="sm" tone="red" onClick={() => setConfirmDelete(row)}>
                {t("delete")}
              </Btn>
            ) : null}
          </>
        )}
        columns={[
          {
            key: "name",
            label: t("name"),
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate font-medium">{row.name}</p>
                <p className="truncate text-xs text-slate-400">
                  {row.advertiserName} · {row.advertiserPhone}
                </p>
              </div>
            ),
          },
          {
            key: "period",
            label: t("ads_col_period"),
            render: (row) => (
              <span className="text-xs">
                {fmtDate(row.startDate)} → {fmtDate(row.endDate)}
                <br />
                <span className="text-slate-400">{row.bookedDays === 1 ? t("ads_booked_1") : t("ads_booked_7")} · {row.bookedPrice.toLocaleString("ru-RU")}</span>
              </span>
            ),
          },
          {
            key: "placement",
            label: t("ads_placement"),
            render: (row) => (
              <Badge tone="slate">
                {row.placement === "hamma" ? (row.placementKind === "guruh" ? t("ads_placement_all_groups") : t("ads_placement_all")) : t("ads_placement_selected")}
              </Badge>
            ),
          },
          {
            key: "audience",
            label: t("ads_audience"),
            render: (row) => (
              <Badge tone={row.audience === "hamma" ? "green" : "violet"}>
                {row.audience === "hamma" ? t("ads_audience_all") : row.audience === "davlat" ? `${t("ads_audience_country")}` : `${t("ads_audience_city")}`}
              </Badge>
            ),
          },
          { key: "autoMode", label: t("ads_auto"), render: (row) => <span className="text-xs">{row.autoMode}</span> },
          { key: "views", label: t("ads_col_views"), render: (row) => <span className="tabular-nums">{row.views.toLocaleString("ru-RU")}</span> },
          { key: "clicks", label: t("ads_col_clicks"), render: (row) => <span className="tabular-nums">{row.clicks.toLocaleString("ru-RU")}</span> },
          { key: "ctr", label: t("ads_ctr"), render: (row) => <span className="tabular-nums">{row.ctr}%</span> },
          { key: "earned", label: t("ads_col_earned"), render: (row) => <span className="font-semibold tabular-nums">{row.earned.toLocaleString("ru-RU")}</span> },
          {
            key: "status",
            label: t("status"),
            render: (row) => (
              <Badge tone={row.status === "faol" ? "green" : row.status === "toxtatilgan" ? "amber" : row.status === "tugagan" ? "slate" : "red"}>
                {t(`ads_status_${row.status}`)}
              </Badge>
            ),
          },
        ]}
      />

      {/* Yaratish formasi */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("ads_create")} wide>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("ads_name")}>
            <input value={form.name} onChange={(e) => set("name", e.target.value)} className="w-full" />
          </Field>
          <Field label={t("ads_advertiser_name")}>
            <input value={form.advertiserName} onChange={(e) => set("advertiserName", e.target.value)} className="w-full" />
          </Field>
          <Field label={t("ads_advertiser_phone")}>
            <input value={form.advertiserPhone} onChange={(e) => set("advertiserPhone", e.target.value)} inputMode="tel" className="w-full" />
          </Field>
          <Field label={t("ads_link")}>
            <input value={form.link} onChange={(e) => set("link", e.target.value)} placeholder="https://..." className="w-full" />
          </Field>
          <Field label={t("ads_media")} hint="data:image/... yoki https://...">
            <input value={form.mediaUrl} onChange={(e) => set("mediaUrl", e.target.value)} className="w-full" />
          </Field>
          <Field label={t("ads_media_kind")}>
            <select value={form.mediaKind} onChange={(e) => set("mediaKind", e.target.value)} className="w-full">
              <option value="rasm">{t("msg_rasm")}</option>
              <option value="video">{t("msg_video")}</option>
            </select>
          </Field>
          <Field label={t("ads_start")}>
            <input type="datetime-local" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} className="w-full" />
          </Field>
          <Field label={t("ads_end")}>
            <input type="datetime-local" value={form.endDate} onChange={(e) => set("endDate", e.target.value)} className="w-full" />
          </Field>
          <Field label={t("ads_price_1")}>
            <input value={form.price1Day} onChange={(e) => set("price1Day", e.target.value)} inputMode="decimal" className="w-full" />
          </Field>
          <Field label={t("ads_price_7")}>
            <input value={form.price7Days} onChange={(e) => set("price7Days", e.target.value)} inputMode="decimal" className="w-full" />
          </Field>
          <Field label={t("ads_booked")}>
            <select value={form.bookedDays} onChange={(e) => set("bookedDays", e.target.value)} className="w-full">
              <option value="1">{t("ads_booked_1")}</option>
              <option value="7">{t("ads_booked_7")}</option>
            </select>
          </Field>
          <Field label={t("ads_auto")}>
            <select value={form.autoMode} onChange={(e) => set("autoMode", e.target.value)} className="w-full">
              <option value="har_5_post">{t("ads_auto_5")}</option>
              <option value="har_10_post">{t("ads_auto_10")}</option>
              <option value="har_15_min">{t("ads_auto_15m")}</option>
              <option value="har_1_soat">{t("ads_auto_1h")}</option>
              <option value="qolda">—</option>
            </select>
          </Field>
          <Field label={t("ads_placement")}>
            <select value={form.placement} onChange={(e) => set("placement", e.target.value)} className="w-full">
              <option value="hamma">{t("ads_placement_all")}</option>
              <option value="tanlangan">{t("ads_placement_selected")}</option>
            </select>
          </Field>
          {form.placement === "hamma" ? (
            <Field label={t("type")}>
              <select value={form.placementKind} onChange={(e) => set("placementKind", e.target.value)} className="w-full">
                <option value="kanal">{t("chats_kind_kanal")}</option>
                <option value="guruh">{t("chats_kind_guruh")}</option>
              </select>
            </Field>
          ) : (
            <Field label={t("ads_target_ids")}>
              <input value={form.targetChatIds} onChange={(e) => set("targetChatIds", e.target.value)} placeholder="12, 34, 56" className="w-full font-mono" />
            </Field>
          )}
          <Field label={t("ads_audience")}>
            <select value={form.audience} onChange={(e) => set("audience", e.target.value)} className="w-full">
              <option value="hamma">{t("ads_audience_all")}</option>
              <option value="davlat">{t("ads_audience_country")}</option>
              <option value="shahar">{t("ads_audience_city")}</option>
            </select>
          </Field>
          {form.audience === "davlat" ? (
            <Field label={t("ads_audience_country_code")}>
              <input value={form.audienceCountry} onChange={(e) => set("audienceCountry", e.target.value)} placeholder="UZ" maxLength={2} className="w-full uppercase" />
            </Field>
          ) : null}
          {form.audience === "shahar" ? (
            <Field label={t("ads_audience_city_name")}>
              <input value={form.audienceCity} onChange={(e) => set("audienceCity", e.target.value)} className="w-full" />
            </Field>
          ) : null}
          <div className="sm:col-span-2">
            <Field label={t("ads_body")}>
              <textarea value={form.body} onChange={(e) => set("body", e.target.value)} rows={2} className="w-full resize-none" />
            </Field>
          </div>
          <div className="flex items-center gap-3 sm:col-span-2">
            <Toggle checked={form.showInGroups} onChange={(v) => set("showInGroups", v)} />
            <span className="text-sm">{t("ads_show_groups")}</span>
          </div>
        </div>
        {formError ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">{formError}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <Btn tone="slate" onClick={() => setCreateOpen(false)}>
            {t("cancel")}
          </Btn>
          <Btn onClick={create} disabled={busyCreate}>
            {busyCreate ? t("loading") : t("save")}
          </Btn>
        </div>
      </Modal>

      {/* Statistika + hisob-faktura */}
      <Modal open={stats !== null || statsLoading} onClose={() => setStats(null)} title={t("ads_stats")} wide>
        {statsLoading || !stats ? (
          <Spinner label={t("loading")} />
        ) : (
          <div className="space-y-4" id="ad-stats">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={t("ads_col_views")} value={stats.ad.views} tone="brand" />
              <Stat label={t("ads_col_clicks")} value={stats.ad.clicks} tone="violet" hint={`${stats.ad.ctr}% CTR`} />
              <Stat label={t("ads_earned_total")} value={stats.ad.bookedPrice.toLocaleString("ru-RU")} tone="green" />
              <Stat label={t("ads_owner_earned")} value={stats.ownerEarnedTotal.toLocaleString("ru-RU")} tone="amber" hint={`${stats.sharePct}%`} />
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              <Card>
                <CardTitle>{t("ads_views_daily")}</CardTitle>
                <div className="px-2 py-2">
                  <LineChart points={stats.dailyViews} />
                </div>
              </Card>
              <Card>
                <CardTitle>{t("ads_views_by_chat")}</CardTitle>
                {stats.byChat.length === 0 ? (
                  <Empty text={t("empty")} />
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-400 dark:border-slate-800">
                        <th className="px-4 py-2">{t("name")}</th>
                        <th className="px-4 py-2">{t("reels_col_views")}</th>
                        <th className="px-4 py-2">{t("ads_col_earned")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {stats.byChat.map((c) => (
                        <tr key={c.chatId}>
                          <td className="max-w-40 truncate px-4 py-2">{c.title}</td>
                          <td className="px-4 py-2 tabular-nums">{c.views}</td>
                          <td className="px-4 py-2 font-semibold tabular-nums">{c.earned.toLocaleString("ru-RU")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>
            </div>

            {/* Hisob-faktura */}
            <Card>
              <CardTitle
                right={
                  <Btn size="sm" tone="slate" className="no-print" onClick={() => window.print()}>
                    {t("print")}
                  </Btn>
                }
              >
                {t("ads_invoice")} · {stats.invoice.no}
              </CardTitle>
              <div className="grid gap-3 p-4 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-xs text-slate-400">{t("ads_advertiser_name")}</p>
                  <p className="font-semibold">{stats.invoice.advertiserName || "—"}</p>
                  <p className="mt-1 text-xs text-slate-400">{t("ads_advertiser_phone")}</p>
                  <p className="tabular-nums">{stats.invoice.advertiserPhone || "—"}</p>
                  <p className="mt-1 text-xs text-slate-400">{t("ads_col_period")}</p>
                  <p>
                    {fmtDate(stats.invoice.startDate)} → {fmtDate(stats.invoice.endDate)} ({stats.invoice.bookedDays === 1 ? t("ads_booked_1") : t("ads_booked_7")})
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">{t("ads_col_views")}</p>
                  <p className="tabular-nums">{stats.invoice.views.toLocaleString("ru-RU")}</p>
                  <p className="mt-1 text-xs text-slate-400">{t("ads_col_clicks")}</p>
                  <p className="tabular-nums">{stats.invoice.clicks.toLocaleString("ru-RU")}</p>
                  <p className="mt-1 text-xs text-slate-400">{t("ads_col_earned")}</p>
                  <p className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{stats.invoice.amount.toLocaleString("ru-RU")}</p>
                </div>
              </div>
            </Card>

            {stats.byCountry.length > 0 ? (
              <Card>
                <CardTitle>{t("ip_country_stats")}</CardTitle>
                <div className="flex flex-wrap gap-2 px-4 py-3">
                  {stats.byCountry.map((c) => (
                    <Badge key={c.country} tone="slate">
                      {c.country}: {c.views}
                    </Badge>
                  ))}
                </div>
              </Card>
            ) : null}
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!confirmDelete} danger title={t("delete")} text={`${confirmDelete?.name ?? ""} — ${t("confirm")}?`} onCancel={() => setConfirmDelete(null)} onConfirm={deleteAd} />
    </div>
  );
}

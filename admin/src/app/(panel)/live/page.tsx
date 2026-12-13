"use client";

import { useState } from "react";
import { useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge, Btn } from "@/components/ui";
import { ConfirmDialog, Toast, useAction } from "@/components/kit";

type LiveRow = ListRow & {
  title: string;
  status: string;
  quality: string;
  peakViewers: number;
  viewers: number;
  startedAt: string;
  endedAt: string | null;
  host: string;
  hostUsername: string;
  chatTitle: string;
};

export default function LivePage() {
  const { t } = useLang();
  const [refreshKey, setRefreshKey] = useState(0);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const { run, toast } = useAction();

  const stop = async () => {
    const id = confirmId;
    setConfirmId(null);
    if (!id) return;
    const done = await run(`/api/live/${id}/action`, { op: "toxtatish" });
    if (done) setRefreshKey((k) => k + 1);
  };

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <h1 className="text-lg font-bold">{t("live_title")}</h1>
      <DataTable<LiveRow>
        fetchUrl="/api/live"
        refreshKey={refreshKey}
        filters={[
          {
            key: "status",
            label: t("filter"),
            options: [
              { value: "jonli", label: t("live_status_jonli") },
              { value: "tugadi", label: t("live_status_tugadi") },
            ],
          },
        ]}
        rowActions={(row) =>
          row.status === "jonli" ? (
            <Btn size="sm" tone="red" onClick={() => setConfirmId(row.id)}>
              {t("live_stop")}
            </Btn>
          ) : null
        }
        columns={[
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          { key: "title", label: t("name"), render: (row) => <span className="block max-w-56 truncate font-medium">{row.title}</span> },
          { key: "host", label: t("live_col_host"), render: (row) => (
            <div className="min-w-0">
              <p className="truncate text-sm">{row.host}</p>
              <p className="truncate text-xs text-slate-400">@{row.hostUsername} · {row.chatTitle}</p>
            </div>
          ) },
          { key: "viewers", label: t("live_col_viewers"), render: (row) => <span className="tabular-nums">{row.viewers.toLocaleString("ru-RU")}</span> },
          { key: "peakViewers", label: t("live_col_peak"), render: (row) => <span className="tabular-nums">{row.peakViewers.toLocaleString("ru-RU")}</span> },
          { key: "quality", label: t("type"), render: (row) => <Badge tone="slate">{row.quality}</Badge> },
          {
            key: "status",
            label: t("status"),
            render: (row) => (row.status === "jonli" ? <Badge tone="red">● {t("live_status_jonli")}</Badge> : <Badge tone="slate">{t("live_status_tugadi")}</Badge>),
          },
          { key: "startedAt", label: t("date"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.startedAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}</span> },
        ]}
      />
      <ConfirmDialog open={confirmId !== null} danger title={t("live_stop")} text={t("live_stop_confirm")} onCancel={() => setConfirmId(null)} onConfirm={stop} />
    </div>
  );
}

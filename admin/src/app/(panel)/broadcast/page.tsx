"use client";

import { useState } from "react";
import { useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Btn, Card, CardTitle, Field } from "@/components/ui";
import { Toast, useAction } from "@/components/kit";

type BroadcastRow = ListRow & {
  title: string;
  body: string;
  audience: string;
  createdBy: string;
  createdAt: string;
  delivered: number;
};

export default function BroadcastPage() {
  const { t } = useLang();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("hamma");
  const [refreshKey, setRefreshKey] = useState(0);
  const { run, toast, setToast } = useAction();

  const send = async () => {
    if (body.trim().length < 2) {
      setToast({ message: t("act_reason_required"), tone: "err" });
      return;
    }
    const done = await run("/api/broadcast", { title, body, audience }, t("broadcast_sent"));
    if (done) {
      setTitle("");
      setBody("");
      setRefreshKey((k) => k + 1);
    }
  };

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <h1 className="text-lg font-bold">{t("broadcast_title")}</h1>
      <p className="text-xs text-slate-400">{t("broadcast_note")}</p>

      <Card>
        <CardTitle>{t("broadcast_send")}</CardTitle>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <Field label={t("broadcast_title_field")}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full" maxLength={160} />
          </Field>
          <Field label={t("broadcast_audience")}>
            <select value={audience} onChange={(e) => setAudience(e.target.value)} className="w-full">
              <option value="hamma">{t("broadcast_audience_all")}</option>
              <option value="premium">{t("broadcast_audience_premium")}</option>
              <option value="yangi">{t("broadcast_audience_new")}</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label={t("broadcast_body")}>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} className="w-full resize-none" maxLength={4000} />
            </Field>
          </div>
        </div>
        <div className="flex justify-end border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Btn onClick={send} disabled={body.trim().length < 2}>
            {t("broadcast_send")}
          </Btn>
        </div>
      </Card>

      <DataTable<BroadcastRow>
        fetchUrl="/api/broadcast"
        refreshKey={refreshKey}
        emptyText={t("empty")}
        columns={[
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          {
            key: "title",
            label: t("broadcast_title_field"),
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate font-medium">{row.title || "—"}</p>
                <p className="truncate text-xs text-slate-400">{row.body.slice(0, 120)}</p>
              </div>
            ),
          },
          { key: "audience", label: t("broadcast_audience"), render: (row) => <span className="text-xs">{row.audience}</span> },
          { key: "delivered", label: t("broadcast_col_delivered"), render: (row) => <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{row.delivered.toLocaleString("ru-RU")}</span> },
          { key: "createdAt", label: t("broadcast_col_created"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.createdAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}</span> },
        ]}
      />
    </div>
  );
}

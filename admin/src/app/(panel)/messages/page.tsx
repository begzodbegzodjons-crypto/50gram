"use client";

import { useState } from "react";
import { api, useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge, Btn } from "@/components/ui";
import { ReasonDialog, Toast, useAction } from "@/components/kit";
type MsgRow = ListRow & {
  chatId: number;
  chatTitle: string;
  chatKind: string;
  senderId: number | null;
  senderName: string;
  senderUsername: string;
  body: string;
  kind: string;
  deleted: boolean;
  createdAt: string;
  report: { reason: string; reporter: string; status: string } | null;
};

export default function MessagesPage() {
  const { t } = useLang();
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialog, setDialog] = useState<{ id: number; op: string; sender: string } | null>(null);
  const { run, toast } = useAction();

  const doAction = async (reason: string) => {
    const target = dialog;
    setDialog(null);
    if (!target) return;
    const done = await run(`/api/messages/${target.id}/action`, { op: target.op, reason });
    if (done) setRefreshKey((k) => k + 1);
  };

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">{t("messages_title")}</h1>
      </div>
      <DataTable<MsgRow>
        fetchUrl="/api/messages"
        refreshKey={refreshKey}
        searchPlaceholder={t("messages_search_hint")}
        filters={[
          {
            key: "kind",
            label: t("messages_filter_kind"),
            options: [
              { value: "matn", label: t("msg_matn") },
              { value: "rasm", label: t("msg_rasm") },
              { value: "video", label: t("msg_video") },
              { value: "ovoz", label: t("msg_ovoz") },
              { value: "fayl", label: t("msg_fayl") },
            ],
          },
          { key: "reported", label: t("filter"), options: [{ value: "1", label: t("msg_reported") }] },
        ]}
        buildUrl={(base, params) => {
          if (params.reported === "1") return `${base}?page=${params.page}&limit=${params.limit}${params.q ? `&q=${encodeURIComponent(params.q)}` : ""}${params.kind ? `&kind=${params.kind}` : ""}&reported=1`;
          const sp = new URLSearchParams({ page: params.page, limit: params.limit });
          if (params.q) sp.set("q", params.q);
          if (params.kind) sp.set("kind", params.kind);
          return `${base}?${sp.toString()}`;
        }}
        rowActions={(row) => (
          <>
            <Btn
              size="sm"
              tone="red"
              disabled={row.deleted}
              onClick={() => setDialog({ id: row.id, op: "ochirish", sender: row.senderName })}
            >
              {t("delete")}
            </Btn>
            <Btn size="sm" tone="amber" disabled={!row.senderId} onClick={() => setDialog({ id: row.id, op: "ogohlantirish", sender: row.senderName })}>
              {t("act_warn")}
            </Btn>
          </>
        )}
        columns={[
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          {
            key: "sender",
            label: t("messages_col_sender"),
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate font-medium">{row.senderName}</p>
                <p className="truncate text-xs text-slate-400">@{row.senderUsername}</p>
              </div>
            ),
          },
          {
            key: "chat",
            label: t("messages_col_chat"),
            render: (row) => <span className="max-w-36 truncate">{row.chatTitle}</span>,
          },
          {
            key: "body",
            label: t("messages_col_text"),
            render: (row) => (
              <span className={`block max-w-md truncate ${row.deleted ? "text-slate-400 line-through" : ""}`} title={row.body}>
                {row.body || `[${row.kind}]`}
              </span>
            ),
          },
          { key: "kind", label: t("messages_col_kind"), render: (row) => <Badge tone="slate">{t(`msg_${row.kind}`) === `msg_${row.kind}` ? row.kind : t(`msg_${row.kind}`)}</Badge> },
          { key: "createdAt", label: t("messages_col_time"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.createdAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}</span> },
          {
            key: "report",
            label: t("reports_col_reason"),
            render: (row) =>
              row.report ? (
                <span className="max-w-44 truncate text-xs">
                  <Badge tone="amber">{row.report.status}</Badge> {row.report.reason}
                </span>
              ) : (
                "—"
              ),
          },
        ]}
      />
      <ReasonDialog
        open={!!dialog}
        title={dialog?.op === "ochirish" ? t("msg_delete") : t("msg_warn_sender")}
        action={t("confirm")}
        onCancel={() => setDialog(null)}
        onSubmit={doAction}
      />
    </div>
  );
}

"use client";

import { useState } from "react";
import { useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge, Btn, Field } from "@/components/ui";
import { Modal } from "@/components/ui";
import { Toast, useAction } from "@/components/kit";

type AppealRow = ListRow & {
  message: string;
  reply: string | null;
  status: string;
  createdAt: string;
  repliedAt: string | null;
  user: { id: number; name: string; username: string; phone: string };
  ban: { reason: string; expiresAt: string | null; active: boolean } | null;
};

export default function AppealsPage() {
  const { t } = useLang();
  const [refreshKey, setRefreshKey] = useState(0);
  const [reply, setReply] = useState<AppealRow | null>(null);
  const [replyText, setReplyText] = useState("");
  const { run, toast, setToast } = useAction();

  const sendReply = async () => {
    const target = reply;
    if (!target) return;
    if (replyText.trim().length < 2) {
      setToast({ message: t("act_reason_required"), tone: "err" });
      return;
    }
    const done = await run(`/api/appeals/${target.id}/action`, { op: "javob", reply: replyText.trim() });
    if (done) {
      setReply(null);
      setReplyText("");
      setRefreshKey((k) => k + 1);
    }
  };

  const closeAppeal = async (id: number) => {
    const done = await run(`/api/appeals/${id}/action`, { op: "yopish" });
    if (done) setRefreshKey((k) => k + 1);
  };

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <h1 className="text-lg font-bold">{t("appeals_title")}</h1>
      <DataTable<AppealRow>
        fetchUrl="/api/appeals"
        refreshKey={refreshKey}
        filters={[
          {
            key: "status",
            label: t("filter"),
            options: [
              { value: "ochiq", label: t("appeals_filter_open") },
              { value: "javob", label: t("appeals_filter_answered") },
              { value: "yopiq", label: t("appeals_filter_closed") },
            ],
          },
        ]}
        rowActions={(row) => (
          <>
            <Btn size="sm" onClick={() => setReply(row)} disabled={row.status === "yopiq"}>
              {t("appeals_reply_btn")}
            </Btn>
            <Btn size="sm" tone="slate" onClick={() => void closeAppeal(row.id)} disabled={row.status === "yopiq"}>
              {t("appeals_close")}
            </Btn>
          </>
        )}
        columns={[
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          {
            key: "user",
            label: t("appeals_col_user"),
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{row.user.name}</p>
                <p className="truncate text-xs text-slate-400">
                  @{row.user.username} · {row.user.phone}
                </p>
              </div>
            ),
          },
          { key: "ban", label: t("users_col_status"), render: (row) => (row.ban ? <Badge tone="red">{row.ban.expiresAt ? "7 kun" : t("act_ban_forever")}</Badge> : <Badge tone="slate">—</Badge>) },
          { key: "message", label: t("appeals_col_message"), render: (row) => <span className="block max-w-72 truncate">{row.message}</span> },
          { key: "reply", label: t("appeals_col_reply"), render: (row) => <span className="block max-w-64 truncate text-emerald-600 dark:text-emerald-400">{row.reply ?? "—"}</span> },
          {
            key: "status",
            label: t("status"),
            render: (row) => (
              <Badge tone={row.status === "ochiq" ? "amber" : row.status === "javob" ? "green" : "slate"}>{row.status}</Badge>
            ),
          },
          { key: "createdAt", label: t("date"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.createdAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}</span> },
        ]}
      />

      <Modal open={!!reply} onClose={() => setReply(null)} title={t("appeals_reply_btn")}>
        {reply ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-100 p-3 text-sm dark:bg-slate-800">
              <p className="font-medium">{reply.user.name} (@{reply.user.username})</p>
              <p className="mt-1 whitespace-pre-line text-slate-500 dark:text-slate-400">{reply.message}</p>
              {reply.ban ? <p className="mt-2 text-xs text-rose-500">Blok: {reply.ban.reason}</p> : null}
            </div>
            <Field label={t("appeals_reply_btn")} hint={t("appeals_reply_hint")}>
              <textarea value={replyText} onChange={(e) => setReplyText(e.target.value)} rows={4} className="w-full resize-none" autoFocus />
            </Field>
            <div className="flex justify-end gap-2">
              <Btn tone="slate" onClick={() => setReply(null)}>
                {t("cancel")}
              </Btn>
              <Btn onClick={sendReply}>{t("send")}</Btn>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

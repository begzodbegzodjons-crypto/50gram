"use client";

import { useState } from "react";
import { api, useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge, Btn } from "@/components/ui";
import { Modal } from "@/components/ui";
import { ReasonDialog, Toast, useAction } from "@/components/kit";

type ReportRow = ListRow & {
  targetType: string;
  targetId: number;
  targetLabel: string;
  targetExists: boolean;
  reason: string;
  details: string | null;
  status: string;
  resolution: string | null;
  reporter: string;
  createdAt: string;
  resolvedAt: string | null;
};

export default function ReportsPage() {
  const { t } = useLang();
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialog, setDialog] = useState<{ id: number; op: string } | null>(null);
  const [context, setContext] = useState<ReportRow | null>(null);
  const { run, toast } = useAction();

  const doAction = async (reason: string) => {
    const target = dialog;
    setDialog(null);
    if (!target) return;
    const done = await run(`/api/reports/${target.id}/action`, { op: target.op, reason });
    if (done) setRefreshKey((k) => k + 1);
  };

  const withReason = (op: string, id: number) => setDialog({ id, op });
  const noReason = async (op: string, id: number) => {
    const done = await run(`/api/reports/${id}/action`, { op });
    if (done) setRefreshKey((k) => k + 1);
  };

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <h1 className="text-lg font-bold">{t("reports_title")}</h1>
      <DataTable<ReportRow>
        fetchUrl="/api/reports"
        refreshKey={refreshKey}
        searchPlaceholder={t("search")}
        filters={[
          {
            key: "status",
            label: t("filter"),
            options: [
              { value: "yangi", label: t("reports_filter_new") },
              { value: "korilmoqda", label: t("reports_filter_review") },
              { value: "yechilgan", label: t("reports_filter_resolved") },
              { value: "rad", label: t("reports_filter_rejected") },
            ],
          },
        ]}
        rowActions={(row) => (
          <>
            <Btn size="sm" tone="slate" onClick={() => void noReason("korish", row.id)} disabled={row.status !== "yangi"}>
              {t("report_start_review")}
            </Btn>
            <Btn size="sm" tone="slate" onClick={() => setContext(row)}>
              {t("detail")}
            </Btn>
            <Btn size="sm" tone="green" onClick={() => void noReason("yechish", row.id)} disabled={row.status === "yechilgan"}>
              {t("report_resolve")}
            </Btn>
            <Btn size="sm" tone="slate" onClick={() => void noReason("rad", row.id)} disabled={row.status === "rad"}>
              {t("report_reject")}
            </Btn>
            <Btn size="sm" tone="red" onClick={() => withReason("kontent_ochirish", row.id)}>
              {t("report_delete_content")}
            </Btn>
            <Btn size="sm" tone="amber" onClick={() => withReason("ogohlantirish", row.id)}>
              {t("report_warn")}
            </Btn>
            <Btn size="sm" tone="slate" onClick={() => withReason("mute_1h", row.id)}>
              {t("report_mute_1h")}
            </Btn>
            <Btn size="sm" tone="slate" onClick={() => withReason("mute_1d", row.id)}>
              {t("report_mute_1d")}
            </Btn>
            <Btn size="sm" tone="amber" onClick={() => withReason("ban_7d", row.id)}>
              {t("report_ban_7d")}
            </Btn>
            <Btn size="sm" tone="red" onClick={() => withReason("ban_doimiy", row.id)}>
              {t("report_ban_permanent")}
            </Btn>
          </>
        )}
        columns={[
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          {
            key: "target",
            label: t("reports_col_target"),
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate text-sm">{row.targetLabel}</p>
                <p className="text-xs text-slate-400">
                  {t(`report_target_${row.targetType}`) === `report_target_${row.targetType}` ? row.targetType : t(`report_target_${row.targetType}`)} · #{row.targetId}
                </p>
              </div>
            ),
          },
          { key: "reason", label: t("reports_col_reason"), render: (row) => <span className="block max-w-56 truncate">{row.reason}</span> },
          { key: "reporter", label: t("reports_col_reporter"), render: (row) => <span className="max-w-32 truncate text-sm">{row.reporter}</span> },
          {
            key: "status",
            label: t("reports_col_status"),
            render: (row) => (
              <Badge tone={row.status === "yangi" ? "red" : row.status === "korilmoqda" ? "amber" : row.status === "yechilgan" ? "green" : "slate"}>
                {row.status}
              </Badge>
            ),
          },
          { key: "createdAt", label: t("date"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.createdAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}</span> },
        ]}
      />

      <Modal open={!!context} onClose={() => setContext(null)} title={t("msg_context")}>
        {context ? (
          <div className="space-y-2 text-sm">
            <p>
              <b>{t("reports_col_target")}:</b> {context.targetLabel}
            </p>
            <p>
              <b>{t("reports_col_reason")}:</b> {context.reason}
            </p>
            {context.details ? (
              <p>
                <b>Details:</b> {context.details}
              </p>
            ) : null}
            <p>
              <b>{t("reports_col_reporter")}:</b> {context.reporter}
            </p>
            <p>
              <b>{t("date")}:</b> {new Date(context.createdAt).toLocaleString("ru-RU")}
            </p>
            {context.resolution ? (
              <p>
                <b>{t("report_resolution")}:</b> {context.resolution}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ReasonDialog open={!!dialog} title={t("confirm")} action={t("confirm")} onCancel={() => setDialog(null)} onSubmit={doAction} />
    </div>
  );
}

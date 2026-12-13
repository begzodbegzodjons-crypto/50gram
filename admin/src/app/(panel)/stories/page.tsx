"use client";

import { useState } from "react";
import { useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge, Btn } from "@/components/ui";
import { ReasonDialog, Toast, useAction } from "@/components/kit";

type StoryRow = ListRow & {
  caption: string;
  kind: string;
  reports: number;
  status: string;
  expired: boolean;
  createdAt: string;
  author: string;
  authorUsername: string;
};

export default function StoriesPage() {
  const { t } = useLang();
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialog, setDialog] = useState<StoryRow | null>(null);
  const { run, toast } = useAction();

  const del = async (reason: string) => {
    const target = dialog;
    setDialog(null);
    if (!target) return;
    const done = await run(`/api/stories/${target.id}/action`, { op: "ochirish", reason });
    if (done) setRefreshKey((k) => k + 1);
  };

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <h1 className="text-lg font-bold">{t("stories_title")}</h1>
      <DataTable<StoryRow>
        fetchUrl="/api/stories"
        refreshKey={refreshKey}
        searchPlaceholder={t("search")}
        filters={[
          {
            key: "filter",
            label: t("filter"),
            options: [
              { value: "active", label: t("stories_filter_active") },
              { value: "expired", label: t("stories_filter_expired") },
              { value: "reported", label: t("stories_filter_reported") },
            ],
          },
        ]}
        rowActions={(row) => (
          <Btn size="sm" tone="red" disabled={row.status === "ochirilgan"} onClick={() => setDialog(row)}>
            {t("delete")}
          </Btn>
        )}
        columns={[
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          { key: "caption", label: t("messages_col_text"), render: (row) => <span className="block max-w-xs truncate">{row.caption || "—"}</span> },
          { key: "author", label: t("reels_col_author"), render: (row) => (
            <div className="min-w-0">
              <p className="truncate text-sm">{row.author}</p>
              <p className="truncate text-xs text-slate-400">@{row.authorUsername}</p>
            </div>
          ) },
          { key: "kind", label: t("type"), render: (row) => <Badge tone="slate">{row.kind}</Badge> },
          { key: "reports", label: t("reels_col_reports"), render: (row) => (row.reports > 0 ? <span className="font-semibold text-rose-500">{row.reports}</span> : "0") },
          {
            key: "status",
            label: t("status"),
            render: (row) => (row.status === "ochirilgan" ? <Badge tone="red">{t("msg_deleted")}</Badge> : row.expired ? <Badge tone="slate">{t("stories_filter_expired")}</Badge> : <Badge tone="green">{t("stories_filter_active")}</Badge>),
          },
          { key: "createdAt", label: t("created"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.createdAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}</span> },
        ]}
      />
      <ReasonDialog open={!!dialog} title={t("delete")} action={t("confirm")} onCancel={() => setDialog(null)} onSubmit={del} />
    </div>
  );
}

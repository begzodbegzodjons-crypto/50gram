"use client";

import { useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge } from "@/components/ui";

type CallRow = ListRow & {
  kind: string;
  status: string;
  duration: number;
  startedAt: string;
  caller: string;
  callerUsername: string;
  receiver: string;
  receiverUsername: string;
  chat: string;
  quality: string;
};

const STATUS_TONES: Record<string, "green" | "amber" | "red" | "slate"> = {
  tugadi: "green",
  davom: "amber",
  jiringlamoqda: "amber",
  rad: "red",
  o_tkazildi: "slate",
};

export default function CallsPage() {
  const { t } = useLang();

  const dur = (seconds: number): string => {
    if (seconds < 60) return `${seconds} ${t("sec")}`;
    return `${Math.floor(seconds / 60)} ${t("min")} ${seconds % 60} ${t("sec")}`;
  };

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">{t("calls_title")}</h1>
      <DataTable<CallRow>
        fetchUrl="/api/calls"
        searchPlaceholder={t("search")}
        columns={[
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          {
            key: "caller",
            label: t("calls_col_caller"),
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{row.caller}</p>
                <p className="truncate text-xs text-slate-400">@{row.callerUsername}</p>
              </div>
            ),
          },
          {
            key: "receiver",
            label: t("calls_col_receiver"),
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate text-sm">{row.receiver}</p>
                <p className="truncate text-xs text-slate-400">{row.receiverUsername !== "—" ? `@${row.receiverUsername}` : ""}</p>
              </div>
            ),
          },
          { key: "chat", label: t("messages_col_chat"), render: (row) => <span className="max-w-32 truncate">{row.chat}</span> },
          { key: "kind", label: t("type"), render: (row) => <Badge tone="slate">{row.kind === "video" ? t("call_kind_video") : t("call_kind_ovoz")}</Badge> },
          { key: "duration", label: t("calls_col_duration"), render: (row) => <span className="tabular-nums">{dur(row.duration)}</span> },
          { key: "quality", label: t("calls_col_quality"), render: () => <span className="text-slate-400">—</span> },
          {
            key: "status",
            label: t("calls_col_end_reason"),
            render: (row) => <Badge tone={STATUS_TONES[row.status] ?? "slate"}>{t(`call_status_${row.status}`) === `call_status_${row.status}` ? row.status : t(`call_status_${row.status}`)}</Badge>,
          },
          { key: "startedAt", label: t("date"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.startedAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}</span> },
        ]}
      />
    </div>
  );
}

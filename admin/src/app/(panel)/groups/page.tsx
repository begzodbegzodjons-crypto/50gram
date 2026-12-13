"use client";

import { useRouter } from "next/navigation";
import { useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge } from "@/components/ui";

type ChatRow = ListRow & {
  kind: string;
  title: string;
  username: string | null;
  emoji: string;
  avatarColor: string;
  verified: boolean;
  isLive: boolean;
  createdAt: string;
  ownerName: string;
  members: number;
  msgs7: number;
  reports: number;
  public: boolean;
};

export default function GroupsPage() {
  const { t } = useLang();
  const router = useRouter();

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">{t("chats_title")}</h1>
      <DataTable<ChatRow>
        fetchUrl="/api/chats"
        searchPlaceholder={t("search")}
        filters={[
          {
            key: "kind",
            label: t("type"),
            options: [
              { value: "guruh", label: t("chats_kind_guruh") },
              { value: "kanal", label: t("chats_kind_kanal") },
            ],
          },
          {
            key: "sort",
            label: t("filter"),
            options: [
              { value: "biggest", label: t("chats_filter_biggest") },
              { value: "active", label: t("chats_filter_active") },
              { value: "reported", label: t("chats_filter_reported") },
              { value: "newest", label: t("chats_filter_newest") },
            ],
          },
        ]}
        onRowClick={(row) => router.push(`/groups/${row.id}`)}
        columns={[
          {
            key: "title",
            label: t("name"),
            render: (row) => (
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base" style={{ backgroundColor: row.avatarColor }}>
                  {row.emoji}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {row.title} {row.verified ? "✓" : ""} {row.isLive ? <Badge tone="red">LIVE</Badge> : null}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {row.kind === "kanal" ? t("chats_kind_kanal") : t("chats_kind_guruh")} {row.username ? `· @${row.username}` : ""}
                  </p>
                </div>
              </div>
            ),
          },
          { key: "members", label: t("chats_col_members"), render: (row) => <span className="font-semibold tabular-nums">{row.members.toLocaleString("ru-RU")}</span> },
          { key: "msgs7", label: t("chats_col_msgs7"), render: (row) => <span className="tabular-nums">{row.msgs7.toLocaleString("ru-RU")}</span> },
          { key: "ownerName", label: t("chats_col_owner"), render: (row) => <span className="max-w-32 truncate">{row.ownerName}</span> },
          { key: "public", label: t("chats_col_privacy"), render: (row) => <Badge tone={row.public ? "green" : "slate"}>{row.public ? t("chats_public") : t("chats_private")}</Badge> },
          { key: "reports", label: t("reels_col_reports"), render: (row) => (row.reports > 0 ? <Badge tone="red">{row.reports}</Badge> : <span className="text-slate-300">0</span>) },
          { key: "createdAt", label: t("created"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.createdAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "2-digit" })}</span> },
        ]}
      />
    </div>
  );
}

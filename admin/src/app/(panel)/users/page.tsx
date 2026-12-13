"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { UserCell } from "@/components/Shell";
import { Badge, Btn, Card, CardTitle, Empty, Modal, Spinner, StatusDot } from "@/components/ui";
import { countryFlag } from "@/lib/countries";

type UserRow = ListRow & {
  name: string;
  username: string;
  phone: string;
  emoji: string;
  avatarColor: string;
  avatarUrl: string | null;
  verified: boolean;
  createdAt: string;
  lastSeenAt: string;
  online: boolean;
  ban: { kind: string; expiresAt: string | null; reason: string } | null;
  muted: boolean;
  warnings: number;
  reports: number;
  lastCountry: string | null;
  lastCity: string | null;
};

type History = {
  warnings: Array<{ id: number; reason: string; createdAt: string }>;
  bans: Array<{ id: number; kind: string; reason: string; expiresAt: string | null; active: boolean; createdAt: string }>;
  reports: Array<{ id: number; reason: string; status: string; reporter: string; createdAt: string }>;
  ipHistory: Array<{ id: number; ip: string; country: string | null; city: string | null; isp: string | null; device: string | null; createdAt: string }>;
};

export default function UsersPage() {
  const { t } = useLang();
  const router = useRouter();
  const [refreshKey, setRefreshKey] = useState(0);
  const [history, setHistory] = useState<History | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyName, setHistoryName] = useState("");

  const openHistory = async (row: UserRow) => {
    setHistoryName(row.name);
    setHistory(null);
    setHistoryLoading(true);
    try {
      const data = await api<History>(`/api/users/${row.id}/history`);
      if (data.ok) setHistory({ warnings: data.warnings ?? [], bans: data.bans ?? [], reports: data.reports ?? [], ipHistory: data.ipHistory ?? [] });
    } finally {
      setHistoryLoading(false);
    }
  };

  const fmt = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "2-digit" });
  const seen = (iso: string, online: boolean) =>
    online ? (
      <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
        <StatusDot online /> {t("online_now")}
      </span>
    ) : (
      fmt(iso)
    );

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">{t("users_title")}</h1>
      <DataTable<UserRow>
        fetchUrl="/api/users"
        refreshKey={refreshKey}
        searchPlaceholder={t("users_search_hint")}
        filters={[
          {
            key: "filter",
            label: t("filter"),
            options: [
              { value: "new", label: t("users_filter_new") },
              { value: "active", label: t("users_filter_active") },
              { value: "banned", label: t("users_filter_banned") },
              { value: "premium", label: t("users_filter_premium") },
              { value: "suspicious", label: t("users_filter_suspicious") },
            ],
          },
        ]}
        onRowClick={(row) => router.push(`/users/${row.id}`)}
        rowActions={(row) => (
          <Btn size="sm" tone="slate" onClick={() => void openHistory(row)}>
            {t("logs_col_action")}
          </Btn>
        )}
        columns={[
          {
            key: "user",
            label: t("users_col_user"),
            render: (row) => (
              <div className="flex items-center gap-2">
                <UserCell emoji={row.emoji} color={row.avatarColor} name={row.name} username={row.username} url={row.avatarUrl} />
                {row.verified ? <Badge tone="brand">✓</Badge> : null}
              </div>
            ),
          },
          { key: "phone", label: t("users_col_phone"), render: (row) => <span className="tabular-nums">{row.phone}</span> },
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          { key: "createdAt", label: t("users_col_created"), render: (row) => fmt(row.createdAt) },
          { key: "lastSeenAt", label: t("users_col_last_online"), render: (row) => seen(row.lastSeenAt, row.online) },
          {
            key: "country",
            label: t("users_col_country"),
            render: (row) => (row.lastCountry ? `${countryFlag(row.lastCountry)} ${row.lastCountry}${row.lastCity ? " · " + row.lastCity : ""}` : "—"),
          },
          {
            key: "status",
            label: t("users_col_status"),
            render: (row) => (
              <div className="flex flex-wrap gap-1">
                {row.ban ? <Badge tone="red">{t("users_banned")}</Badge> : null}
                {row.muted ? <Badge tone="amber">{t("users_muted")}</Badge> : null}
                {row.warnings > 0 ? <Badge tone="amber">{t("users_warned")} {row.warnings}</Badge> : null}
                {row.reports > 0 ? <Badge tone="slate">{t("dash_reports_count")} {row.reports}</Badge> : null}
                {!row.ban && !row.muted && row.warnings === 0 ? <Badge tone="green">OK</Badge> : null}
              </div>
            ),
          },
        ]}
      />

      {/* To'liq shaxsiy tarix */}
      <Modal open={history !== null || historyLoading} onClose={() => setHistory(null)} title={`${historyName} — ${t("user_personal_history")}`} wide>
        {historyLoading || !history ? (
          <Spinner label={t("loading")} />
        ) : (
          <div className="space-y-4">
            <Card>
              <CardTitle>{t("user_history_bans")}</CardTitle>
              {history.bans.length === 0 ? (
                <Empty text={t("empty")} />
              ) : (
                <div className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                  {history.bans.map((b) => (
                    <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                      <span>
                        <Badge tone={b.kind === "ban" ? "red" : "amber"}>{b.kind === "ban" ? t("users_banned") : t("users_muted")}</Badge>{" "}
                        <span className="text-slate-500">{b.reason}</span>
                      </span>
                      <span className="text-xs text-slate-400">
                        {fmt(b.createdAt)} {b.expiresAt ? `→ ${fmt(b.expiresAt)}` : `(${t("act_ban_forever").toLowerCase()})`} {b.active ? "" : "· olib tashlangan"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <CardTitle>{t("user_history_warnings")}</CardTitle>
              {history.warnings.length === 0 ? (
                <Empty text={t("empty")} />
              ) : (
                <div className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                  {history.warnings.map((w) => (
                    <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                      <span className="text-slate-500">{w.reason}</span>
                      <span className="text-xs text-slate-400">{fmt(w.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <CardTitle>{t("user_history_reports")}</CardTitle>
              {history.reports.length === 0 ? (
                <Empty text={t("empty")} />
              ) : (
                <div className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                  {history.reports.map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                      <span>
                        <Badge tone={r.status === "yechilgan" ? "green" : r.status === "rad" ? "slate" : "amber"}>{r.status}</Badge>{" "}
                        <span className="text-slate-500">{r.reason}</span>
                      </span>
                      <span className="text-xs text-slate-400">
                        {r.reporter} · {fmt(r.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <CardTitle>{t("user_history_logins")}</CardTitle>
              {history.ipHistory.length === 0 ? (
                <Empty text={t("user_no_ip_yet")} />
              ) : (
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-400 dark:border-slate-800">
                        <th className="px-4 py-2">IP</th>
                        <th className="px-4 py-2">{t("ip_country")}</th>
                        <th className="px-4 py-2">{t("ip_city")}</th>
                        <th className="px-4 py-2 hidden sm:table-cell">{t("ip_isp")}</th>
                        <th className="px-4 py-2 hidden md:table-cell">{t("ip_device")}</th>
                        <th className="px-4 py-2">{t("date")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {history.ipHistory.map((ip) => (
                        <tr key={ip.id}>
                          <td className="px-4 py-2 font-mono text-xs">{ip.ip}</td>
                          <td className="px-4 py-2">{ip.country ? `${countryFlag(ip.country)} ${ip.country}` : "—"}</td>
                          <td className="px-4 py-2">{ip.city ?? "—"}</td>
                          <td className="hidden px-4 py-2 sm:table-cell max-w-40 truncate text-xs text-slate-400">{ip.isp ?? "—"}</td>
                          <td className="hidden px-4 py-2 md:table-cell max-w-44 truncate text-xs text-slate-400">{ip.device ?? "—"}</td>
                          <td className="px-4 py-2 text-xs text-slate-400">{fmt(ip.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}
      </Modal>
    </div>
  );
}

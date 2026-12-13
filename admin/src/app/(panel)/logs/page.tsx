"use client";

import { useEffect, useState } from "react";
import { api, useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge, Card, CardTitle, Empty, Spinner } from "@/components/ui";

type LogRow = ListRow & {
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  ip: string;
  country: string;
  city: string;
  createdAt: string;
};

type Attempt = { id: number; ip: string; login: string; success: boolean; createdAt: string };

export default function LogsPage() {
  const { t } = useLang();
  const [logins, setLogins] = useState<Attempt[] | null>(null);

  useEffect(() => {
    void api<{ attempts: Attempt[] }>("/api/logs?mode=logins")
      .then((data) => {
        if (data.ok) setLogins(data.attempts ?? []);
      })
      .catch(() => setLogins([]));
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">{t("logs_title")}</h1>
      <p className="text-xs text-slate-400">
        {t("logs_hint")} — {t("logs_undeletable")}
      </p>

      <DataTable<LogRow>
        fetchUrl="/api/logs"
        searchPlaceholder={t("logs_search_hint")}
        columns={[
          { key: "createdAt", label: t("time"), render: (row) => <span className="whitespace-nowrap text-xs text-slate-400">{new Date(row.createdAt).toLocaleString("ru-RU")}</span> },
          { key: "action", label: t("logs_col_action"), render: (row) => <Badge tone={row.action.startsWith("user_") || row.action.startsWith("report_") ? "red" : row.action.startsWith("ad_") || row.action.startsWith("broadcast") ? "violet" : "slate"}>{row.action}</Badge> },
          {
            key: "target",
            label: t("logs_col_target"),
            render: (row) => (
              <span className="text-xs">
                {row.targetType ? `${row.targetType}#${row.targetId}` : "—"}
                {row.reason ? ` · ${row.reason.slice(0, 60)}` : ""}
              </span>
            ),
          },
          { key: "ip", label: t("logs_col_ip"), render: (row) => <span className="font-mono text-xs">{row.ip || "—"}</span> },
          { key: "geo", label: t("logs_col_geo"), render: (row) => <span className="text-xs text-slate-400">{[row.country, row.city].filter(Boolean).join(" · ") || "—"}</span> },
        ]}
      />

      <Card>
        <CardTitle>{t("logs_login_history")}</CardTitle>
        {logins === null ? (
          <Spinner label={t("loading")} />
        ) : logins.length === 0 ? (
          <Empty text={t("empty")} />
        ) : (
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-400 dark:border-slate-800">
                  <th className="px-4 py-2">{t("time")}</th>
                  <th className="px-4 py-2">{t("login_phone")}</th>
                  <th className="px-4 py-2">{t("logs_col_ip")}</th>
                  <th className="px-4 py-2">{t("status")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logins.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-xs text-slate-400">{new Date(a.createdAt).toLocaleString("ru-RU")}</td>
                    <td className="px-4 py-2 font-mono text-xs">{a.login}</td>
                    <td className="px-4 py-2 font-mono text-xs">{a.ip}</td>
                    <td className="px-4 py-2">{a.success ? <Badge tone="green">{t("logs_action_login")}</Badge> : <Badge tone="red">{t("logs_action_login_failed")}</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

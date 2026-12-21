"use client";

import { useCallback, useEffect, useState } from "react";
import { api, useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { BarsChart, LineChart } from "@/components/charts";
import { Badge, Btn, Card, CardTitle, Stat } from "@/components/ui";

type PaymentRow = ListRow & {
  amount: number;
  currency: string;
  method: string;
  purpose: string;
  status: string;
  createdAt: string;
  user: string;
  username: string;
  subEnd: string | null;
  cancelled: boolean;
  stars: number;
};

type Analytics = {
  series: Array<{ d: string; c: number }>;
  byPurpose: Array<{ p: string; v: number }>;
  paidTotal: number;
  paidCount30: number;
  bestDay: { d: string; c: number };
};

type Totals = { revenue: number; starsSum: number; premiumCount: number; starsCount: number };

export default function PaymentsPage() {
  const { t } = useLang();
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">{t("payments_title")}</h1>
      <AnalyticsSection />
      <DataTable<PaymentRow>
        fetchUrl="/api/payments"
        searchPlaceholder={t("search")}
        filters={[
          {
            key: "purpose",
            label: t("payments_col_purpose"),
            options: [
              { value: "premium", label: t("payments_purpose_premium") },
              { value: "stars", label: t("payments_purpose_stars") },
              { value: "reklama", label: t("payments_purpose_reklama") },
            ],
          },
        ]}
        columns={[
          { key: "id", label: t("id"), render: (row) => <span className="text-xs text-slate-400">#{row.id}</span> },
          {
            key: "user",
            label: t("payments_col_user"),
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{row.user}</p>
                {row.username !== "—" ? <p className="truncate text-xs text-slate-400">@{row.username}</p> : null}
              </div>
            ),
          },
          { key: "amount", label: t("payments_col_amount"), render: (row) => <span className="font-semibold tabular-nums">{row.amount.toLocaleString("ru-RU")} {row.currency}</span> },
          { key: "method", label: t("payments_col_method"), render: (row) => <Badge tone="slate">{row.method}</Badge> },
          { key: "purpose", label: t("payments_col_purpose"), render: (row) => t(`payments_purpose_${row.purpose}`) === `payments_purpose_${row.purpose}` ? row.purpose : t(`payments_purpose_${row.purpose}`) },
          {
            key: "status",
            label: t("payments_col_status"),
            render: (row) =>
              row.cancelled ? <Badge tone="red">{t("payments_sub_cancelled")}</Badge> : row.status === "tolangan" ? <Badge tone="green">{t("payments_active")}</Badge> : <Badge tone="slate">{row.status}</Badge>,
          },
          { key: "subEnd", label: t("payments_sub_end"), render: (row) => (row.subEnd ? new Date(row.subEnd).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "2-digit" }) : "—") },
          { key: "createdAt", label: t("payments_sub_start"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.createdAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "2-digit" })}</span> },
        ]}
      />
    </div>
  );
}

const PURPOSE_LABELS: Record<string, string> = {
  premium: "Premium",
  stars: "Stars",
  reklama: "Reklama",
  boshqa: "Boshqa",
};

/** Umumiy ko'rsatkichlar + interaktiv tushum diagrammalari (7/30 kun). */
function AnalyticsSection() {
  const { t } = useLang();
  const [totals, setTotals] = useState<Totals | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [range, setRange] = useState<7 | 30>(30);

  const load = useCallback(async () => {
    try {
      const data = await api<{ totals?: Totals; analytics?: Analytics; total?: number }>("/api/payments?limit=1");
      if (data.ok && data.totals) setTotals({ ...data.totals, revenue: data.totals.revenue ?? 0 });
      if (data.ok && data.analytics) setAnalytics(data.analytics);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const slice = (arr: Array<{ d: string; c: number }>): Array<{ d: string; c: number }> => arr.slice(-range);

  return (
    <>
      {totals ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          <Stat label={t("payments_total_revenue")} value={totals.revenue.toLocaleString("ru-RU")} tone="green" />
          <Stat label={t("payments_stars_bought")} value={totals.starsSum.toLocaleString("ru-RU")} tone="amber" hint={`${totals.starsCount}`} />
          <Stat label={t("payments_premium")} value={totals.premiumCount} tone="brand" />
          <Stat label={t("pay_avg_check")} value={analytics ? analytics.paidTotal.toLocaleString("ru-RU") : "—"} tone="violet" />
          <Stat label={t("pay_paid_ops")} value={analytics ? analytics.paidCount30.toLocaleString("ru-RU") : "—"} tone="brand" hint={t("pay_days_hint")} />
          <Stat
            label={t("pay_best_day")}
            value={analytics ? `${analytics.bestDay.c.toLocaleString("ru-RU")}` : "—"}
            tone="amber"
            hint={analytics && analytics.bestDay.d !== "—" ? analytics.bestDay.d : undefined}
          />
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardTitle
            right={
              <div className="flex gap-1">
                <Btn size="sm" tone={range === 7 ? "brand" : "slate"} onClick={() => setRange(7)}>
                  {t("dash_days7")}
                </Btn>
                <Btn size="sm" tone={range === 30 ? "brand" : "slate"} onClick={() => setRange(30)}>
                  {t("dash_days30")}
                </Btn>
                <Btn size="sm" tone="slate" onClick={() => void load()}>
                  ⟳
                </Btn>
              </div>
            }
          >
            {t("pay_chart_revenue")}
          </CardTitle>
          <div className="px-2 py-2">
            {analytics && analytics.series.length > 0 ? <LineChart points={slice(analytics.series)} color="#10b981" /> : <p className="px-4 py-10 text-center text-sm text-slate-400">{t("empty")}</p>}
          </div>
        </Card>
        <Card>
          <CardTitle>{t("pay_chart_purpose")}</CardTitle>
          {analytics && analytics.byPurpose.length > 0 ? (
            <BarsChart items={analytics.byPurpose.map((row) => ({ label: PURPOSE_LABELS[row.p] ?? row.p, value: Math.round(row.v) }))} />
          ) : (
            <p className="px-4 py-10 text-center text-sm text-slate-400">{t("empty")}</p>
          )}
        </Card>
      </div>
    </>
  );
}

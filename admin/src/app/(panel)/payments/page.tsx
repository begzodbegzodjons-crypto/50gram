"use client";

import { useEffect, useState } from "react";
import { api, useLang } from "@/components/providers";
import { DataTable, type ListRow } from "@/components/DataTable";
import { Badge, Stat } from "@/components/ui";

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

export default function PaymentsPage() {
  const { t } = useLang();
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">{t("payments_title")}</h1>
      <div className="grid gap-3">
        <TotalsRow />
      </div>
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

function TotalsRow() {
  const { t } = useLang();
  // Umumiy raqamlar API /api/payments javobidan — jadval bilan bir xil manba
  const [totals, setTotals] = useState<{ revenue: number; starsSum: number; premiumCount: number; starsCount: number; total: number } | null>(null);
  return (
    <>
      <TotalsLoader onLoaded={setTotals} />
      {totals ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t("payments_total_revenue")} value={totals.revenue.toLocaleString("ru-RU")} tone="green" />
          <Stat label={t("payments_stars_bought")} value={totals.starsSum.toLocaleString("ru-RU")} tone="amber" hint={`${totals.starsCount}`} />
          <Stat label={t("payments_premium")} value={totals.premiumCount} tone="brand" />
          <Stat label={t("total")} value={totals.total} tone="violet" />
        </div>
      ) : null}
    </>
  );
}

function TotalsLoader({ onLoaded }: { onLoaded: (data: { revenue: number; starsSum: number; premiumCount: number; starsCount: number; total: number }) => void }) {
  useEffect(() => {
    void api<{ totals?: { revenue: number; starsSum: number; premiumCount: number; starsCount: number }; total?: number }>("/api/payments?limit=1")
      .then((data) => {
        if (data.ok && data.totals) onLoaded({ ...data.totals, total: data.total ?? 0 });
      })
      .catch(() => undefined);
  }, [onLoaded]);
  return null;
}

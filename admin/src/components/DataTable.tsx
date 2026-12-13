"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, useLang } from "@/components/providers";
import { Btn, Card, Empty, Pagination, Spinner } from "@/components/ui";

export type Column<T> = {
  key: string;
  label: string;
  render?: (row: T) => React.ReactNode;
  className?: string;
};

export type ListRow = { id: number } & Record<string, unknown>;

/**
 * Universal jadval: qidiruv + filtrlar + sahifalash + qator bosilishi.
 * Ma'lumot har doim server'dan (real DB) keladi — mock yo'q.
 */
export function DataTable<T extends ListRow>({
  fetchUrl,
  columns,
  searchPlaceholder,
  filters,
  onRowClick,
  rowActions,
  refreshKey = 0,
  emptyText,
  buildUrl,
}: {
  fetchUrl: string;
  columns: Array<Column<T>>;
  searchPlaceholder?: string;
  filters?: Array<{ key: string; label: string; options?: Array<{ value: string; label: string }> }>;
  onRowClick?: (row: T) => void;
  rowActions?: (row: T) => React.ReactNode;
  refreshKey?: number;
  emptyText?: string;
  buildUrl?: (base: string, params: Record<string, string>) => string;
}) {
  const { t } = useLang();
  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [filterValues, setFilterValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 400);
    return () => clearTimeout(timer);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const params: Record<string, string> = { page: String(page), limit: String(limit), ...filterValues };
    if (query) params.q = query;
    const url = buildUrl ? buildUrl(fetchUrl, params) : `${fetchUrl}?${new URLSearchParams(params).toString()}`;
    try {
      const data = await api<{ rows?: T[]; total?: number }>(url);
      if (data.ok) {
        setRows(data.rows ?? []);
        setTotal(data.total ?? 0);
      } else {
        setError(data.xato ?? t("error"));
      }
    } catch {
      setError(t("err_network"));
    } finally {
      setLoading(false);
    }
  }, [fetchUrl, page, limit, query, filterValues, buildUrl, t]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const setFilter = (key: string, value: string) => {
    setPage(1);
    setFilterValues((prev) => ({ ...prev, [key]: value }));
  };

  const cols = useMemo(() => (rowActions ? [...columns, { key: "__actions", label: t("actions") }] : columns), [columns, rowActions, t]);

  return (
    <Card>
      <div className="flex flex-col gap-2 border-b border-slate-200 p-3 sm:flex-row sm:items-center dark:border-slate-800">
        <input
          value={q}
          onChange={(e) => {
            setPage(1);
            setQ(e.target.value);
          }}
          placeholder={searchPlaceholder ?? t("search")}
          className="w-full sm:max-w-xs"
          type="search"
        />
        <div className="flex flex-wrap gap-1.5">
          {(filters ?? []).map((f) => (
            <select key={f.key} value={filterValues[f.key] ?? ""} onChange={(e) => setFilter(f.key, e.target.value)} className="max-w-48 py-1.5 text-xs">
              <option value="">{f.label}</option>
              {(f.options ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ))}
        </div>
        <div className="sm:ml-auto sm:pl-2">
          <Btn size="sm" tone="slate" onClick={() => void load()}>
            ⟳
          </Btn>
        </div>
      </div>

      {error ? <Empty text={`${t("error")}: ${error}`} /> : null}
      {loading && rows.length === 0 ? <Spinner label={t("loading")} /> : null}
      {!loading && !error && rows.length === 0 ? <Empty text={emptyText ?? t("empty")} /> : null}

      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400 dark:border-slate-800">
                {cols.map((c) => (
                  <th key={c.key} className={`px-4 py-2.5 font-medium ${c.className ?? ""}`}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`border-b border-slate-100 transition last:border-0 dark:border-slate-800/60 ${onRowClick ? "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50" : "hover:bg-slate-50 dark:hover:bg-slate-800/50"}`}
                >
                  {cols.map((c) => (
                    <td key={c.key} className={`px-4 py-2.5 align-middle ${c.className ?? ""}`}>
                      {c.key === "__actions" ? (
                        <div className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          {rowActions?.(row)}
                        </div>
                      ) : c.render ? (
                        c.render(row)
                      ) : (
                        String(row[c.key] ?? "—")
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Pagination page={page} limit={limit} total={total} onPage={setPage} />
    </Card>
  );
}

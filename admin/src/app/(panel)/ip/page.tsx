"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, useLang } from "@/components/providers";
import { BarsChart } from "@/components/charts";
import { Badge, Btn, Card, CardTitle, Empty, Field, Spinner } from "@/components/ui";
import { ConfirmDialog, Toast, useAction } from "@/components/kit";
import { countryFlag } from "@/lib/countries";
import { DataTable, type ListRow } from "@/components/DataTable";

type IpRow = ListRow & {
  userId: number;
  ip: string;
  country: string | null;
  city: string | null;
  isp: string | null;
  device: string | null;
  createdAt: string;
  userName: string;
  username: string;
  isBlocked: boolean;
};

type IpDetail = {
  ip: string;
  blocked: boolean;
  blockReason: string | null;
  geo: { country: string | null; city: string | null; region: string | null; isp: string | null; asn: number | null; latitude: number | null; longitude: number | null } | null;
  accounts: Array<{ userId: number; name: string; username: string; logins: number; lastSeen: string | null }>;
};

export default function IpPage() {
  const { t } = useLang();
  const router = useRouter();
  const [refreshKey, setRefreshKey] = useState(0);
  const [countries, setCountries] = useState<Array<{ country: string; users: number; events: number }>>([]);
  const [detail, setDetail] = useState<IpDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [searchIp, setSearchIp] = useState("");
  const [confirmBlock, setConfirmBlock] = useState<string | null>(null);
  const [blockReason, setBlockReason] = useState("");
  const [mapSrc, setMapSrc] = useState<string | null>(null);
  const { run, toast, setToast } = useAction();

  const loadCountries = useCallback(async () => {
    try {
      const data = await api<{ countries: Array<{ country: string; users: number; events: number }> }>("/api/ip?mode=countries");
      if (data.ok) setCountries(data.countries ?? []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadCountries();
  }, [loadCountries]);

  const openIp = async (ip: string) => {
    setDetail(null);
    setMapSrc(null);
    setDetailLoading(true);
    try {
      const data = await api<IpDetail>(`/api/ip?mode=ip&q=${encodeURIComponent(ip)}`);
      if (data.ok) {
        setDetail(data as unknown as IpDetail);
        if (data.geo?.latitude != null && data.geo?.longitude != null) {
          setMapSrc(`https://www.openstreetmap.org/export/embed.html?bbox=${data.geo.longitude - 1.2},${data.geo.latitude - 0.8},${data.geo.longitude + 1.2},${data.geo.latitude + 0.8}&layer=mapnik&marker=${data.geo.latitude},${data.geo.longitude}`);
        }
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const doBlock = async () => {
    const ip = confirmBlock;
    setConfirmBlock(null);
    if (!ip) return;
    const done = await run("/api/blocked-ips", { ip, reason: blockReason }, "IP bloklandi");
    if (done) {
      setBlockReason("");
      setRefreshKey((k) => k + 1);
      if (detail?.ip === ip) void openIp(ip);
    }
  };

  const doUnblock = async (ip: string) => {
    try {
      await fetch(`/api/blocked-ips?ip=${encodeURIComponent(ip)}`, { method: "DELETE", headers: { "Content-Type": "application/json" } });
      setToast({ message: "Blok olindi", tone: "ok" });
    } catch {
      setToast({ message: t("err_network"), tone: "err" });
    }
    setRefreshKey((k) => k + 1);
    if (detail?.ip === ip) void openIp(ip);
  };

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">{t("ip_title")}</h1>
        <p className="max-w-xl text-xs text-slate-400">{t("ip_auto_note")}</p>
      </div>

      {/* IP bo'yicha qidirish */}
      <Card className="p-4">
        <div className="flex flex-wrap gap-2">
          <input value={searchIp} onChange={(e) => setSearchIp(e.target.value)} placeholder={t("ip_search_hint")} className="w-full font-mono sm:max-w-xs" />
          <Btn onClick={() => searchIp.trim() && void openIp(searchIp.trim())}>{t("search_btn")}</Btn>
        </div>
      </Card>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>{t("ip_accounts_per_ip")}</CardTitle>
          {detailLoading ? (
            <Spinner label={t("loading")} />
          ) : detail ? (
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-lg font-bold">{detail.ip}</span>
                {detail.blocked ? <Badge tone="red">{t("ip_blocked")}</Badge> : <Badge tone="green">{t("ip_free")}</Badge>}
                {detail.blocked ? (
                  <Btn size="sm" tone="green" onClick={() => void doUnblock(detail.ip)}>
                    {t("ip_unblock")}
                  </Btn>
                ) : (
                  <Btn size="sm" tone="red" onClick={() => setConfirmBlock(detail.ip)}>
                    {t("ip_block")}
                  </Btn>
                )}
              </div>
              {detail.geo ? (
                <p className="text-sm">
                  {countryFlag(detail.geo.country)} {detail.geo.country ?? "—"} · {detail.geo.city ?? "—"} · {detail.geo.region ?? "—"} ·{" "}
                  <span className="text-slate-400">{detail.geo.isp ?? "—"}{detail.geo.asn ? ` (ASN ${detail.geo.asn})` : ""}</span>
                </p>
              ) : null}
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {detail.accounts.map((acc) => (
                  <button key={acc.userId} onClick={() => router.push(`/users/${acc.userId}`)} className="flex w-full flex-wrap items-center justify-between gap-2 px-1 py-2 text-left hover:text-brand-600">
                    <span>
                      <span className="font-medium">{acc.name}</span> <span className="text-xs text-slate-400">@{acc.username} · #{acc.userId}</span>
                    </span>
                    <span className="text-xs text-slate-400">
                      {acc.logins} kirish{acc.lastSeen ? ` · ${new Date(acc.lastSeen).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}` : ""}
                    </span>
                  </button>
                ))}
              </div>
              {mapSrc ? (
                <iframe title="ip-map" src={mapSrc} className="h-64 w-full rounded-xl" loading="lazy" />
              ) : null}
            </div>
          ) : (
            <Empty text={t("ip_search_hint")} />
          )}
        </Card>

        <Card>
          <CardTitle>{t("ip_country_stats")}</CardTitle>
          {countries.length === 0 ? (
            <Empty text={t("empty")} />
          ) : (
            <BarsChart items={countries.slice(0, 12).map((c) => ({ label: `${countryFlag(c.country)} ${c.country}`, value: c.users }))} />
          )}
        </Card>
      </div>

      {/* So'nggi IP faolligi */}
      <DataTable<IpRow>
        fetchUrl="/api/ip"
        refreshKey={refreshKey}
        searchPlaceholder={t("ip_search_hint")}
        columns={[
          { key: "ip", label: "IP", render: (row) => (
            <button className="font-mono text-xs hover:text-brand-600" onClick={() => void openIp(row.ip)}>
              {row.ip} {row.isBlocked ? "🚫" : ""}
            </button>
          ) },
          { key: "user", label: t("ip_user"), render: (row) => (
            <button className="text-left hover:text-brand-600" onClick={() => router.push(`/users/${row.userId}`)}>
              {row.userName} <span className="text-xs text-slate-400">@{row.username}</span>
            </button>
          ) },
          { key: "country", label: t("ip_country"), render: (row) => (row.country ? `${countryFlag(row.country)} ${row.country}` : "—") },
          { key: "city", label: t("ip_city"), render: (row) => row.city ?? "—" },
          { key: "isp", label: t("ip_isp"), className: "hidden sm:table-cell", render: (row) => <span className="max-w-40 truncate text-xs text-slate-400">{row.isp ?? "—"}</span> },
          { key: "device", label: t("ip_device"), className: "hidden md:table-cell", render: (row) => <span className="max-w-44 truncate text-xs text-slate-400">{row.device ?? "—"}</span> },
          { key: "createdAt", label: t("ip_last_seen"), render: (row) => <span className="text-xs text-slate-400">{new Date(row.createdAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}</span> },
        ]}
      />

      <ConfirmDialog
        open={!!confirmBlock}
        danger
        title={t("ip_block")}
        text={`${t("ip_block_confirm")}\nIP: ${confirmBlock ?? ""}`}
        onCancel={() => setConfirmBlock(null)}
        onConfirm={doBlock}
      />
      {confirmBlock ? (
        <div className="fixed bottom-20 left-1/2 z-50 w-full max-w-sm -translate-x-1/2 px-4">
          <Card className="p-3">
            <Field label={t("reason")}>
              <input value={blockReason} onChange={(e) => setBlockReason(e.target.value)} placeholder={t("reason_optional")} className="w-full" />
            </Field>
            <div className="mt-2 flex justify-end gap-2">
              <Btn size="sm" tone="slate" onClick={() => setConfirmBlock(null)}>
                {t("cancel")}
              </Btn>
              <Btn size="sm" tone="red" onClick={doBlock}>
                {t("ip_block")}
              </Btn>
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

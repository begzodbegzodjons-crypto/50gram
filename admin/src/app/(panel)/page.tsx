"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Users, MessageSquare, Phone, Radio, Flag, ShieldAlert, Ban, Megaphone, Send, Eye } from "lucide-react";
import { api, useLang } from "@/components/providers";
import { BarsChart, LineChart } from "@/components/charts";
import { Btn, Card, CardTitle, Empty, Spinner, Stat, StatusDot } from "@/components/ui";
import { UserCell } from "@/components/Shell";

type Dash = {
  today: { users: number; active: number; messages: number; calls: number };
  online: number;
  queues: { reports: number; appeals: number; bans: number };
  more: { activeAds: number; broadcasts: number; liveNow: number };
  charts: { users: Array<{ d: string; c: number }>; messages: Array<{ d: string; c: number }> };
  topGroups: Array<{ id: number; title: string; emoji: string; members: number; msgs: number }>;
  topChannels: Array<{ id: number; title: string; emoji: string; members: number; msgs: number }>;
  topReported: Array<{ userId: number; name: string; username: string; reports: number }>;
};

export default function DashboardPage() {
  const { t } = useLang();
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState("");
  const [range, setRange] = useState<7 | 30>(7);

  const load = useCallback(async () => {
    setError("");
    try {
      const result = await api<Dash>("/api/stats/dashboard");
      if (result.ok) setData(result as unknown as Dash);
      else setError(result.xato ?? t("error"));
    } catch {
      setError(t("err_network"));
    }
  }, [t]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  if (error) return <Empty text={`${t("error")}: ${error}`} />;
  if (!data) return <Spinner label={t("loading")} />;

  const slice = (arr: Array<{ d: string; c: number }>): Array<{ d: string; c: number }> => arr.slice(-range);
  const fmtTime = (iso: string): string => {
    const diff = Date.now() - new Date(iso).getTime();
    if (diff < 60_000) return t("just_now");
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} ${t("minutes_ago")}`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} ${t("hours_ago")}`;
    return new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold">{t("dash_title")}</h1>
        <Btn size="sm" tone="slate" onClick={() => void load()}>
          ⟳
        </Btn>
      </div>

      {/* Bugungi ko'rsatkichlar */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("dash_today_users")} value={data.today.users} icon={<Users size={22} />} tone="brand" />
        <Stat label={t("dash_today_active")} value={data.today.active} icon={<Eye size={22} />} tone="green" hint={`${t("dash_online")}: ${data.online}`} />
        <Stat label={t("dash_today_messages")} value={data.today.messages} icon={<MessageSquare size={22} />} tone="violet" />
        <Stat label={t("dash_today_calls")} value={data.today.calls} icon={<Phone size={22} />} tone="amber" />
      </div>

      {/* Tezkor kartalar */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Link href="/reports">
          <Stat label={t("dash_reports")} value={data.queues.reports} tone="red" icon={<Flag size={20} />} />
        </Link>
        <Link href="/appeals">
          <Stat label={t("dash_appeals")} value={data.queues.appeals} tone="amber" icon={<ShieldAlert size={20} />} />
        </Link>
        <Stat label={t("dash_active_bans")} value={data.queues.bans} tone="brand" icon={<Ban size={20} />} />
        <Stat label={t("dash_new_ads")} value={data.more.activeAds} tone="green" icon={<Megaphone size={20} />} />
        <Stat label={t("dash_broadcasts")} value={data.more.broadcasts} tone="violet" icon={<Send size={20} />} />
        <Stat label={t("dash_live_now")} value={data.more.liveNow} tone="red" icon={<Radio size={20} />} />
      </div>

      {/* O'sish diagrammalari */}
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
              </div>
            }
          >
            {t("dash_growth_users")}
          </CardTitle>
          <div className="px-2 py-2">
            <LineChart points={slice(data.charts.users)} />
          </div>
        </Card>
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
              </div>
            }
          >
            {t("dash_growth_messages")}
          </CardTitle>
          <div className="px-2 py-2">
            <LineChart points={slice(data.charts.messages)} color="#8b5cf6" />
          </div>
        </Card>
      </div>

      {/* Top guruh/kanallar + shikoyatlar */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardTitle>{t("dash_top_groups")}</CardTitle>
          {data.topGroups.length === 0 ? (
            <Empty text={t("empty")} />
          ) : (
            <BarsChart items={data.topGroups.map((g) => ({ label: `${g.emoji} ${g.title}`, value: g.msgs, sub: `${g.members}` }))} />
          )}
        </Card>
        <Card>
          <CardTitle>{t("dash_top_channels")}</CardTitle>
          {data.topChannels.length === 0 ? (
            <Empty text={t("empty")} />
          ) : (
            <BarsChart items={data.topChannels.map((g) => ({ label: `${g.emoji} ${g.title}`, value: g.msgs, sub: `${g.members}` }))} />
          )}
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardTitle>{t("dash_top_reported")}</CardTitle>
          {data.topReported.length === 0 ? (
            <Empty text={t("empty")} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.topReported.map((u) => (
                <Link key={u.userId} href={`/users/${u.userId}`} className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <UserCell emoji="👤" color="#3b82f6" name={u.name} username={u.username} />
                  <span className="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                    {u.reports} {t("dash_reports_count")}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <CardTitle>{t("dash_online")}</CardTitle>
          <div className="flex items-center justify-between px-4 py-6">
            <div className="flex items-center gap-3">
              <StatusDot online />
              <span className="text-4xl font-bold">{data.online.toLocaleString("ru-RU")}</span>
            </div>
            <span className="text-xs text-slate-400">5 min</span>
          </div>
          <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-400 dark:border-slate-800">
            {t("dash_today_active")}: {data.today.active.toLocaleString("ru-RU")} · {t("dash_today_users")}: {data.today.users.toLocaleString("ru-RU")}
          </div>
        </Card>
      </div>
    </div>
  );
}

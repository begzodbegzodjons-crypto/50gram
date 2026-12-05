"use client";

import { useCallback, useEffect, useState } from "react";
import { Avatar, useApp } from "@/components/providers";
import { Icon, type IconName } from "@/components/icons";
import { api, timeAgo } from "@/lib/client";
import { useCall } from "@/components/CallEngine";

/* ================================================================== */
/*  OMMAGA OCHIQ: tizim holati (hech qanday ichki tafsilot yo'q)       */
/* ================================================================== */

export type Health = {
  status: string;
  headline: string;
  responseMs: number;
  callResponseMs: number;
  uptimePct: number;
  callQuality: number;
  protection: string;
  community: number;
  activity: number;
  services: { name: string; state: string; note: string }[];
  assurance: string[];
};

export function StatusClient({ health, ownerHref }: { health: Health; ownerHref?: string }) {
  const [data, setData] = useState<Health>(health);

  const refresh = useCallback(async () => {
    try {
      const res = await api<{ health?: Health }>("/api/mesh");
      if (res.health) setData(res.health);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [refresh]);

  const ok = data.status === "healthy";

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 lg:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Tizim holati</h1>
          <p className="mt-1 text-[13px]" style={{ color: "var(--text-dim)" }}>
            50gram xizmatlarining jonli holati. Ichki tuzilma tafsilotlari xavfsizlik sababli ochiqlanmaydi.
          </p>
        </div>
        <div className="flex gap-2">
          {ownerHref && (
            <a href={ownerHref} className="btn !py-2 text-[12px]">
              <Icon name="lock" size={15} /> Ichki konsol
            </a>
          )}
          <button onClick={refresh} className="btn !py-2 text-[12px]">
            <Icon name="refresh" size={15} /> Yangilash
          </button>
        </div>
      </header>

      <div className="card mb-4 flex flex-wrap items-center gap-4 p-5">
        <span
          className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl"
          style={{ background: ok ? "color-mix(in srgb,#22c55e 16%, transparent)" : "color-mix(in srgb,#ffb020 18%, transparent)", color: ok ? "#22c55e" : "#ffb020" }}
        >
          <Icon name={ok ? "shield" : "clock"} size={26} />
        </span>
        <div className="min-w-[180px] flex-1">
          <p className="font-display text-xl font-bold">{data.headline}</p>
          <p className="text-[12.5px]" style={{ color: "var(--text-dim)" }}>
            So'nggi tekshiruv: {new Date().toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" })} · himoya: {data.protection}
          </p>
        </div>
        <span className="chip" style={{ color: ok ? "#22c55e" : "#ffb020" }}>
          <i className="h-1.5 w-1.5 rounded-full" style={{ background: "currentColor" }} /> {ok ? "barqaror" : "tekshirilmoqda"}
        </span>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { k: "Javob tezligi", v: `${data.responseMs} ms`, icon: "bolt" as IconName },
          { k: "Qo'ng'iroq sifati", v: `${data.callQuality}/100`, icon: "phone" as IconName },
          { k: "Barqarorlik", v: `${data.uptimePct}%`, icon: "clock" as IconName },
          { k: "Jamoa", v: `${data.community}`, icon: "users" as IconName },
        ].map((s) => (
          <div key={s.k} className="card px-4 py-3">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.09em]" style={{ color: "var(--text-mute)" }}>
              <Icon name={s.icon} size={12} style={{ color: "var(--accent)" }} /> {s.k}
            </p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums">{s.v}</p>
          </div>
        ))}
      </div>

      <div className="card mb-4 divide-y" style={{ borderColor: "var(--border)" }}>
        {data.services.map((s) => (
          <div key={s.name} className="flex items-center gap-3 px-4 py-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>
              <Icon name="check" size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-bold">{s.name}</p>
              <p className="text-[11.5px]" style={{ color: "var(--text-dim)" }}>{s.note}</p>
            </div>
            <span className="chip !text-[10px]" style={{ color: "#22c55e" }}>ishlayapti</span>
          </div>
        ))}
      </div>

      <div className="card p-5">
        <p className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>
          <Icon name="lock" size={13} style={{ color: "var(--accent)" }} /> Maxfiylik kafolati
        </p>
        <ul className="space-y-2 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
          {data.assurance.map((a) => (
            <li key={a} className="flex gap-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full" style={{ background: "var(--accent)" }} />
              {a}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ================================================================== */
/*  OMMAGA OCHIQ: qo'ng'iroq sifati                                    */
/* ================================================================== */

export type CallQuality = {
  headline: string;
  quality: number;
  responseMs: number;
  autoHeals: number;
  totalCalls: number;
  history: { id: string; kind: string; quality: number; durationHint: string; when: string }[];
  guarantees: string[];
};

export function CallQualityClient({ quality, people, ownerHref }: { quality: CallQuality; people: { id: string; name: string; username: string; avatarUrl: string | null; status: string }[]; ownerHref?: string }) {
  const { user, toast } = useApp();
  const call = useCall();

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-2xl font-bold">Qo'ng'iroqlar</h1>
        <p className="mt-1 text-[13px]" style={{ color: "var(--text-dim)" }}>
          Ovozli va video qo'ng'iroqlar. Tarmoq yomonlashsa ham aloqa uzilmaydi — tizim o'zini o'zi tiklaydi.
        </p>
        {ownerHref && (
          <a href={ownerHref} className="btn mt-3 !py-2 text-[12px]">
            <Icon name="lock" size={15} /> Ichki media konsoli
          </a>
        )}
      </header>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { k: "Sifat", v: `${quality.quality}/100`, icon: "shield" as IconName },
          { k: "Javob", v: `${quality.responseMs} ms`, icon: "bolt" as IconName },
          { k: "Avto-tiklash", v: quality.autoHeals, icon: "refresh" as IconName },
          { k: "Qo'ng'iroqlarim", v: quality.totalCalls, icon: "phone" as IconName },
        ].map((s) => (
          <div key={s.k} className="card px-4 py-3">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.09em]" style={{ color: "var(--text-mute)" }}>
              <Icon name={s.icon} size={12} style={{ color: "var(--accent)" }} /> {s.k}
            </p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums">{s.v}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="card p-4">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Kimga qo'ng'iroq qilamiz</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {people.map((p) => (
              <div key={p.id} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
                <Avatar name={p.name} src={p.avatarUrl} size={38} status={p.status} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">{p.name}</p>
                  <p className="truncate text-[10.5px]" style={{ color: "var(--text-mute)" }}>@{p.username}</p>
                </div>
                <button
                  onClick={() => (p.id === user?.id ? toast("O'zingizga qo'ng'iroq qilib bo'lmaydi", "err") : call.start(p, "audio"))}
                  className="btn !px-2 !py-1.5"
                  title="Ovozli"
                >
                  <Icon name="phone" size={14} />
                </button>
                <button
                  onClick={() => (p.id === user?.id ? toast("O'zingizga qo'ng'iroq qilib bo'lmaydi", "err") : call.start(p, "video"))}
                  className="btn btn-primary !px-2 !py-1.5"
                  title="Video"
                >
                  <Icon name="video" size={14} />
                </button>
              </div>
            ))}
          </div>

          {quality.history.length > 0 && (
            <>
              <p className="mb-2 mt-5 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>So'nggi qo'ng'iroqlarim</p>
              <div className="space-y-1.5">
                {quality.history.map((h) => (
                  <div key={h.id} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                    <Icon name={h.kind === "Video" ? "video" : "phone"} size={15} style={{ color: "var(--accent)" }} />
                    <span className="text-[12.5px] font-semibold">{h.kind}</span>
                    <span className="text-[11px]" style={{ color: "var(--text-mute)" }}>{timeAgo(h.when)} · {h.durationHint}</span>
                    <span className="ml-auto chip !text-[10px]" style={{ color: h.quality > 70 ? "var(--accent)" : "#ffb020" }}>sifat {h.quality}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="space-y-4">
          <div className="card p-4">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Kafolatlar</p>
            <ul className="space-y-2 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
              {quality.guarantees.map((g) => (
                <li key={g} className="flex gap-2">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full" style={{ background: "var(--accent)" }} />
                  {g}
                </li>
              ))}
            </ul>
          </div>
          <div className="card p-4">
            <p className="mb-1 flex items-center gap-1.5 text-[12.5px] font-bold">
              <Icon name="sparkle" size={14} style={{ color: "var(--accent)" }} /> Aqlli tiklash faol
            </p>
            <p className="text-[11.5px] leading-relaxed" style={{ color: "var(--text-dim)" }}>
              Ulanish yomonlashganda sifat avtomatik moslashadi, uzilishda esa qo'ng'iroq o'zi qayta ulanadi. Siz faqat gapirishda
              davom etasiz.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

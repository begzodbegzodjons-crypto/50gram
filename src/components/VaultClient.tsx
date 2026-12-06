"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/providers";
import { Icon, type IconName } from "@/components/icons";
import { api } from "@/lib/client";


type VaultData = {
  owner: boolean;
  hint?: string;
  architecture?: { id: string; icon: string; title: string; secret: boolean; points: string[] }[];
  mesh?: { meta: Record<string, unknown>; summary: Record<string, number>; nodes: { id: string; city: string; provider: string; status: string; loadPct: number; shards: string[]; latencyMs: number; mediaRole?: "media" | "display-only" }[] };
  turn?: { summary: Record<string, number>; relays: { id: string; name: string; host: string; port: number; protocol: string; transport: string; city: string; provider: string; loadPct: number; activeSessions: number; capacityConcurrent: number; rttMs: number; role?: "media" | "display-only" }[] };
  ledger?: { total: number; size: number; avgLatency: number; shards: number };
  legacy?: { users: number; migrated: number; chats: number; messages: number; posts: number; follows: number };
  integrity?: { checked: number; total: number; integrity: number; brokenAt: number | null };
  blocks?: { height: number; hash: string; prevHash: string; merkleRoot: string; shardId: string; nodeId: string; kind: string; latencyMs: number; sizeBytes: number; sealedAt: string }[];
};

export function VaultClient() {
  const router = useRouter();
  const { user, toast } = useApp();
  const [data, setData] = useState<VaultData | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"architecture" | "mesh" | "media" | "ledger" | "export">("architecture");

  const load = useCallback(async () => {
    try {
      setData(await api<VaultData>("/api/vault"));
    } catch {
      setData({ owner: false });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function unlock() {
    setBusy(true);
    try {
      const res = await api<VaultData>("/api/vault", { method: "POST", body: { action: "unlock", key } });
      setData(res);
      setKey("");
      if (res.owner) toast("Vault ochildi — bu bo'lim faqat sizga ko'rinadi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Kalit qabul qilinmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function lock() {
    await api("/api/vault", { method: "POST", body: { action: "lock" } }).catch(() => undefined);
    setData({ owner: false });
    toast("Vault qulflandi", "info");
  }

  if (!data || !data.owner) {
    return (
      <div className="mx-auto grid max-w-md place-items-center px-4 py-20">
        <div className="card w-full p-7 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl" style={{ background: "color-mix(in srgb,var(--accent) 14%, transparent)", color: "var(--accent)" }}>
            <Icon name="lock" size={26} />
          </span>
          <h1 className="mt-4 font-display text-xl font-bold">Maxfiy bo'lim</h1>
          <p className="mt-1.5 text-[13px]" style={{ color: "var(--text-dim)" }}>
            {data?.hint ?? "Bu bo'lim faqat loyiha egasi uchun. Maxfiy kalitni kiriting."}
          </p>
          <input
            type="password"
            className="input mt-5 text-center font-mono"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && unlock()}
            placeholder="••••••••••••"
          />
          <button onClick={unlock} disabled={busy || key.length < 4} className="btn btn-primary mt-3 w-full !py-3">
            <Icon name="shield" size={16} /> {busy ? "Tekshirilmoqda…" : "Vault'ni ochish"}
          </button>
          <button onClick={() => router.push("/app/settings")} className="btn btn-ghost mt-2 w-full !py-2 text-[12.5px]">
            Sozlamalarga qaytish
          </button>
          <p className="mt-4 text-[10.5px]" style={{ color: "var(--text-mute)" }}>
            Noto'g'ri urinishlar qayd etiladi. Kalit faqat server tarafda tekshiriladi.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-6">
      <div className="mb-4 flex items-center gap-3 rounded-2xl border px-4 py-3" style={{ borderColor: "color-mix(in srgb,var(--danger) 40%, transparent)", background: "color-mix(in srgb,var(--danger) 8%, transparent)" }}>
        <Icon name="lock" size={18} style={{ color: "var(--danger)" }} />
        <p className="text-[12.5px] font-semibold" style={{ color: "var(--danger)" }}>
          MAXFIY · loyiha egasi paneli. Bu ma'lumotlarni hech kim bilan ulashmang va skrinshot qoldirmang.
        </p>
        <Link href="/app/diagnostics" className="btn ml-auto !py-1.5 text-[12px]">
          <Icon name="bolt" size={14} /> Diagnostika
        </Link>
        <button onClick={lock} className="btn !py-1.5 text-[12px]">
          <Icon name="logout" size={14} /> Qulflash
        </button>
      </div>

      <header className="mb-5">
        <h1 className="font-display text-2xl font-bold">Vault — ichki arxitektura</h1>
        <p className="mt-1 text-[13px]" style={{ color: "var(--text-dim)" }}>
          Tizim qanday qurilgani, infratuzilma va media dvigateli tafsilotlari — faqat shu yerda.
        </p>
      </header>

      <div className="mb-4 flex flex-wrap gap-2">
        {([
          ["architecture", "Arxitektura", "layers"],
          ["mesh", "To'r", "mesh"],
          ["media", "Media dvigatel", "video"],
          ["ledger", "Ledger", "database"],
          ["export", "Eksport", "cube"],
        ] as const).map(([k, label, icon]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className="flex items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-semibold transition-colors"
            style={tab === k ? { background: "var(--accent)", color: "var(--accent-ink)" } : { background: "var(--surface-2)", color: "var(--text-dim)" }}
          >
            <Icon name={icon} size={15} /> {label}
          </button>
        ))}
      </div>

      {data.legacy && (
        <div className="card mb-4 flex flex-wrap items-center gap-4 p-4">
          <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: "color-mix(in srgb,var(--accent) 14%, transparent)", color: "var(--accent)" }}>
            <Icon name="database" size={19} />
          </span>
          <div className="min-w-[200px] flex-1">
            <p className="text-[13px] font-bold">Legacy migratsiya (avvalgi baza)</p>
            <p className="text-[11.5px]" style={{ color: "var(--text-dim)" }}>
              {data.legacy.migrated} foydalanuvchi ko'chirilgan · {data.legacy.messages} xabar · {data.legacy.chats} chat · {data.legacy.posts} post
            </p>
          </div>
          <button
            onClick={async () => {
              const r = await api<{ import?: { imported: boolean; users: number } }>("/api/vault", { method: "POST", body: { action: "import" } });
              toast(r.import?.imported ? `Import bajarildi: ${r.import.users} foydalanuvchi` : "Import allaqachon bajarilgan", "ok");
              load();
            }}
            className="btn !py-2 text-[12px]"
          >
            <Icon name="refresh" size={14} /> Importni tekshirish
          </button>
        </div>
      )}

      {tab === "architecture" && (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.architecture?.map((a) => (
            <article key={a.id} className="card p-5">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>
                  <Icon name={a.icon as IconName} size={17} />
                </span>
                <h3 className="text-[15px] font-bold">{a.title}</h3>
                {a.secret && <span className="chip ml-auto !text-[9px]" style={{ color: "var(--danger)", borderColor: "color-mix(in srgb,var(--danger) 35%, transparent)" }}>MAXFIY</span>}
              </div>
              <ul className="mt-3 space-y-2 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
                {a.points.map((p) => (
                  <li key={p} className="flex gap-2">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full" style={{ background: "var(--accent)" }} />
                    <span className="leading-relaxed">{p}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      {tab === "mesh" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              ["Tugunlar", data.mesh?.summary.nodeCount ?? 0],
              ["Shardlar", data.mesh?.summary.shardCount ?? 0],
              ["O'rtacha javob", `${data.mesh?.summary.avgLatency ?? 0} ms`],
              ["Yuklama", data.mesh?.summary.totalServed ?? 0],
            ].map(([k, v]) => (
              <div key={String(k)} className="card px-4 py-3">
                <p className="text-[10px] uppercase tracking-[0.09em]" style={{ color: "var(--text-mute)" }}>{k}</p>
                <p className="font-display text-xl font-bold tabular-nums">{v}</p>
              </div>
            ))}
          </div>
          <div className="card overflow-hidden">
            <table className="w-full text-left text-[12.5px]">
              <thead style={{ background: "var(--surface-2)" }}>
                <tr className="text-[10.5px] uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
                  <th className="px-4 py-3">Tugun</th>
                  <th className="px-4 py-3">Provayder</th>
                  <th className="px-4 py-3">Shardlar</th>
                  <th className="px-4 py-3">Yuk</th>
                  <th className="px-4 py-3">Holat</th>
                </tr>
              </thead>
              <tbody>
                {data.mesh?.nodes.map((n) => (
                  <tr key={n.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                    <td className="px-4 py-2.5 font-mono text-[11.5px]">{n.id} · {n.city}</td>
                    <td className="px-4 py-2.5">
                      {n.provider}{" "}
                      {n.mediaRole === "display-only" && (
                        <span className="ml-1 rounded px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: "rgba(255,176,32,.16)", color: "#ffb020" }} title="Bu tugun faqat vizualizatsiya — real media quvvati emas">VIZUAL</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px]" style={{ color: "var(--text-dim)" }}>{n.shards.join(", ")}</td>
                    <td className="px-4 py-2.5 tabular-nums">{Math.round(n.loadPct)}%</td>
                    <td className="px-4 py-2.5">{n.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Link href="/app/console/mesh" className="btn w-fit !py-2 text-[12.5px]">To'liq to'r konsolini ochish <Icon name="chevron" size={14} /></Link>
        </div>
      )}

      {tab === "media" && (
        <div className="space-y-4">
          <div className="card overflow-hidden">
            <table className="w-full text-left text-[12.5px]">
              <thead style={{ background: "var(--surface-2)" }}>
                <tr className="text-[10.5px] uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
                  <th className="px-4 py-3">Relay</th>
                  <th className="px-4 py-3">Host</th>
                  <th className="px-4 py-3">Transport</th>
                  <th className="px-4 py-3">Seans</th>
                  <th className="px-4 py-3">RTT</th>
                  <th className="px-4 py-3">Yuk</th>
                </tr>
              </thead>
              <tbody>
                {data.turn?.relays.map((r) => (
                  <tr key={r.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                    <td className="px-4 py-2.5">
                      {r.name}{" "}
                      {r.role === "display-only" && (
                        <span className="ml-1 rounded px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: "rgba(255,176,32,.16)", color: "#ffb020" }} title="Display-only: bu relay haqiqiy TURN host emas — ICE ro'yxatiga kirmaydi">VIZUAL</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px]" style={{ color: "var(--text-dim)" }}>{r.host}:{r.port}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{r.transport}/{r.protocol}</td>
                    <td className="px-4 py-2.5 tabular-nums">{r.activeSessions}/{r.capacityConcurrent}</td>
                    <td className="px-4 py-2.5 tabular-nums">{r.rttMs} ms</td>
                    <td className="px-4 py-2.5 tabular-nums">{Math.round(r.loadPct)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Link href="/app/console/media" className="btn w-fit !py-2 text-[12.5px]">MediaGrid konsolini ochish <Icon name="chevron" size={14} /></Link>
        </div>
      )}

      {tab === "ledger" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
              <p className="text-sm font-bold">Blok zanjiri (ichki)</p>
              <span className="chip !text-[10px]">{data.integrity?.integrity}% yaxlit</span>
            </div>
            <div className="divide-y" style={{ borderColor: "var(--border)" }}>
              {data.blocks?.map((b) => (
                <div key={b.height} className="px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <span className="font-display text-[12px] font-bold">#{b.height}</span>
                    <span className="chip !py-0 !text-[9.5px]">{b.shardId}</span>
                    <span className="ml-auto text-[10.5px]" style={{ color: "var(--text-mute)" }}>{b.nodeId} · {b.latencyMs}ms</span>
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px]" style={{ color: "var(--accent)" }}>{b.hash}</p>
                  <p className="truncate font-mono text-[10px]" style={{ color: "var(--text-mute)" }}>merkle {b.merkleRoot.slice(0, 32)}… ← {b.prevHash.slice(0, 20)}…</p>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            {[
              ["Jami blok", data.ledger?.total ?? 0],
              ["Hajm", `${Math.round((data.ledger?.size ?? 0) / 1024)} KB`],
              ["O'rtacha muhrlash", `${Math.round(data.ledger?.avgLatency ?? 0)} ms`],
              ["Faol shard", data.ledger?.shards ?? 0],
              ["Tekshirilgan", `${data.integrity?.checked ?? 0}/${data.integrity?.total ?? 0}`],
            ].map(([k, v]) => (
              <div key={String(k)} className="card px-4 py-3">
                <p className="text-[10px] uppercase tracking-[0.09em]" style={{ color: "var(--text-mute)" }}>{k}</p>
                <p className="font-display text-lg font-bold tabular-nums">{v}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "export" && (
        <div className="card p-5">
          <h3 className="font-display text-base font-bold">Ichki hisobotni eksport qilish</h3>
          <p className="mt-1 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
            Arxitektura, tugunlar, relaylar va ledger holati — bitta JSON faylda. Fayl faqat sizda qolsin.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={() => {
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `50gram-vault-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
                toast("Hisobot yuklab olindi", "ok");
              }}
              className="btn btn-primary !py-2 text-[12.5px]"
            >
              <Icon name="cube" size={15} /> JSON yuklab olish
            </button>
            <button onClick={lock} className="btn !py-2 text-[12.5px]">
              <Icon name="lock" size={15} /> Vault'ni qulflash
            </button>
          </div>
          <div className="mt-5 rounded-xl p-4" style={{ background: "var(--surface-2)" }}>
            <p className="text-[12px] font-bold">Ochiqlamaslik qoidalari</p>
            <ul className="mt-2 space-y-1.5 text-[11.5px]" style={{ color: "var(--text-dim)" }}>
              <li>· Foydalanuvchilarga faqat agregat holat raqamlari ko'rsatiladi.</li>
              <li>· Provayder, host, shard, hash va konsensus tafsilotlari API javoblaridan olib tashlangan.</li>
              <li>· Vault kaliti server muhitida (OWNER_KEY) saqlanadi va mijozga yuborilmaydi.</li>
            </ul>
          </div>
        </div>
      )}

    </div>
  );
}

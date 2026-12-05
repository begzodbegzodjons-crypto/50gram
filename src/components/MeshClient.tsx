"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { MeshWeb } from "@/components/MeshWeb";
import { Modal, Segmented, useApp } from "@/components/providers";
import { api, formatBytes, formatCount, timeAgo } from "@/lib/client";
import type { BlockDTO, NodeDTO } from "@/lib/types";

type Snapshot = {
  meta: { epoch: number; simulatedUsers: number; realUsers: number; load: number; consensus: string; version: string };
  nodes: NodeDTO[];
  summary: {
    nodeCount: number;
    totalCapacity: number;
    totalServed: number;
    avgLatency: number;
    avgUptime: number;
    shardCount: number;
    byProvider: Record<string, number>;
    healthy: number;
    syncing: number;
  };
  ledger: { total: number; size: number; avgLatency: number; shards: number; nodesUsed: number };
  integrity: { checked: number; total: number; integrity: number; brokenAt: number | null };
  blocks: BlockDTO[];
  totals: { users: number; messages: number; posts: number; chats: number };
  rule: string;
};

const PROVIDER_META: Record<string, { color: string; icon: IconName; label: string }> = {
  cloudflare: { color: "#f6821f", icon: "cloud", label: "Cloudflare Workers" },
  tidb: { color: "#ff4d6d", icon: "database", label: "TiDB Cloud" },
  github: { color: "#a06bff", icon: "github", label: "GitHub Actions" },
};

export function MeshClient({ initial }: { initial: Snapshot }) {
  const { toast } = useApp();
  const [snap, setSnap] = useState<Snapshot>(initial);
  const [tab, setTab] = useState<"map" | "nodes" | "ledger" | "stack">("map");
  const [selected, setSelected] = useState<NodeDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [scaleInput, setScaleInput] = useState(1000);
  const [verifying, setVerifying] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await api<Snapshot>("/api/mesh");
      setSnap(res);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setInterval(refresh, 10000);
    return () => clearInterval(t);
  }, [refresh]);

  async function rebalance() {
    setBusy(true);
    try {
      await api<{ ok: boolean }>("/api/mesh", { method: "POST", body: { action: "rebalance" } });
      await refresh();
      toast("Yuklama qayta taqsimlandi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Xatolik", "err");
    } finally {
      setBusy(false);
    }
  }

  async function scale(add: number) {
    setBusy(true);
    try {
      const res = await api<{ created: string[] }>("/api/mesh", { method: "POST", body: { action: "scale", addUsers: add } });
      await refresh();
      toast(res.created.length ? `+${formatCount(add)} foydalanuvchi · ${res.created.length} yangi tugun ochildi` : `+${formatCount(add)} foydalanuvchi qo'shildi`, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Xatolik", "err");
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setVerifying(true);
    try {
      const res = await api<{ integrity: Snapshot["integrity"] }>("/api/mesh", { method: "POST", body: { action: "verify" } });
      setSnap((s) => ({ ...s, integrity: res.integrity }));
      toast(
        res.integrity.integrity === 100
          ? `Zanjir yaxlit: ${res.integrity.checked} blok qayta hisoblandi`
          : `Buzilish topildi: blok #${res.integrity.brokenAt}`,
        res.integrity.integrity === 100 ? "ok" : "err",
      );
    } finally {
      setVerifying(false);
    }
  }

  const providerStats = useMemo(() => Object.entries(snap.summary.byProvider), [snap.summary.byProvider]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            O'rgimchak to'ri
            <span className="chip !text-[10px]" style={{ color: "var(--accent)" }}>WebMesh · epoch {snap.meta.epoch}</span>
          </h1>
          <p className="mt-1 max-w-2xl text-[13px]" style={{ color: "var(--text-dim)" }}>
            {snap.rule}. Yuklama: <b style={{ color: "var(--text)" }}>{formatCount(snap.meta.load)}</b> foydalanuvchi ·{" "}
            <b style={{ color: "var(--text)" }}>{snap.summary.nodeCount}</b> tugun ·{" "}
            <b style={{ color: "var(--text)" }}>{snap.summary.shardCount}</b> shard ·{" "}
            <b style={{ color: "var(--text)" }}>{formatCount(snap.ledger.total)}</b> blok
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={refresh} className="btn !py-2 text-[12px]">
            <Icon name="refresh" size={15} /> Yangilash
          </button>
          <button onClick={rebalance} disabled={busy} className="btn !py-2 text-[12px]">
            <Icon name="layers" size={15} /> Qayta taqsimlash
          </button>
          <button onClick={verify} disabled={verifying} className="btn btn-primary !py-2 text-[12px]">
            <Icon name="shield" size={15} /> {verifying ? "Tekshirilmoqda…" : "Zanjirni tekshirish"}
          </button>
        </div>
      </header>

      {/* KPI */}
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[
          { k: "Tugunlar", v: snap.summary.nodeCount, hint: `${snap.summary.healthy} sog'lom · ${snap.summary.syncing} sinxron`, icon: "mesh" as IconName },
          { k: "Yaxlitlik", v: `${snap.integrity.integrity}%`, hint: `${snap.integrity.checked}/${snap.integrity.total} blok`, icon: "shield" as IconName },
          { k: "O'rtacha javob", v: `${snap.summary.avgLatency} ms`, hint: "edge → shard", icon: "bolt" as IconName },
          { k: "Uptime", v: `${snap.summary.avgUptime}%`, hint: "30 kunlik o'rtacha", icon: "clock" as IconName },
          { k: "Ledger hajmi", v: formatBytes(snap.ledger.size), hint: `${snap.ledger.shards} shard'da`, icon: "database" as IconName },
          { k: "Sig'im", v: formatCount(snap.summary.totalCapacity), hint: `${formatCount(snap.summary.totalServed)} band`, icon: "cube" as IconName },
        ].map((s) => (
          <div key={s.k} className="card px-4 py-3">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.09em]" style={{ color: "var(--text-mute)" }}>
              <Icon name={s.icon} size={12} style={{ color: "var(--accent)" }} /> {s.k}
            </p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums">{s.v}</p>
            <p className="text-[10.5px]" style={{ color: "var(--text-dim)" }}>{s.hint}</p>
          </div>
        ))}
      </div>

      {/* Simulyator */}
      <div className="card mb-5 flex flex-wrap items-center gap-3 p-4">
        <div className="min-w-[220px] flex-1">
          <p className="text-[13px] font-bold">O'sish simulyatori</p>
          <p className="text-[11.5px]" style={{ color: "var(--text-dim)" }}>
            Foydalanuvchi qo'shing — to'r avtomatik kengayadi va yangi tugunlar ochiladi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[500, 1000, 5000, 25000].map((n) => (
            <button key={n} onClick={() => scale(n)} disabled={busy} className="btn !px-3 !py-1.5 text-[12px]">
              +{formatCount(n)}
            </button>
          ))}
          <div className="flex items-center gap-1">
            <input type="number" min={0} value={scaleInput} onChange={(e) => setScaleInput(Number(e.target.value))} className="input !w-28 !py-1.5 text-[12px]" />
            <button onClick={() => scale(scaleInput)} disabled={busy} className="btn btn-primary !px-3 !py-1.5 text-[12px]">
              Qo'shish
            </button>
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "map" as const, label: "To'r xaritasi", icon: "mesh" as IconName },
            { value: "nodes" as const, label: "Tugunlar", icon: "cube" as IconName },
            { value: "ledger" as const, label: "Ledger", icon: "database" as IconName },
            { value: "stack" as const, label: "Stack", icon: "layers" as IconName },
          ]}
        />
        <div className="flex gap-3 text-[11px]" style={{ color: "var(--text-dim)" }}>
          {providerStats.map(([p, c]) => (
            <span key={p} className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full" style={{ background: PROVIDER_META[p]?.color }} />
              {PROVIDER_META[p]?.label ?? p}: <b style={{ color: "var(--text)" }}>{c}</b>
            </span>
          ))}
        </div>
      </div>

      {tab === "map" && (
        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="card relative overflow-hidden p-2">
            <MeshWeb nodes={snap.nodes} className="h-[520px] w-full" onSelect={(n) => setSelected(n as unknown as NodeDTO)} />
            <p className="px-3 pb-2 text-[11px]" style={{ color: "var(--text-mute)" }}>
              Tugun ustiga bosing — batafsil ma'lumot. Chiziqlar shard-replikatsiya kanallarini, harakatlanuvchi nuqtalar tranzaksiya paketlarini ko'rsatadi.
            </p>
          </div>
          <div className="space-y-4">
            <div className="card p-4">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Shard taqsimoti</p>
              <div className="space-y-2">
                {snap.nodes.slice(0, 8).map((n) => (
                  <div key={n.id}>
                    <div className="mb-1 flex items-center justify-between text-[11.5px]">
                      <span className="font-semibold">{n.city}</span>
                      <span style={{ color: "var(--text-mute)" }}>
                        {formatCount(n.usersServed)} / {formatCount(n.capacityUsers)}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
                      <span
                        className="block h-full rounded-full transition-all duration-700"
                        style={{ width: `${Math.min(100, n.loadPct)}%`, background: n.loadPct > 85 ? "var(--danger)" : `linear-gradient(90deg, var(--accent), ${PROVIDER_META[n.provider]?.color ?? "var(--accent-2)"})` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card p-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Konsensus</p>
              <p className="font-display text-lg font-bold">{snap.meta.consensus}</p>
              <p className="mt-1 text-[12px]" style={{ color: "var(--text-dim)" }}>
                Har bir yozuv {snap.summary.shardCount} shard'dan kamida uchtasiga replikatsiya qilinadi, so'ng merkle ildizi orqali bosh zanjirga
                muhrlanadi. Versiya: <span className="font-mono">{snap.meta.version}</span>
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {[
                  ["Xabar", formatCount(snap.totals.messages)],
                  ["Post", formatCount(snap.totals.posts)],
                  ["Chat", formatCount(snap.totals.chats)],
                  ["Foydalanuvchi", formatCount(snap.totals.users + snap.meta.simulatedUsers)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                    <p className="font-display text-base font-bold">{v}</p>
                    <p className="text-[10px] uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "nodes" && (
        <div className="card overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-[12.5px]">
              <thead style={{ background: "var(--surface-2)" }}>
                <tr className="text-[10.5px] uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
                  <th className="px-4 py-3 font-bold">Tugun</th>
                  <th className="px-4 py-3 font-bold">Provayder</th>
                  <th className="px-4 py-3 font-bold">Rol</th>
                  <th className="px-4 py-3 font-bold">Shardlar</th>
                  <th className="px-4 py-3 font-bold">Yuklama</th>
                  <th className="px-4 py-3 font-bold">Ping</th>
                  <th className="px-4 py-3 font-bold">Uptime</th>
                  <th className="px-4 py-3 font-bold">Holat</th>
                </tr>
              </thead>
              <tbody>
                {snap.nodes.map((n) => (
                  <tr key={n.id} onClick={() => setSelected(n)} className="cursor-pointer border-t transition-colors hover:bg-[var(--surface-2)]" style={{ borderColor: "var(--border)" }}>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{n.name}</p>
                      <p className="text-[10.5px]" style={{ color: "var(--text-mute)" }}>{n.region} · {n.country}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="chip !py-0.5 !text-[10.5px]" style={{ color: PROVIDER_META[n.provider]?.color }}>
                        <Icon name={PROVIDER_META[n.provider]?.icon ?? "cloud"} size={11} /> {n.provider}
                      </span>
                    </td>
                    <td className="px-4 py-3 uppercase" style={{ color: "var(--text-dim)" }}>{n.role}</td>
                    <td className="px-4 py-3 font-mono text-[11px]" style={{ color: "var(--text-dim)" }}>{n.shards.join(", ")}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
                          <span className="block h-full rounded-full" style={{ width: `${Math.min(100, n.loadPct)}%`, background: n.loadPct > 85 ? "var(--danger)" : "var(--accent)" }} />
                        </div>
                        <span className="tabular-nums">{Math.round(n.loadPct)}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{n.latencyMs} ms</td>
                    <td className="px-4 py-3 tabular-nums">{n.uptimePct}%</td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1.5 text-[11.5px] font-semibold">
                        <i className="h-1.5 w-1.5 rounded-full" style={{ background: n.status === "healthy" ? "#22c55e" : "#ffb020" }} />
                        {n.status === "healthy" ? "sog'lom" : "sinxronlanmoqda"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "ledger" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
              <p className="text-sm font-bold">Blok zanjiri</p>
              <span className="chip !text-[10px]">
                <Icon name="shield" size={11} /> {snap.integrity.integrity}% yaxlit
              </span>
            </div>
            <div className="divide-y" style={{ borderColor: "var(--border)" }}>
              {snap.blocks.map((b, i) => (
                <div key={b.height} className="flex items-center gap-3 px-4 py-3" style={{ animation: `rise .35s ${i * 0.03}s both` }}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl font-display text-[12px] font-bold" style={{ background: "color-mix(in srgb,var(--accent) 14%, transparent)", color: "var(--accent)" }}>
                    #{b.height}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-[11.5px]" style={{ color: "var(--text)" }}>{b.hash}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px]" style={{ color: "var(--text-mute)" }}>
                      <span className="font-mono">← {b.prevHash.slice(0, 20)}…</span>
                      <span>·</span>
                      <span>{b.shardId}</span>
                      <span>·</span>
                      <span>{b.nodeId}</span>
                      <span>·</span>
                      <span>{b.kind}</span>
                      <span>·</span>
                      <span>{b.latencyMs}ms</span>
                      <span>·</span>
                      <span>{formatBytes(b.sizeBytes)}</span>
                    </p>
                  </div>
                  <span className="hidden shrink-0 text-[10.5px] sm:block" style={{ color: "var(--text-mute)" }}>{timeAgo(b.sealedAt)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="card p-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Blok tuzilishi</p>
              <ol className="space-y-2 text-[12px]">
                {[
                  ["height", "ketma-ket raqam"],
                  ["prevHash", "oldingi blok hashi"],
                  ["txHash", "tranzaksiya mazmuni (SHA-256)"],
                  ["merkleRoot", "shard daraxti ildizi"],
                  ["hash", "SHA-256(prev + merkle + tx + height)"],
                  ["shardId", "qaysi bo'lakka yozilgani"],
                  ["nodeId", "qaysi tugun muhrlagani"],
                ].map(([k, v]) => (
                  <li key={k} className="flex gap-2">
                    <span className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10.5px]" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>{k}</span>
                    <span style={{ color: "var(--text-dim)" }}>{v}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="card p-4">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Statistika</p>
              <div className="space-y-1.5 text-[12.5px]">
                <p className="flex justify-between"><span style={{ color: "var(--text-dim)" }}>Jami blok</span><b>{formatCount(snap.ledger.total)}</b></p>
                <p className="flex justify-between"><span style={{ color: "var(--text-dim)" }}>O'rtacha muhrlash</span><b>{Math.round(snap.ledger.avgLatency)} ms</b></p>
                <p className="flex justify-between"><span style={{ color: "var(--text-dim)" }}>Faol shard</span><b>{snap.ledger.shards}</b></p>
                <p className="flex justify-between"><span style={{ color: "var(--text-dim)" }}>Yozgan tugunlar</span><b>{snap.ledger.nodesUsed}</b></p>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "stack" && (
        <div className="grid gap-4 lg:grid-cols-3">
          {[
            {
              p: "github",
              t: "GitHub · kod va CI/CD",
              items: [
                "Monorepo: apps/web, packages/mesh, packages/ledger",
                "Actions: lint → typecheck → build → deploy (~48s)",
                "Branch protection + majburiy review",
                "Har reliz ledger epoch'iga yoziladi",
              ],
            },
            {
              p: "tidb",
              t: "TiDB Cloud · tarqoq SQL",
              items: [
                "Shard bo'yicha bo'lingan jadvallar (SHARD_ROW_ID_BITS)",
                "Avtomatik replikatsiya: 3 region, kvorum 2/3",
                "HTAP: TiFlash analitika, chat qidiruv indekslari",
                "Ledger jadvallar faqat INSERT — UPDATE taqiqlangan",
              ],
            },
            {
              p: "cloudflare",
              t: "Cloudflare · edge qatlam",
              items: [
                "Workers: API logika 280+ POP'da",
                "R2: media ombori, egress $0",
                "KV: sessiya va unread hisoblagich keshi",
                "WAF + Bot Management + Argo Smart Routing",
              ],
            },
          ].map((s) => (
            <article key={s.p} className="card p-5">
              <span
                className="grid h-11 w-11 place-items-center rounded-2xl"
                style={{ background: `${PROVIDER_META[s.p]?.color}22`, color: PROVIDER_META[s.p]?.color }}
              >
                <Icon name={PROVIDER_META[s.p]?.icon ?? "cloud"} size={20} />
              </span>
              <h3 className="mt-3 text-base font-bold">{s.t}</h3>
              <ul className="mt-3 space-y-2 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
                {s.items.map((it) => (
                  <li key={it} className="flex gap-2">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full" style={{ background: PROVIDER_META[s.p]?.color }} />
                    {it}
                  </li>
                ))}
              </ul>
            </article>
          ))}

          <div className="card p-5 lg:col-span-3">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Ma'lumot oqimi</p>
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              {["Foydalanuvchi", "Cloudflare Edge", "Worker (API)", "WebMesh shard", "TiDB Cloud", "Ledger bloki", "Replikatsiya × 3"].map((step, i, arr) => (
                <span key={step} className="flex items-center gap-2">
                  <span className="rounded-xl px-3 py-2 font-semibold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>{step}</span>
                  {i < arr.length - 1 && <Icon name="chevron" size={14} style={{ color: "var(--accent)" }} />}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.name ?? ""}>
        {selected && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: `${PROVIDER_META[selected.provider]?.color}22`, color: PROVIDER_META[selected.provider]?.color }}>
                <Icon name={PROVIDER_META[selected.provider]?.icon ?? "cloud"} size={22} />
              </span>
              <div>
                <p className="font-display text-lg font-bold">{selected.city}</p>
                <p className="text-[12px]" style={{ color: "var(--text-dim)" }}>{selected.region} · {selected.country}</p>
              </div>
              <span className="ml-auto chip" style={{ color: selected.status === "healthy" ? "#22c55e" : "#ffb020" }}>
                {selected.status === "healthy" ? "sog'lom" : "sinxronlanmoqda"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                ["Yuklama", `${Math.round(selected.loadPct)}%`],
                ["Xizmat ko'rsatgan", formatCount(selected.usersServed)],
                ["Sig'im", formatCount(selected.capacityUsers)],
                ["Ping", `${selected.latencyMs} ms`],
                ["Uptime", `${selected.uptimePct}%`],
                ["Rol", selected.role],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                  <p className="font-display text-base font-bold">{v}</p>
                  <p className="text-[10px] uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
                </div>
              ))}
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Shardlar</p>
              <div className="flex flex-wrap gap-1.5">
                {selected.shards.map((s) => (
                  <span key={s} className="chip font-mono !text-[11px]">{s}</span>
                ))}
              </div>
            </div>
            <p className="rounded-xl px-3 py-2 font-mono text-[11px]" style={{ background: "var(--surface-2)", color: "var(--text-dim)" }}>
              node.id = {selected.id}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

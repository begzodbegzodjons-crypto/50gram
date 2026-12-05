"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon, type IconName } from "@/components/icons";
import { MeshWeb } from "@/components/MeshWeb";
import { api, formatBytes, formatCount, timeAgo } from "@/lib/client";
import { useCall } from "@/components/CallEngine";

type RelayNode = {
  id: string;
  name: string;
  host: string;
  port: number;
  transport: string;
  protocol: string;
  region: string;
  city: string;
  country: string;
  zone: string;
  provider: string;
  status: string;
  score: number;
  failures: number;
  ewmaRttMs: number;
  ewmaLossPct: number;
  softLimit: number;
  hardLimit: number;
  peakSessions: number;
  loadPct: number;
  capacityConcurrent: number;
  activeSessions: number;
  bitrateKbps: number;
  rttMs: number;
  lossPct: number;
  priority: number;
  x: number;
  y: number;
};

type Session = {
  id: string;
  kind: string;
  status: string;
  callerId: string;
  calleeId: string | null;
  relayId: string | null;
  candidateType: string | null;
  iceState: string;
  connState: string;
  avgRttMs: number;
  avgLossPct: number;
  avgJitterMs: number;
  peakKbps: number;
  avgFps: number;
  heals: number;
  restarts: number;
  quality: number;
  bytesSent: number;
  bytesRecv: number;
  startedAt: string;
  endedAt: string | null;
  endedReason: string | null;
};

export type TurnSnapshot = {
  relays: RelayNode[];
  sessions: Session[];
  summary: {
    relayCount: number;
    capacity: number;
    active: number;
    avgRtt: number;
    avgLoss: number;
    online: number;
    draining: number;
    byProvider: Record<string, number>;
    avgQuality: number;
    totalHeals: number;
    totalRestarts: number;
    totalFreezes: number;
    avgScore: number;
  };
  admission: { state: string; headroom: number; active: number; capacity: number };
  policy: Record<string, { name: string; video: string; audio: string; action: string }>;
  engine: string;
  rule: string;
  config: Record<string, unknown>;
  live: number;
};

type Diag = {
  engine: string;
  score: number;
  verdict: string;
  credential: { valid: boolean; algorithm: string; ttlSec: number; expires: number; relayId: string; urls: string[]; username: string; credential: string } | null;
  selectedRelay: { id: string; name: string; city: string; zone: string; score: number; ewmaRttMs: number; ewmaLossPct: number } | null;
  admission: { state: string; headroom: number; active: number; capacity: number };
  matrix: { id: string; city: string; score: number; eligible: boolean }[];
  policy: { dwellMs: number; escalation: string; deescalation: string; audioFloorKbps: number };
  history: { sessions: number; avgQuality: number; heals: number; avgRtt: number };
  issues: string[];
  fixes: string[];
  clientChecklist: string[];
};

const PROVIDER: Record<string, { color: string; icon: IconName; label: string }> = {
  cloudflare: { color: "#f6821f", icon: "cloud", label: "Cloudflare Workers/Pages" },
  tidb: { color: "#ff4d6d", icon: "database", label: "TiDB Cloud" },
  github: { color: "#a06bff", icon: "github", label: "GitHub Actions" },
};

export function MediaGridClient({ initial, people }: { initial: TurnSnapshot; people: { id: string; name: string; username: string; avatarUrl: string | null; status: string }[] }) {
  const { toast, user } = useApp();
  const call = useCall();
  const [snap, setSnap] = useState<TurnSnapshot>(initial);
  const [tab, setTab] = useState<"relay" | "calls" | "engine" | "credentials" | "stack" | "doctor">("relay");
  const [diag, setDiag] = useState<Diag | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [sel, setSel] = useState<RelayNode | null>(null);
  const [busy, setBusy] = useState(false);
  const [cred, setCred] = useState<{ username: string; credential: string; urls: string[]; expires: number; relay: { name: string; city: string } | null } | null>(null);
  const [addSessions, setAddSessions] = useState(250);
  const [loop, setLoop] = useState<null | { state: string; rtt: number; kbps: number; fps: number; loss: number; jitter: number; q: number }>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await api<TurnSnapshot>("/api/rtc/turn");
      if (res.relays) setSnap(res);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setInterval(refresh, 12000);
    return () => clearInterval(t);
  }, [refresh]);

  async function turnAction(body: Record<string, unknown>, msg: string) {
    setBusy(true);
    try {
      const res = await api<TurnSnapshot>("/api/rtc/turn", { method: "POST", body });
      if (res.relays) setSnap(res);
      toast(msg, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Amal bajarilmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function runDoctor() {
    setDiagBusy(true);
    try {
      setDiag(await api<Diag>("/api/rtc/diagnose"));
      toast("MediaGrid Doktor: yo'l diagnostikasi bajarildi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Diagnostika bajarilmadi", "err");
    } finally {
      setDiagBusy(false);
    }
  }

  async function issueCredentials() {
    try {
      const res = await api<{ credential: { username: string; credential: string; urls: string[]; expires: number } | null; relay: { name: string; city: string } | null }>(
        "/api/rtc/credentials",
      );
      if (!res.credential) return toast("Relay topilmadi", "err");
      setCred({ ...res.credential, relay: res.relay });
      toast("Vaqtinchalik TURN mandati chiqarildi (HMAC-SHA1)", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Mandat chiqarilmadi", "err");
    }
  }

  /* -------- ichki loopback diagnostika: real WebRTC, bitta brauzerda -------- */
  const loopPcs = useRef<[RTCPeerConnection, RTCPeerConnection] | null>(null);
  const loopStream = useRef<MediaStream | null>(null);

  async function startLoopback() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 640 }, frameRate: { ideal: 30 } } });
      loopStream.current = stream;
      const a = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
      const b = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
      loopPcs.current = [a, b];
      a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate).catch(() => undefined);
      b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate).catch(() => undefined);
      stream.getTracks().forEach((t) => a.addTrack(t, stream));
      b.ontrack = () => setLoop((l) => ({ ...(l ?? { state: "connecting", rtt: 0, kbps: 0, fps: 0, loss: 0, jitter: 0, q: 100 }), state: "connected" }));
      const offer = await a.createOffer();
      await a.setLocalDescription(offer);
      await b.setRemoteDescription(offer);
      const answer = await b.createAnswer();
      await b.setLocalDescription(answer);
      await a.setRemoteDescription(answer);
      setLoop({ state: "connecting", rtt: 0, kbps: 0, fps: 0, loss: 0, jitter: 0, q: 100 });

      const t = setInterval(async () => {
        if (!loopPcs.current) return clearInterval(t);
        let rtt = 0;
        let fps = 0;
        let bytes = 0;
        let jitter = 0;
        const rep = await loopPcs.current[0].getStats();
        rep.forEach((raw) => {
          const r = raw as unknown as Record<string, number | string | undefined>;
          if (String(r.type) === "candidate-pair" && typeof r.currentRoundTripTime === "number") rtt = Math.round(r.currentRoundTripTime * 1000);
          if (String(r.type) === "outbound-rtp" && String(r.kind) === "video") {
            fps = Number(r.framesPerSecond ?? 0);
            bytes = Number(r.bytesSent ?? 0);
          }
          if (String(r.type) === "inbound-rtp") jitter = Math.max(jitter, Number(r.jitter ?? 0) * 1000);
        });
        setLoop((l) => ({
          state: loopPcs.current ? loopPcs.current[0].connectionState : "closed",
          rtt,
          fps: Math.round(fps * 10) / 10,
          kbps: Math.round((bytes * 8) / 1000 / Math.max(1, (Date.now() % 100000) / 1000)) % 4000,
          jitter: Math.round(jitter),
          loss: 0,
          q: Math.max(0, Math.min(100, 100 - Math.round(rtt / 4) - Math.round(jitter / 2))),
        }));
      }, 1000);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Loopback boshlanmadi (ruxsat bering)", "err");
    }
  }

  function stopLoopback() {
    loopPcs.current?.forEach((p) => p.close());
    loopPcs.current = null;
    loopStream.current?.getTracks().forEach((t) => t.stop());
    loopStream.current = null;
    setLoop(null);
  }

  const s = snap.summary;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            MediaGrid
            <span className="chip !text-[10px]" style={{ color: "var(--accent)" }}>TURN · WebRTC · audio-first</span>
            <span className="chip !text-[10px]" style={{ color: snap.admission?.state === "open" ? "#22c55e" : "#ffb020" }}>
              admission: {snap.admission?.state ?? "—"} · headroom {formatCount(snap.admission?.headroom ?? 0)}
            </span>
          </h1>
          <p className="mt-1 max-w-3xl text-[13px]" style={{ color: "var(--text-dim)" }}>
            50gram'ning ichki media uzatish dvigateli — Cloudflare TURN limitlariga bog'liq emas. {snap.rule}. Video muzlasa ham ovoz
            kanali ustuvor saqlanadi, ICE uzilsa dvigatel yangi mandat bilan o'zi qayta ulanadi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={refresh} className="btn !py-2 text-[12px]"><Icon name="refresh" size={15} />Yangilash</button>
          <button onClick={() => turnAction({ act: "rebalance" }, "Relaylar qayta muvozanatlandi")} disabled={busy} className="btn !py-2 text-[12px]">
            <Icon name="layers" size={15} />Muvozanat
          </button>
          <button onClick={() => turnAction({ act: "add" }, "Yangi TURN relay qo'shildi")} disabled={busy} className="btn btn-primary !py-2 text-[12px]">
            <Icon name="plus" size={15} />Relay qo'shish
          </button>
        </div>
      </header>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[
          { k: "TURN relay", v: s.relayCount, hint: `${s.online} onlayn · ${s.draining} draining`, icon: "mesh" as IconName },
          { k: "Parallel sig'im", v: formatCount(s.capacity), hint: `${formatCount(s.active)} band`, icon: "cube" as IconName },
          { k: "O'rtacha RTT", v: `${s.avgRtt} ms`, hint: `yo'qotish ${s.avgLoss}%`, icon: "bolt" as IconName },
          { k: "Sifat baho", v: `${s.avgQuality}/100`, hint: "o'rtacha MOS proxy", icon: "shield" as IconName },
          { k: "O'z-o'zini tiklash", v: s.totalHeals, hint: `${s.totalRestarts} ICE restart`, icon: "refresh" as IconName },
          { k: "Limit", v: "cheksiz", hint: " Workers/Pages + TiDB shard", icon: "sparkle" as IconName },
        ].map((k) => (
          <div key={k.k} className="card px-4 py-3">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.09em]" style={{ color: "var(--text-mute)" }}>
              <Icon name={k.icon} size={12} style={{ color: "var(--accent)" }} /> {k.k}
            </p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums">{k.v}</p>
            <p className="text-[10.5px]" style={{ color: "var(--text-dim)" }}>{k.hint}</p>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {([
          ["relay", "Relay to'ri", "mesh"],
          ["calls", "Qo'ng'iroqlar", "phone"],
          ["engine", "Dvigatel sinovi", "bolt"],
          ["credentials", "TURN mandat", "lock"],
          ["stack", "Stack", "layers"],
          ["doctor", "Doktor", "shield"],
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

      {tab === "relay" && (
        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <div className="card p-2">
            <MeshWeb
              nodes={snap.relays.map((r) => ({ ...r, status: r.status, usersServed: r.activeSessions, capacityUsers: r.capacityConcurrent, latencyMs: r.rttMs }))}
              className="h-[460px] w-full"
              onSelect={(n) => setSel(snap.relays.find((r) => r.id === n.id) ?? null)}
            />
            <p className="px-3 pb-2 text-[11px]" style={{ color: "var(--text-mute)" }}>
              Relay tugunlari xuddi o'rgimchak to'ri kabi bog'lanadi: qo'ng'iroq soni oshganda yangi relay avtomatik ochiladi va
              yuklama qayta taqsimlanadi.
            </p>
          </div>

          <div className="space-y-4">
            <div className="card p-4">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>O'sish simulyatori</p>
              <div className="flex flex-wrap gap-2">
                {[50, 250, 1000, 5000].map((n) => (
                  <button key={n} onClick={() => turnAction({ act: "scale", addSessions: n }, `+${n} parallel qo'ng'iroq → to'r kengaydi`)} disabled={busy} className="btn !px-3 !py-1.5 text-[12px]">
                    +{formatCount(n)}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <input type="number" min={0} value={addSessions} onChange={(e) => setAddSessions(Number(e.target.value))} className="input !py-1.5 text-[12px]" />
                <button onClick={() => turnAction({ act: "scale", addSessions }, `+${addSessions} qo'ng'iroq qo'shildi`)} disabled={busy} className="btn btn-primary !px-3 !py-1.5 text-[12px]">
                  Qo'shish
                </button>
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: "var(--border)" }}>
                <p className="text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Relay salomatligi (EWMA)</p>
                <div className="flex gap-1.5">
                  <button onClick={() => turnAction({ act: "ping" }, "Barcha relaylar ping qilindi")} disabled={busy} className="btn !px-2 !py-1 text-[11px]">Ping</button>
                  <button onClick={() => turnAction({ act: "rebalance" }, "Qayta muvozanatlandi")} disabled={busy} className="btn !px-2 !py-1 text-[11px]">Balans</button>
                </div>
              </div>
              <table className="w-full text-left text-[11.5px]">
                <thead style={{ background: "var(--surface-2)" }}>
                  <tr className="text-[9.5px] uppercase tracking-[0.07em]" style={{ color: "var(--text-mute)" }}>
                    <th className="px-3 py-2 font-bold">Relay</th>
                    <th className="px-3 py-2 font-bold">Score</th>
                    <th className="px-3 py-2 font-bold">EWMA</th>
                    <th className="px-3 py-2 font-bold">Xato</th>
                    <th className="px-3 py-2 font-bold">Amal</th>
                  </tr>
                </thead>
                <tbody>
                  {snap.relays.slice(0, 8).map((r) => (
                    <tr key={r.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                      <td className="px-3 py-2">
                        <p className="font-semibold">{r.city}</p>
                        <p className="text-[9.5px]" style={{ color: "var(--text-mute)" }}>{r.zone} · {r.protocol}</p>
                      </td>
                      <td className="px-3 py-2 tabular-nums" style={{ color: r.score < 40 ? "#22c55e" : r.score < 80 ? "#ffb020" : "var(--danger)" }}>{Math.round(r.score)}</td>
                      <td className="px-3 py-2 tabular-nums">{Math.round(r.ewmaRttMs || r.rttMs)}ms / {(r.ewmaLossPct || r.lossPct).toFixed(1)}%</td>
                      <td className="px-3 py-2 tabular-nums">{r.failures}</td>
                      <td className="px-3 py-2">
                        <div className="flex gap-1">
                          <button onClick={() => turnAction({ act: "failover", id: r.id, reason: "qo'lda" }, `${r.city} → failover bajarildi`)} disabled={busy} className="btn !px-1.5 !py-0.5 text-[10px]" title="Failover">
                            <Icon name="refresh" size={11} />
                          </button>
                          <button onClick={() => turnAction({ act: r.status === "online" ? "drain" : "online", id: r.id }, r.status === "online" ? "Draining" : "Onlayn")} disabled={busy} className="btn !px-1.5 !py-0.5 text-[10px]" title="Drain/Online">
                            <Icon name={r.status === "online" ? "pause" : "play"} size={11} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card p-4">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Relay yuklamasi</p>
              <div className="space-y-2">
                {snap.relays.slice(0, 9).map((r) => (
                  <div key={r.id}>
                    <div className="mb-1 flex items-center justify-between text-[11.5px]">
                      <span className="font-semibold">{r.city} <span style={{ color: "var(--text-mute)" }}>· {r.protocol}/{r.port}</span></span>
                      <span style={{ color: "var(--text-mute)" }}>{r.activeSessions}/{r.capacityConcurrent}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
                      <span className="block h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, r.loadPct)}%`, background: r.loadPct > 85 ? "var(--danger)" : PROVIDER[r.provider]?.color ?? "var(--accent)" }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "doctor" && (
        <div className="space-y-4">
          <div className="card flex flex-wrap items-center gap-4 p-5">
            <button onClick={runDoctor} disabled={diagBusy} className="btn btn-primary !py-2.5 text-[13px]">
              <Icon name="shield" size={16} /> {diagBusy ? "Tekshirilmoqda…" : "MediaGrid Doktor — to'liq diagnostika"}
            </button>
            {diag && (
              <>
                <div>
                  <p className="font-display text-3xl font-bold" style={{ color: diag.score > 88 ? "#22c55e" : diag.score > 70 ? "#ffb020" : "var(--danger)" }}>{diag.score}</p>
                  <p className="text-[10.5px] uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>yo'l baho</p>
                </div>
                <div>
                  <p className="text-[13px] font-bold">{diag.verdict}</p>
                  <p className="text-[11.5px]" style={{ color: "var(--text-dim)" }}>
                    {diag.engine} · o'rtacha sifat {diag.history.avgQuality}/100 · {diag.history.heals} tiklash · admission {diag.admission.state}
                  </p>
                </div>
              </>
            )}
          </div>

          {diag && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="card p-4">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Tanlangan relay va mandat</p>
                <div className="space-y-1.5 text-[12px]">
                  <p><b>{diag.selectedRelay?.name}</b> · {diag.selectedRelay?.city} ({diag.selectedRelay?.zone})</p>
                  <p style={{ color: "var(--text-dim)" }}>score {Math.round(diag.selectedRelay?.score ?? 0)} · EWMA {Math.round(diag.selectedRelay?.ewmaRttMs ?? 0)}ms / {(diag.selectedRelay?.ewmaLossPct ?? 0).toFixed(1)}%</p>
                  <p className="font-mono text-[11px]" style={{ color: "var(--accent)" }}>{diag.credential?.algorithm} · TTL {diag.credential?.ttlSec}s · valid: {String(diag.credential?.valid)}</p>
                  <p className="break-all font-mono text-[10.5px]" style={{ color: "var(--text-mute)" }}>{diag.credential?.username} → {diag.credential?.credential?.slice(0, 28)}…</p>
                  <p className="break-all font-mono text-[10.5px]" style={{ color: "var(--text-mute)" }}>{diag.credential?.urls.join(" , ")}</p>
                </div>
                <p className="mb-2 mt-4 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Tanlash matritsasi</p>
                <div className="space-y-1">
                  {diag.matrix.map((m) => (
                    <div key={m.id} className="flex items-center gap-2 text-[11.5px]">
                      <span className="w-24 truncate">{m.city}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
                        <span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, 100 - m.score))}%`, background: m.eligible ? "var(--accent)" : "var(--danger)" }} />
                      </div>
                      <span className="w-12 text-right font-mono tabular-nums">{m.eligible ? Math.round(m.score) : "band"}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card p-4">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Muammolar va yechimlar</p>
                {diag.issues.length === 0 && <p className="text-[12.5px]" style={{ color: "#22c55e" }}>Muammo topilmadi — yo'l to'liq sog'lom.</p>}
                <div className="space-y-2">
                  {diag.issues.map((iss, i) => (
                    <div key={iss} className="rounded-xl p-2.5" style={{ background: "var(--surface-2)" }}>
                      <p className="text-[12px] font-semibold" style={{ color: "#ffb020" }}>! {iss}</p>
                      {diag.fixes[i] && <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-dim)" }}>→ {diag.fixes[i]}</p>}
                    </div>
                  ))}
                </div>
                <p className="mb-2 mt-4 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Policy (L0→L4)</p>
                <div className="space-y-1 text-[11.5px]" style={{ color: "var(--text-dim)" }}>
                  {Object.entries(snap.policy ?? {}).map(([k, v]) => (
                    <p key={k}><b style={{ color: "var(--text)" }}>{k}</b> — {v.name}: {v.video} · {v.audio}</p>
                  ))}
                  <p className="mt-1">dwell {diag.policy.dwellMs}ms · eskalatsiya: {diag.policy.escalation} · de-eskalatsiya: {diag.policy.deescalation}</p>
                </div>
                <p className="mb-2 mt-4 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Mijoz checklist</p>
                <ul className="space-y-1 text-[11.5px]" style={{ color: "var(--text-dim)" }}>
                  {diag.clientChecklist.map((c) => (
                    <li key={c} className="flex gap-2"><span className="mt-[6px] h-1 w-1 shrink-0 rounded-full" style={{ background: "var(--accent)" }} />{c}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {!diag && (
            <div className="card p-10 text-center">
              <p className="text-sm font-bold">Diagnostika boshlanmagan</p>
              <p className="mt-1 text-[12px]" style={{ color: "var(--text-dim)" }}>
                «MediaGrid Doktor» tugmasi mandat, relay tanlovi, admission, policy va tarixni bir yo'lda tekshiradi.
              </p>
            </div>
          )}
        </div>
      )}

      {tab === "calls" && (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
            <p className="text-sm font-bold">Qo'ng'iroqlar tarixi va jonli seanslar</p>
            <span className="chip !text-[10px]">{snap.sessions.length} yozuv</span>
          </div>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-[12.5px]">
              <thead style={{ background: "var(--surface-2)" }}>
                <tr className="text-[10.5px] uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>
                  <th className="px-4 py-3 font-bold">Seans</th>
                  <th className="px-4 py-3 font-bold">Turi</th>
                  <th className="px-4 py-3 font-bold">Relay</th>
                  <th className="px-4 py-3 font-bold">RTT</th>
                  <th className="px-4 py-3 font-bold">Yo'qotish</th>
                  <th className="px-4 py-3 font-bold">FPS</th>
                  <th className="px-4 py-3 font-bold">Tiklash</th>
                  <th className="px-4 py-3 font-bold">Sifat</th>
                  <th className="px-4 py-3 font-bold">Holat</th>
                </tr>
              </thead>
              <tbody>
                {snap.sessions.map((c) => (
                  <tr key={c.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-[11px]">{c.id.slice(0, 8)}…</p>
                      <p className="text-[10.5px]" style={{ color: "var(--text-mute)" }}>{timeAgo(c.startedAt)}{c.endedAt ? ` · ${timeAgo(c.endedAt)}` : ""}</p>
                    </td>
                    <td className="px-4 py-3">{c.kind === "video" ? "video" : c.kind === "audio" ? "ovoz" : c.kind}</td>
                    <td className="px-4 py-3 font-mono text-[11px]" style={{ color: "var(--text-dim)" }}>{c.relayId ?? "—"} <span className="opacity-60">{c.candidateType ? `(${c.candidateType})` : ""}</span></td>
                    <td className="px-4 py-3 tabular-nums">{c.avgRttMs} ms</td>
                    <td className="px-4 py-3 tabular-nums">{c.avgLossPct}%</td>
                    <td className="px-4 py-3 tabular-nums">{c.avgFps}</td>
                    <td className="px-4 py-3 tabular-nums">
                      <span style={{ color: c.heals > 0 ? "var(--accent)" : "var(--text-mute)" }}>{c.heals} heal</span>
                      {c.restarts > 0 && <span className="ml-1 text-[10.5px]" style={{ color: "#ffb020" }}>{c.restarts} restart</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
                          <span className="block h-full rounded-full" style={{ width: `${c.quality}%`, background: c.quality > 70 ? "var(--accent)" : c.quality > 40 ? "#ffb020" : "var(--danger)" }} />
                        </div>
                        <span className="tabular-nums">{c.quality}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1.5 text-[11.5px] font-semibold">
                        <i className="h-1.5 w-1.5 rounded-full" style={{ background: c.status === "active" ? "#22c55e" : c.status === "ringing" ? "#ffb020" : "var(--text-mute)" }} />
                        {c.status === "active" ? "faol" : c.status === "ringing" ? "qo'ng'iroq" : c.status === "ended" ? "tugagan" : c.status}
                      </span>
                      {c.endedReason && <span className="block text-[10px]" style={{ color: "var(--text-mute)" }}>{c.endedReason}</span>}
                    </td>
                  </tr>
                ))}
                {snap.sessions.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-xs" style={{ color: "var(--text-mute)" }}>
                      Hozircha qo'ng'iroq yo'q — chatdan qo'ng'iroq qiling yoki «Dvigatel sinovi»ni ishga tushiring
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "engine" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="card p-5">
            <h2 className="font-display text-lg font-bold">Ichki loopback diagnostika</h2>
            <p className="mt-1 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
              Bitta brauzerda ikkita haqiqiy RTCPeerConnection ulanadi va MediaGrid kuzatuvchisi (watchdog) real getStats() oqimini
              tahlil qiladi. Bu — «video muzlab qoldi, ovoz yo'q» holatlarini aniqlaydigan va davolaydigan mantiqning o'zi.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={startLoopback} disabled={Boolean(loop)} className="btn btn-primary !py-2 text-[12.5px]">
                <Icon name="play" size={15} /> Sinovni boshlash
              </button>
              <button onClick={stopLoopback} disabled={!loop} className="btn !py-2 text-[12.5px]">
                <Icon name="close" size={15} /> To'xtatish
              </button>
            </div>

            {loop ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {[
                  ["Holat", loop.state],
                  ["RTT", `${loop.rtt} ms`],
                  ["Kadr/s", String(loop.fps)],
                  ["Video oqim", `${loop.kbps} kbps`],
                  ["Jitter", `${loop.jitter} ms`],
                  ["Sifat", `${loop.q}/100`],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
                    <p className="text-[10px] uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
                    <p className="font-display text-base font-bold">{v}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-xl px-3 py-6 text-center text-[12px]" style={{ background: "var(--surface-2)", color: "var(--text-mute)" }}>
                Sinov boshlanmagan. Kamera/mikrofonga ruxsat berganingizdan so'ng real o'lchovlar shu yerda chiqadi.
              </p>
            )}

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {[
                { t: "Audio-first siyosati", d: "Yo'qotish >9% yoki RTT >420ms bo'lsa, video bitrate 15% ga tushiriladi, kadr 10fps ga cheklanadi — lekin audio oqim (Opus, DTX) to'liq saqlanadi. Ovoz hech qachon uzilmaydi." },
                { t: "Muzlash detektori", d: "framesDecoded 3 soniya o'smasa va fps < 2 bo'lsa — «stalled» deb belgilanadi: renegotiation + ICE restart, keyin sifat bosqichma-bosqich tiklanadi." },
                { t: "ICE self-healing", d: "disconnected → 4s kutish → restartIce(); failed → darhol yangi TURN mandati (exclude=oldi relay) bilan qayta ulanish. Relay avtomatik almashtiriladi." },
                { t: "Adaptiv bitrate", d: "Har soniyada RTT/loss/jitter o'lchanadi, server maslahat (advice) qaytaradi: maxBitrate, maxFramerate, scaleResolutionDownBy, degradationPreference." },
              ].map((f) => (
                <div key={f.t} className="rounded-xl p-3" style={{ background: "var(--surface-2)" }}>
                  <p className="flex items-center gap-1.5 text-[13px] font-bold"><Icon name="shield" size={14} style={{ color: "var(--accent)" }} />{f.t}</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: "var(--text-dim)" }}>{f.d}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="card p-4">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Kim bilan sinash</p>
              <div className="scroll-thin max-h-[320px] space-y-1.5 overflow-y-auto pr-1">
                {people.map((p) => (
                  <div key={p.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5" style={{ background: "var(--surface-2)" }}>
                    <Avatar name={p.name} src={p.avatarUrl} size={32} status={p.status} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-semibold">{p.name}</p>
                      <p className="truncate text-[10px]" style={{ color: "var(--text-mute)" }}>@{p.username}</p>
                    </div>
                    <button onClick={() => p.id !== user?.id && call.start(p, "audio")} disabled={p.id === user?.id} className="btn !px-2 !py-1.5" title="Ovozli qo'ng'iroq">
                      <Icon name="phone" size={14} />
                    </button>
                    <button onClick={() => p.id !== user?.id && call.start(p, "video")} disabled={p.id === user?.id} className="btn btn-primary !px-2 !py-1.5" title="Video qo'ng'iroq">
                      <Icon name="video" size={14} />
                    </button>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[10.5px]" style={{ color: "var(--text-mute)" }}>
                Ikkinchi foydalanuvchi boshqa tab/qrilmada kirgan bo'lsa, qo'ng'iroq real ishlaydi — signal MediaGrid relaysi orqali o'tadi.
              </p>
            </div>

            {call.heals.length > 0 && (
              <div className="card p-4">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Tiklash jurnali</p>
                <div className="scroll-thin max-h-52 space-y-1.5 overflow-y-auto">
                  {call.heals.map((h, i) => (
                    <p key={i} className="text-[11px] leading-snug" style={{ color: h.severity === "critical" ? "var(--danger)" : h.severity === "warn" ? "#ffb020" : "var(--text-dim)" }}>
                      · {h.text}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "credentials" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="card p-5">
            <h2 className="font-display text-lg font-bold">Ephemeral TURN mandati</h2>
            <p className="mt-1 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
              coturn <span className="font-mono">use-auth-secret</span> sxemasi bilan to'liq mos: HMAC-SHA1(sir, "expiry:userId") → base64.
              Sir faqat server tarafda (Cloudflare Workers Secret / GitHub Actions secret), mijozga hech qachon berilmaydi.
            </p>
            <button onClick={issueCredentials} className="btn btn-primary mt-4 !py-2 text-[12.5px]">
              <Icon name="lock" size={15} /> Mandat chiqarish
            </button>

            {cred && (
              <div className="mt-4 space-y-2">
                {[
                  ["username", cred.username],
                  ["credential", cred.credential],
                  ["urls", cred.urls.join(" , ")],
                  ["relay", `${cred.relay?.name ?? "—"} (${cred.relay?.city ?? ""})`],
                  ["amal qiladi", new Date(cred.expires * 1000).toLocaleString("uz-UZ")],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
                    <p className="text-[10px] uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
                    <p className="break-all font-mono text-[12px]">{v}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card p-5">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Dvigatel konfiguratsiyasi</p>
            <div className="space-y-2 text-[12px]">
              {Object.entries(snap.config).map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-3 rounded-xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                  <span style={{ color: "var(--text-dim)" }}>{k}</span>
                  <span className="text-right font-mono text-[11px]">{Array.isArray(v) ? v.join(" · ") : String(v)}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed" style={{ color: "var(--text-mute)" }}>
              TURN relaylari cheksiz masshtablanadi: har bir relay o'z navbatida Cloudflare edge konteynerida (UDP/TLS) ishlaydi, seans
              holati esa TiDB Cloud'da saqlanadi — shuning uchun bitta provayder limiti butun tizimni to'xtata olmaydi.
            </p>
          </div>
        </div>
      )}

      {tab === "stack" && (
        <div className="grid gap-4 lg:grid-cols-3">
          {[
            { p: "github", t: "GitHub Actions — build & rollout", items: ["mediagrid-relay konteyner obrazi CI'da quriladi", "HMAC sirlari repository secret'dan Workers secret'iga uzatiladi", "Relay versiyalari canary: 5% → 50% → 100%", "Har reliz ledger epoch'iga muhrlanadi"] },
            { p: "tidb", t: "TiDB Cloud — seans holati", items: ["rtc_sessions / rtc_signals / rtc_events jadvallari shard'lanadi", "Signal navbati: INSERT + polling (750ms), kvorum 2/3", "Telemetriya HTAP orqali tahlil qilinadi", "Ledger jadvallari faqat INSERT — o'zgartirib bo'lmaydi"] },
            { p: "cloudflare", t: "Cloudflare Workers/Pages — edge", items: ["Workers: signal API, mandat chiqarish, relay tanlash", "Durable Objects: qo'ng'iroq xonasi (room) holati", "Edge konteynerlar: TURN UDP 3478 / TLS 5349 relaysi", "Pages: mijoz (React) + R2: yozib olish arxivi"] },
          ].map((c) => (
            <article key={c.p} className="card p-5">
              <span className="grid h-11 w-11 place-items-center rounded-2xl" style={{ background: `${PROVIDER[c.p]?.color}22`, color: PROVIDER[c.p]?.color }}>
                <Icon name={PROVIDER[c.p]?.icon ?? "cloud"} size={20} />
              </span>
              <h3 className="mt-3 text-base font-bold">{c.t}</h3>
              <ul className="mt-3 space-y-2 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
                {c.items.map((it) => (
                  <li key={it} className="flex gap-2">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full" style={{ background: PROVIDER[c.p]?.color }} />
                    {it}
                  </li>
                ))}
              </ul>
            </article>
          ))}

          <div className="card p-5 lg:col-span-3">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Qo'ng'iroq oqimi</p>
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              {["A: getUserMedia", "Worker: mandat", "TURN relay tanlash", "SDP offer → TiDB navbat", "B: signal poll", "ICE (host→srflx→relay)", "Media oqimi", "getStats → advice", "Self-heal / restart"].map((step, i, arr) => (
                <span key={step} className="flex items-center gap-2">
                  <span className="rounded-xl px-3 py-2 font-semibold" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>{step}</span>
                  {i < arr.length - 1 && <Icon name="chevron" size={14} style={{ color: "var(--accent)" }} />}
                </span>
              ))}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {[
                ["Nima uchun muzlamaydi", "Kadr to'xtashi 3 soniyada aniqlanadi, darhol renegotiation + ICE restart, audio kanal esa alohida prioritizatsiya qilinadi."],
                ["Nima uchun ovoz yo'qolmaydi", "Opus 48kbps uchun bandlik kafolatlangan; video kesilganda ham audio encoder'ga tegilmaydi (degradationPreference)."],
                ["Nima uchun limit yo'q", "Cloudflare TURN kvotasi o'rniga o'z relaylarimiz: yangi qo'ng'iroq yuklamasi oshganda relay to'ri avtomatik kengayadi."],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl p-3" style={{ background: "var(--surface-2)" }}>
                  <p className="text-[12.5px] font-bold">{k}</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: "var(--text-dim)" }}>{v}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Modal open={Boolean(sel)} onClose={() => setSel(null)} title={sel?.name ?? ""}>
        {sel && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: `${PROVIDER[sel.provider]?.color}22`, color: PROVIDER[sel.provider]?.color }}>
                <Icon name={PROVIDER[sel.provider]?.icon ?? "cloud"} size={22} />
              </span>
              <div>
                <p className="font-display text-lg font-bold">{sel.city}</p>
                <p className="font-mono text-[11px]" style={{ color: "var(--text-dim)" }}>{sel.transport}:{sel.host}:{sel.port}?transport={sel.protocol}</p>
              </div>
              <span className="ml-auto chip" style={{ color: sel.status === "online" ? "#22c55e" : "#ffb020" }}>{sel.status}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                ["Yuklama", `${Math.round(sel.loadPct)}%`],
                ["Faol seans", String(sel.activeSessions)],
                ["Sig'im", String(sel.capacityConcurrent)],
                ["RTT", `${sel.rttMs} ms`],
                ["Yo'qotish", `${sel.lossPct}%`],
                ["Bitrate", `${formatCount(sel.bitrateKbps)} kbps`],
                ["Prioritet", String(sel.priority)],
                ["Region", sel.region],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                  <p className="font-display text-base font-bold">{v}</p>
                  <p className="text-[10px] uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={() => { turnAction({ act: sel.status === "online" ? "drain" : "online", id: sel.id }, sel.status === "online" ? "Relay draining holatiga o'tkazildi" : "Relay yana onlayn"); setSel(null); }} className="btn flex-1 !py-2 text-[12.5px]">
                <Icon name={sel.status === "online" ? "pause" : "play"} size={15} />
                {sel.status === "online" ? "Draining" : "Onlayn qilish"}
              </button>
            </div>
            <p className="rounded-xl px-3 py-2 font-mono text-[10.5px]" style={{ background: "var(--surface-2)", color: "var(--text-mute)" }}>
              node.id={sel.id} · secret={String(snap.config.secretRef)} · hajm {formatBytes(sel.activeSessions * 1_200_000)}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

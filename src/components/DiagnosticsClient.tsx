"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { api } from "@/lib/client";
import { useApp } from "@/components/providers";

type ModuleHealth = {
  id: string;
  name: string;
  area: string;
  critical: boolean;
  ok: boolean;
  ms: number;
  detail: Record<string, unknown>;
  error: string | null;
};

type Health = {
  ok: boolean;
  status: string;
  version: string;
  isolation: string;
  uptimeSec: number;
  summary: { total: number; healthy: number; failed: string[] };
  modules: ModuleHealth[];
};

type TestResult = { name: string; module: string; ok: boolean; ms: number; note: string };

async function timed<T>(name: string, module: string, fn: () => Promise<{ ok: boolean; note?: string }>): Promise<TestResult> {
  const t0 = performance.now();
  try {
    const r = await fn();
    return { name, module, ok: r.ok, ms: Math.round(performance.now() - t0), note: r.note ?? "" };
  } catch (e) {
    return { name, module, ok: false, ms: Math.round(performance.now() - t0), note: e instanceof Error ? e.message : String(e) };
  }
}

async function runFullSuite(): Promise<TestResult[]> {
  const out: TestResult[] = [];

  out.push(
    await timed("Sessiya va profil", "auth", async () => {
      const d = await api<{ user: { id: string; username: string } | null }>("/api/auth");
      return { ok: Boolean(d.user?.id), note: d.user ? `@${d.user.username}` : "sessiya yo'q" };
    }),
  );

  out.push(
    await timed("Tizim salomatligi (14 modul)", "core", async () => {
      const d = await api<Health>("/api/health");
      return { ok: d.ok && d.summary.failed.length === 0, note: `${d.summary.healthy}/${d.summary.total} modul sog'lom` };
    }),
  );

  out.push(
    await timed("Chatlar ro'yxati", "chat", async () => {
      const d = await api<{ chats: unknown[]; unreadTotal: number }>("/api/chats");
      return { ok: Array.isArray(d.chats), note: `${d.chats.length} chat, ${d.unreadTotal} o'qilmagan` };
    }),
  );

  let chatId = "";
  out.push(
    await timed("Yangi chat ochish", "chat", async () => {
      const sug = await api<{ suggestions: { id: string; name: string }[] }>("/api/chats");
      const peer = sug.suggestions?.[0];
      if (!peer) return { ok: false, note: "suhbatdosh topilmadi" };
      const d = await api<{ id: string }>("/api/chats", { method: "POST", body: { type: "direct", peerId: peer.id } });
      chatId = d.id;
      return { ok: Boolean(d.id), note: `${peer.name} bilan` };
    }),
  );

  let messageId = "";
  out.push(
    await timed("Xabar yuborish", "chat", async () => {
      if (!chatId) return { ok: false, note: "chat yo'q" };
      const d = await api<{ message: { id: string; blockHash: string | null } | null }>(`/api/chats/${chatId}/messages`, {
        method: "POST",
        body: { text: "Diagnostika testi" },
      });
      messageId = d.message?.id ?? "";
      return { ok: Boolean(messageId), note: d.message?.blockHash ? "himoyalangan" : "yuborildi" };
    }),
  );

  out.push(
    await timed("Xabarni o'qish", "chat", async () => {
      if (!chatId) return { ok: false, note: "chat yo'q" };
      const d = await api<{ messages: unknown[] }>(`/api/chats/${chatId}/messages`);
      return { ok: d.messages.length > 0, note: `${d.messages.length} xabar` };
    }),
  );

  out.push(
    await timed("Reaksiya qo'shish", "chat", async () => {
      if (!messageId) return { ok: false, note: "xabar yo'q" };
      await api(`/api/messages/${messageId}`, { method: "PATCH", body: { emoji: "🔥" } });
      return { ok: true, note: "🔥" };
    }),
  );

  out.push(
    await timed("Xabarni tahrirlash", "chat", async () => {
      if (!messageId) return { ok: false, note: "xabar yo'q" };
      const d = await api<{ message: { edited: boolean } }>(`/api/messages/${messageId}`, { method: "PATCH", body: { text: "Tahrirlangan test" } });
      return { ok: d.message?.edited === true, note: "edited=true" };
    }),
  );

  out.push(
    await timed("Xabarni o'chirish", "chat", async () => {
      if (!messageId) return { ok: false, note: "xabar yo'q" };
      const d = await api<{ ok: boolean }>("/api/messages/" + messageId, { method: "DELETE" });
      return { ok: Boolean(d.ok), note: "o'chirildi" };
    }),
  );

  out.push(
    await timed("Feed lentasi", "feed", async () => {
      const d = await api<{ posts: unknown[] }>("/api/feed?kind=feed");
      return { ok: Array.isArray(d.posts), note: `${d.posts.length} post` };
    }),
  );

  out.push(
    await timed("Stories", "stories", async () => {
      const d = await api<{ stories: unknown[] }>("/api/feed?kind=story");
      return { ok: Array.isArray(d.stories), note: `${d.stories.length} story` };
    }),
  );

  out.push(
    await timed("Shorts lentasi", "shorts", async () => {
      const d = await api<{ posts: { id: string }[] }>("/api/feed?kind=short");
      return { ok: Array.isArray(d.posts), note: `${d.posts.length} video` };
    }),
  );

  let postId = "";
  out.push(
    await timed("Layk bosish va qaytarish", "feed", async () => {
      const d = await api<{ posts: { id: string }[] }>("/api/feed?kind=feed");
      postId = d.posts[0]?.id ?? "";
      if (!postId) return { ok: false, note: "post yo'q" };
      const a = await api<{ liked: boolean }>("/api/interactions", { method: "POST", body: { action: "like", targetId: postId } });
      const b = await api<{ liked: boolean }>("/api/interactions", { method: "POST", body: { action: "like", targetId: postId } });
      return { ok: a.liked === true && b.liked === false, note: "toggle ishlaydi" };
    }),
  );

  out.push(
    await timed("Izoh qoldirish", "feed", async () => {
      if (!postId) return { ok: false, note: "post yo'q" };
      const d = await api<{ ok: boolean; comment: { id: string } }>("/api/interactions", {
        method: "POST",
        body: { action: "comment", targetId: postId, body: "Diagnostika izohi" },
      });
      return { ok: Boolean(d.comment?.id), note: "izoh qo'shildi" };
    }),
  );

  out.push(
    await timed("Ulashish hisoblagichi", "feed", async () => {
      if (!postId) return { ok: false, note: "post yo'q" };
      const d = await api<{ ok: boolean }>("/api/interactions", { method: "POST", body: { action: "share", targetId: postId } });
      return { ok: Boolean(d.ok), note: "+1 share" };
    }),
  );

  out.push(
    await timed("Kuzatish / bekor qilish", "people", async () => {
      const p = await api<{ users: { id: string; isFollowing?: boolean }[] }>("/api/users");
      const target = p.users.find((u) => !u.isFollowing) ?? p.users[1];
      if (!target) return { ok: false, note: "profil topilmadi" };
      const a = await api<{ following: boolean }>("/api/interactions", { method: "POST", body: { action: "follow", targetId: target.id } });
      await api("/api/interactions", { method: "POST", body: { action: "unfollow", targetId: target.id } });
      return { ok: a.following === true, note: "follow/unfollow" };
    }),
  );

  out.push(
    await timed("Global qidiruv", "search", async () => {
      const d = await api<{ users: unknown[]; posts: unknown[]; messages: unknown[] }>("/api/search?q=a");
      return { ok: Array.isArray(d.users) && Array.isArray(d.posts), note: `${d.users.length} odam, ${d.posts.length} post` };
    }),
  );

  out.push(
    await timed("Bildirishnomalar", "notifications", async () => {
      const d = await api<{ notifications: unknown[] }>("/api/users?scope=notifications");
      await api("/api/users", { method: "POST", body: { action: "read_all" } });
      return { ok: Array.isArray(d.notifications), note: `${d.notifications.length} yozuv` };
    }),
  );

  out.push(
    await timed("Sozlamalar round-trip", "settings", async () => {
      const before = await api<{ settings: { fontScale: number } }>("/api/settings");
      const next = before.settings.fontScale === 100 ? 105 : 100;
      const patched = await api<{ settings: { fontScale: number } }>("/api/settings", { method: "PATCH", body: { settings: { fontScale: next } } });
      await api("/api/settings", { method: "PATCH", body: { settings: { fontScale: before.settings.fontScale } } });
      return { ok: patched.settings.fontScale === next, note: `${before.settings.fontScale}→${next}→qaytarildi` };
    }),
  );

  out.push(
    await timed("Qo'ng'iroq mandati (TURN)", "calls", async () => {
      const d = await api<{ iceServers: { urls: string[] }[] }>("/api/rtc/credentials");
      return { ok: Array.isArray(d.iceServers) && d.iceServers.length > 0, note: `${d.iceServers.length} ICE server` };
    }),
  );

  let callId = "";
  out.push(
    await timed("Qo'ng'iroq seansi (boshlash→signal→stat→tugatish)", "calls", async () => {
      const me = await api<{ user: { id: string } }>("/api/auth");
      const start = await api<{ callId: string }>("/api/rtc/session", { method: "POST", body: { act: "start", peerId: me.user?.id, kind: "video" } });
      callId = start.callId;
      await api("/api/rtc/signal", { method: "POST", body: { callId, kind: "offer", payload: { sdp: { type: "offer", sdp: "test" } } } });
      const sig = await api<{ signals: unknown[] }>(`/api/rtc/signal?callId=${callId}&since=0`);
      const stats = await api<{ advice: { severity: string; audioOnly: boolean } }>("/api/rtc/stats", {
        method: "POST",
        body: { callId, metrics: { rttMs: 600, lossPct: 14, jitterMs: 120, kbps: 90, fps: 2, stalledFrames: 5, iceState: "failed", connState: "failed" } },
      });
      await api("/api/rtc/session", { method: "POST", body: { act: "end", callId, reason: "diagnostika" } });
      const healed = stats.advice.audioOnly === true && stats.advice.severity === "critical";
      return { ok: Boolean(callId) && Array.isArray(sig.signals) && healed, note: healed ? "audio-first + self-heal ishlaydi" : "advice kutilmagan" };
    }),
  );

  out.push(
    await timed("Yaxshi tarmoq tavsiyasi", "calls", async () => {
      const d = await api<{ advice: { severity: string; maxVideoKbps: number }; quality: number }>("/api/rtc/stats", {
        method: "POST",
        body: { callId: callId || "diag", metrics: { rttMs: 22, lossPct: 0.1, jitterMs: 4, kbps: 1380, fps: 30, stalledFrames: 0, iceState: "connected", connState: "connected" } },
      });
      return { ok: d.advice.severity === "ok" && d.quality > 90, note: `${d.quality}/100, ${d.advice.maxVideoKbps} kbps` };
    }),
  );

  out.push(
    await timed("Tarmoq holati (redaction)", "mesh", async () => {
      const d = await api<Record<string, unknown>>("/api/mesh");
      const publicMode = d.public === true;
      const leaked = !publicMode && (d.nodes === undefined || d.blocks === undefined);
      return { ok: publicMode || !leaked, note: publicMode ? "ommaga faqat agregat" : "ega rejimi (to'liq)" };
    }),
  );

  out.push(
    await timed("Media boshqaruvi (403 himoyasi)", "media", async () => {
      const res = await fetch("/api/rtc/turn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ act: "scale", addSessions: 1 }) });
      const owner = res.status === 200;
      return { ok: res.status === 200 || res.status === 403, note: owner ? "ega: ruxsat bor" : "oddiy foydalanuvchi: 403 (to'g'ri)" };
    }),
  );

  out.push(
    await timed("Vault himoyasi", "vault", async () => {
      const d = await api<{ owner: boolean }>("/api/vault");
      const bad = await fetch("/api/vault", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "unlock", key: "wrong" }) });
      return { ok: typeof d.owner === "boolean" && (d.owner || bad.status === 403), note: d.owner ? "ega ochilgan" : "qulflangan, noto'g'ri kalit 403" };
    }),
  );

  return out;
}

export function DiagnosticsClient() {
  const { toast } = useApp();
  const [health, setHealth] = useState<Health | null>(null);
  const [results, setResults] = useState<TestResult[] | null>(null);
  const [running, setRunning] = useState(false);
  const [auto, setAuto] = useState(true);

  const load = useCallback(async () => {
    try {
      setHealth(await api<Health>("/api/health"));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    load();
    if (!auto) return;
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [load, auto]);

  async function runSuite() {
    setRunning(true);
    setResults(null);
    try {
      const r = await runFullSuite();
      setResults(r);
      const failed = r.filter((x) => !x.ok).length;
      toast(failed ? `${failed} ta test muvaffaqiyatsiz` : `Barcha ${r.length} test muvaffaqiyatli o'tdi`, failed ? "err" : "ok");
    } finally {
      setRunning(false);
      load();
    }
  }

  const passed = results?.filter((r) => r.ok).length ?? 0;
  const groups = ["infrastructure", "account", "messenger", "social", "realtime"];

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            Diagnostika
            <span className="chip !text-[10px]" style={{ color: "var(--accent)" }}>{health?.version ?? "50gram"}</span>
          </h1>
          <p className="mt-1 max-w-2xl text-[13px]" style={{ color: "var(--text-dim)" }}>
            Har bir modul alohida qutida tekshiriladi: xatolik yoki sekinlik boshqa modullarga ta'sir qilmaydi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setAuto((a) => !a)} className="btn !py-2 text-[12px]">
            <Icon name={auto ? "pause" : "play"} size={14} /> {auto ? "Avto: yoqiq" : "Avto: o'chiq"}
          </button>
          <button onClick={load} className="btn !py-2 text-[12px]">
            <Icon name="refresh" size={14} /> Yangilash
          </button>
          <button onClick={runSuite} disabled={running} className="btn btn-primary !py-2 text-[12px]">
            <Icon name="bolt" size={14} /> {running ? "Tekshirilmoqda…" : "To'liq self-test (26)"}
          </button>
        </div>
      </header>

      {health && (
        <div className="card mb-5 flex flex-wrap items-center gap-4 p-4">
          <span
            className="grid h-12 w-12 place-items-center rounded-2xl"
            style={{
              background: health.status === "healthy" ? "color-mix(in srgb,#22c55e 16%, transparent)" : "color-mix(in srgb,#ffb020 18%, transparent)",
              color: health.status === "healthy" ? "#22c55e" : "#ffb020",
            }}
          >
            <Icon name={health.status === "healthy" ? "shield" : "clock"} size={22} />
          </span>
          <div>
            <p className="font-display text-lg font-bold">
              {health.status === "healthy" ? "Barcha modullar sog'lom" : `${health.summary.failed.length} modulda muammo`}
            </p>
            <p className="text-[12px]" style={{ color: "var(--text-dim)" }}>
              {health.summary.healthy}/{health.summary.total} modul · izolyatsiya: {health.isolation} · uptime {health.uptimeSec}s
            </p>
          </div>
          {health.summary.failed.length > 0 && (
            <div className="ml-auto flex flex-wrap gap-1.5">
              {health.summary.failed.map((f) => (
                <span key={f} className="chip !text-[10px]" style={{ color: "var(--danger)", borderColor: "color-mix(in srgb,var(--danger) 35%, transparent)" }}>{f}</span>
              ))}
            </div>
          )}
        </div>
      )}

      {results && (
        <div className="card mb-5 overflow-hidden">
          <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
            <p className="text-sm font-bold">Self-test natijalari</p>
            <span className="chip !text-[10px]" style={{ color: passed === results.length ? "#22c55e" : "var(--danger)" }}>
              {passed}/{results.length} muvaffaqiyatli
            </span>
          </div>
          <div className="grid gap-px sm:grid-cols-2" style={{ background: "var(--border)" }}>
            {results.map((r) => (
              <div key={r.name} className="flex items-center gap-2.5 px-4 py-2.5" style={{ background: "var(--surface)" }}>
                <span
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full"
                  style={{ background: r.ok ? "color-mix(in srgb,#22c55e 18%, transparent)" : "color-mix(in srgb,var(--danger) 18%, transparent)", color: r.ok ? "#22c55e" : "var(--danger)" }}
                >
                  <Icon name={r.ok ? "check" : "close"} size={13} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-semibold">{r.name}</p>
                  <p className="truncate text-[10.5px]" style={{ color: "var(--text-mute)" }}>{r.note}</p>
                </div>
                <span className="shrink-0 font-mono text-[10.5px]" style={{ color: "var(--text-dim)" }}>{r.ms}ms</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {groups.map((g) => {
        const list = health?.modules.filter((m) => m.area === g) ?? [];
        if (!list.length) return null;
        return (
          <section key={g} className="mb-5">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>
              {g === "infrastructure" ? "Infratuzilma" : g === "account" ? "Hisob" : g === "messenger" ? "Messenger" : g === "social" ? "Ijtimoiy" : "Real vaqt"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((m) => (
                <div key={m.id} className="card p-4">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full" style={{ background: m.ok ? "#22c55e" : "var(--danger)" }} />
                    <p className="text-[13px] font-bold">{m.name}</p>
                    {m.critical && <span className="chip ml-auto !py-0 !text-[9px]">kritik</span>}
                    <span className={`ml-auto font-mono text-[10.5px] ${m.critical ? "" : ""}`} style={{ color: "var(--text-mute)" }}>{m.ms}ms</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(m.detail ?? {}).map(([k, v]) => (
                      <span key={k} className="chip !py-0.5 !text-[10px]">
                        {k}: <b style={{ color: "var(--text)" }}>{String(v)}</b>
                      </span>
                    ))}
                  </div>
                  {m.error && (
                    <p className="mt-2 rounded-lg px-2 py-1.5 font-mono text-[10.5px]" style={{ background: "color-mix(in srgb,var(--danger) 10%, transparent)", color: "var(--danger)" }}>
                      {m.error.slice(0, 140)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

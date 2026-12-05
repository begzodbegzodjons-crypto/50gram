"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { api, formatCount, timeAgo } from "@/lib/client";

export type ChannelInfo = {
  id: string;
  type: string;
  title: string;
  about: string | null;
  avatarUrl: string | null;
  membersCount: number;
  isPublic?: boolean;
};

/* ================= 1) KANAL/GURUH BOSHQARUVI ================= */
export function ChannelManager({ chat, onChanged, onClosed }: { chat: ChannelInfo; onChanged: () => void; onClosed: () => void }) {
  const { toast, user } = useApp();
  const [members, setMembers] = useState<{ userId: string; role: string; name: string | null; username: string | null; avatarUrl: string | null }[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const [about, setAbout] = useState(chat.about ?? "");
  const [isPublic, setIsPublic] = useState(Boolean(chat.isPublic));
  const [tab, setTab] = useState<"settings" | "members">("settings");

  const load = useCallback(async () => {
    try {
      const res = await api<{ members: typeof members; isAdmin: boolean; isOwner: boolean }>(`/api/chats/${chat.id}`, { method: "POST", body: { action: "members" } });
      setMembers(res.members);
      setIsAdmin(res.isAdmin);
      setIsOwner(res.isOwner);
    } catch {
      /* a'zo bo'lmasa — yashirin */
    }
  }, [chat.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function act(action: string, extra: Record<string, unknown> = {}, msg = "Bajarildi") {
    try {
      await api(`/api/chats/${chat.id}`, { method: "POST", body: { action, ...extra } });
      toast(msg, "ok");
      load();
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Bajarilmadi", "err");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(["settings", "members"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className="rounded-full px-4 py-1.5 text-[12.5px] font-semibold" style={tab === t ? { background: "var(--accent)", color: "var(--accent-ink)" } : { background: "var(--surface-2)", color: "var(--text-dim)" }}>
            {t === "settings" ? "Sozlamalar" : `A'zolar (${members.length})`}
          </button>
        ))}
      </div>

      {tab === "settings" && (
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[10.5px] font-bold uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>Nomi</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!isAdmin} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10.5px] font-bold uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>Tavsif</span>
            <textarea className="input min-h-[64px] resize-none" value={about} onChange={(e) => setAbout(e.target.value)} disabled={!isAdmin} />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
            <span className="text-[12.5px]">
              Ochiq {chat.type === "channel" ? "kanal" : "guruh"}
              <span className="block text-[10.5px]" style={{ color: "var(--text-mute)" }}>Barcha foydalanuvchilar qidirib topib qo'shila oladi</span>
            </span>
            <input type="checkbox" checked={isPublic} disabled={!isAdmin} onChange={(e) => setIsPublic(e.target.checked)} className="h-5 w-5" style={{ accentColor: "var(--accent)" }} />
          </label>
          {isAdmin && (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => act("update", { title, about, isPublic }, "Saqlandi")} className="btn btn-primary !py-2 text-[12.5px]">
                <Icon name="check" size={15} /> Saqlash
              </button>
              <button onClick={() => act("clear", {}, "Tarix tozalandi")} className="btn !py-2 text-[12.5px]">
                <Icon name="refresh" size={15} /> Tarixni tozalash
              </button>
              {isOwner && (
                <button onClick={() => act("destroy", {}, "O'chirildi")} className="btn !py-2 text-[12.5px]" style={{ borderColor: "color-mix(in srgb,var(--danger) 45%, transparent)", color: "var(--danger)" }}>
                  <Icon name="trash" size={15} /> Butunlay o'chirish
                </button>
              )}
            </div>
          )}
          {!isAdmin && (
            <button
              onClick={async () => {
                try {
                  await fetch(`/api/chats/${chat.id}?mode=leave`, { method: "DELETE" });
                  toast("Siz chiqdingiz", "ok");
                  onClosed();
                  onChanged();
                } catch {
                  toast("Chiqib bo'lmadi", "err");
                }
              }}
              className="btn w-full !py-2 text-[12.5px]"
              style={{ borderColor: "color-mix(in srgb,var(--danger) 45%, transparent)", color: "var(--danger)" }}
            >
              <Icon name="logout" size={15} /> {chat.type === "channel" ? "Kanaldan chiqish" : "Guruhni tark etish"}
            </button>
          )}
        </div>
      )}

      {tab === "members" && (
        <div className="scroll-thin max-h-72 space-y-1.5 overflow-y-auto pr-1">
          {members.map((m) => (
            <div key={m.userId} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5" style={{ background: "var(--surface-2)" }}>
              <Avatar name={m.name ?? "?"} src={m.avatarUrl} size={32} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-semibold">{m.name ?? "Foydalanuvchi"}</p>
                <p className="truncate text-[10px]" style={{ color: "var(--text-mute)" }}>@{m.username ?? "—"} · {m.role === "owner" ? "ega" : m.role === "admin" ? "admin" : "a'zo"}</p>
              </div>
              {isOwner && m.userId !== user?.id && m.role !== "owner" && (
                <div className="flex gap-1">
                  <button onClick={() => act(m.role === "admin" ? "demote" : "promote", { userId: m.userId }, m.role === "admin" ? "Admin huquqi olindi" : "Admin tayinlandi")} className="btn !px-2 !py-1 text-[10.5px]" title="Admin">
                    <Icon name="shield" size={12} />
                  </button>
                  <button onClick={() => act("kick", { userId: m.userId }, "Chiqarildi")} className="btn !px-2 !py-1 text-[10.5px]" style={{ color: "var(--danger)" }} title="Chiqarish">
                    <Icon name="trash" size={12} />
                  </button>
                </div>
              )}
            </div>
          ))}
          {!members.length && <p className="py-4 text-center text-[12px]" style={{ color: "var(--text-mute)" }}>A'zolar yo'q</p>}
        </div>
      )}
    </div>
  );
}

/* ================= 2) JONLI EFIR ================= */
type LiveState = { callId: string; hostId: string; viewers: number; iAmHost: boolean };

export function LivePanel({ chatId, onClosed }: { chatId: string; onClosed: () => void }) {
  const { toast } = useApp();
  const [live, setLive] = useState<LiveState | null>(null);
  const [isHostCapable, setIsHostCapable] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [viewers, setViewers] = useState(0);
  const localRef = useRef<HTMLVideoElement | null>(null);
  const remoteRef = useRef<HTMLVideoElement | null>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const hostPcRef = useRef<RTCPeerConnection | null>(null);
  const cursor = useRef(0);
  const callIdRef = useRef<string | null>(null);
  const myIdRef = useRef<string | null>(null);

  const check = useCallback(async () => {
    try {
      const res = await api<{ live: { callId: string; hostId: string; viewers: number } | null; isHost: boolean; iAmHost: boolean }>("/api/rtc/live?chatId=" + chatId);
      setIsHostCapable(Boolean(res.isHost));
      if (res.live) {
        setLive({ callId: res.live.callId, hostId: res.live.hostId, viewers: res.live.viewers, iAmHost: res.iAmHost });
        setViewers(res.live.viewers);
        callIdRef.current = res.live.callId;
      } else setLive(null);
    } catch {
      /* ignore */
    }
  }, [chatId]);

  useEffect(() => {
    check();
    const t = setInterval(check, 5000);
    return () => clearInterval(t);
  }, [check]);

  const cleanup = useCallback(() => {
    pcsRef.current.forEach((p) => p.close());
    pcsRef.current.clear();
    hostPcRef.current?.close();
    hostPcRef.current = null;
    mediaRef.current?.getTracks().forEach((t) => t.stop());
    mediaRef.current = null;
    setStreaming(false);
    setViewing(false);
  }, []);

  async function startLive() {
    try {
      const me = await api<{ user: { id: string } }>("/api/auth");
      myIdRef.current = me.user?.id ?? null;
      const media = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 } }, audio: true });
      mediaRef.current = media;
      if (localRef.current) {
        localRef.current.srcObject = media;
        localRef.current.play().catch(() => undefined);
      }
      const res = await api<{ callId: string; iceServers: RTCIceServer[] }>("/api/rtc/live", { method: "POST", body: { act: "start", chatId } });
      callIdRef.current = res.callId;
      setStreaming(true);
      setLive((l) => (l ? l : { callId: res.callId, hostId: myIdRef.current ?? "", viewers: 0, iAmHost: true }));
      toast("Jonli efir boshlandi — obunachilar ko'radi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Efir boshlanmadi", "err");
    }
  }

  async function stopLive() {
    if (callIdRef.current) await api("/api/rtc/live", { method: "POST", body: { act: "end", callId: callIdRef.current } }).catch(() => undefined);
    cleanup();
    setLive(null);
    toast("Efir tugatildi", "info");
  }

  async function joinLive() {
    if (!live) return;
    try {
      const res = await api<{ callId: string; hostId: string; iceServers: RTCIceServer[] }>("/api/rtc/live", { method: "POST", body: { act: "join", callId: live.callId } });
      callIdRef.current = res.callId;
      const pc = new RTCPeerConnection({ iceServers: res.iceServers });
      hostPcRef.current = pc;
      pc.ontrack = (e) => {
        const [s] = e.streams;
        if (s && remoteRef.current) {
          remoteRef.current.srcObject = s;
          remoteRef.current.play().catch(() => undefined);
        }
      };
      pc.onicecandidate = (e) => {
        if (e.candidate) api("/api/rtc/signal", { method: "POST", body: { callId: res.callId, kind: "ice", to: res.hostId, payload: { candidate: e.candidate.toJSON(), live: true } } }).catch(() => undefined);
      };
      setViewing(true);
      toast("Efirga ulanmoqda…", "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Ulanib bo'lmadi", "err");
    }
  }

  async function leaveLive() {
    if (callIdRef.current) await api("/api/rtc/live", { method: "POST", body: { act: "leave", callId: callIdRef.current } }).catch(() => undefined);
    cleanup();
  }

  /* Efir egasi: har bir tomoshabin uchun alohida ulanish */
  useEffect(() => {
    if (!streaming || !callIdRef.current) return;
    let alive = true;
    const tick = async () => {
      const id = callIdRef.current;
      if (!id) return;
      try {
        const res = await api<{ signals: { id: number; from: string | null; kind: string; payload: Record<string, unknown> }[] }>(`/api/rtc/signal?callId=${id}&since=${cursor.current}`);
        for (const s of res.signals) {
          if (!alive) return;
          cursor.current = Math.max(cursor.current, s.id);
          if (s.from === myIdRef.current) continue;
          const media = mediaRef.current;
          if (!media) continue;

          if (s.kind === "viewer-join" && s.from) {
            const viewerId = s.from;
            if (pcsRef.current.has(viewerId)) continue;
            const cred = await api<{ iceServers: RTCIceServer[] }>(`/api/rtc/credentials?callId=${id}`).catch(() => null);
            const pc = new RTCPeerConnection({ iceServers: cred?.iceServers ?? [] });
            pcsRef.current.set(viewerId, pc);
            media.getTracks().forEach((t) => pc.addTrack(t, media));
            pc.onicecandidate = (e) => {
              if (e.candidate) api("/api/rtc/signal", { method: "POST", body: { callId: id, kind: "ice", to: viewerId, payload: { candidate: e.candidate.toJSON(), live: true } } }).catch(() => undefined);
            };
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await api("/api/rtc/signal", { method: "POST", body: { callId: id, kind: "offer", to: viewerId, payload: { sdp: pc.localDescription?.toJSON(), live: true } } });
            setViewers(pcsRef.current.size);
          } else if (s.kind === "answer") {
            const pc = s.from ? pcsRef.current.get(s.from) : null;
            if (pc && pc.signalingState !== "stable") {
              await pc.setRemoteDescription(new RTCSessionDescription(s.payload.sdp as RTCSessionDescriptionInit)).catch(() => undefined);
            }
          } else if (s.kind === "ice") {
            const pc = s.from ? pcsRef.current.get(s.from) : null;
            const target = pc ?? hostPcRef.current;
            if (target) await target.addIceCandidate(new RTCIceCandidate(s.payload.candidate as RTCIceCandidateInit)).catch(() => undefined);
          } else if (s.kind === "viewer-leave" && s.from) {
            pcsRef.current.get(s.from)?.close();
            pcsRef.current.delete(s.from);
            setViewers(pcsRef.current.size);
          }
        }
      } catch {
        /* ignore */
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [streaming]);

  /* Tomoshabin: efir egasidan offer kutish */
  useEffect(() => {
    if (!viewing || !callIdRef.current) return;
    let alive = true;
    const tick = async () => {
      const id = callIdRef.current;
      if (!id) return;
      try {
        const res = await api<{ signals: { id: number; from: string | null; kind: string; payload: Record<string, unknown> }[] }>(`/api/rtc/signal?callId=${id}&since=${cursor.current}`);
        for (const s of res.signals) {
          if (!alive) return;
          cursor.current = Math.max(cursor.current, s.id);
          const pc = hostPcRef.current;
          if (!pc) continue;
          if (s.kind === "offer" && s.payload.live) {
            await pc.setRemoteDescription(new RTCSessionDescription(s.payload.sdp as RTCSessionDescriptionInit)).catch(() => undefined);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await api("/api/rtc/signal", { method: "POST", body: { callId: id, kind: "answer", to: s.from, payload: { sdp: pc.localDescription?.toJSON(), live: true } } });
          } else if (s.kind === "ice" && s.payload.live) {
            await pc.addIceCandidate(new RTCIceCandidate(s.payload.candidate as RTCIceCandidateInit)).catch(() => undefined);
          } else if (s.kind === "live-end") {
            cleanup();
            setLive(null);
            toast("Jonli efir tugadi", "info");
          }
        }
      } catch {
        /* ignore */
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [viewing, cleanup, toast]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: streaming || viewing ? "color-mix(in srgb,var(--danger) 18%, transparent)" : "var(--surface-2)", color: streaming || viewing ? "var(--danger)" : "var(--accent)" }}>
          <Icon name="video" size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold">Jonli efir</p>
          <p className="text-[11px]" style={{ color: "var(--text-dim)" }}>
            {live ? `${viewers} tomoshabin · ${timeAgo(live.callId ? new Date().toISOString() : null)}` : "Hozircha efir yo'q"}
          </p>
        </div>
        {live && (
          <span className="chip !text-[10px]" style={{ color: "var(--danger)" }}>
            <span className="blink h-1.5 w-1.5 rounded-full bg-current" /> LIVE
          </span>
        )}
      </div>

      {(streaming || viewing) && (
        <div className="overflow-hidden rounded-2xl" style={{ background: "#000" }}>
          <video ref={streaming ? localRef : remoteRef} playsInline autoPlay muted={streaming} className="max-h-64 w-full object-cover" />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {isHostCapable && !live && (
          <button onClick={startLive} className="btn btn-primary !py-2 text-[12.5px]">
            <Icon name="video" size={15} /> Jonli efir boshlash
          </button>
        )}
        {streaming && (
          <button onClick={stopLive} className="btn !py-2 text-[12.5px]" style={{ background: "var(--danger)", color: "#fff", borderColor: "transparent" }}>
            <Icon name="close" size={15} /> Efirni tugatish
          </button>
        )}
        {live && !live.iAmHost && !viewing && (
          <button onClick={joinLive} className="btn btn-primary !py-2 text-[12.5px]">
            <Icon name="play" size={15} /> Efirni ko'rish
          </button>
        )}
        {viewing && (
          <button onClick={leaveLive} className="btn !py-2 text-[12.5px]">
            <Icon name="logout" size={15} /> Efirdan chiqish
          </button>
        )}
        <button onClick={onClosed} className="btn !py-2 text-[12.5px]">Yopish</button>
      </div>
      {!isHostCapable && !live && (
        <p className="text-[11px]" style={{ color: "var(--text-mute)" }}>Jonli efirni faqat kanal egasi yoki admin boshlay oladi.</p>
      )}
    </div>
  );
}

/* ================= 3) KANALLARNI TOPISH ================= */
export function DiscoverChannels({ onJoined }: { onJoined: (id: string) => void }) {
  const { toast } = useApp();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<{ id: string; type: string; title: string; about: string | null; avatarUrl: string | null; membersCount: number; joined: boolean }[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await api<{ channels: typeof rows; groups: typeof rows }>("/api/chats/discover?q=" + encodeURIComponent(q));
      setRows([...(res.channels ?? []), ...(res.groups ?? [])]);
    } catch {
      setRows([]);
    }
  }, [q]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="mt-4 px-3">
      <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Kanallarni topish</p>
      <div className="relative mb-2">
        <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-mute)" }} />
        <input className="input !py-2 !pl-9 text-[12.5px]" placeholder="Kanal nomi bo'yicha qidirish" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        {rows.slice(0, 8).map((c) => (
          <div key={c.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5" style={{ background: "var(--surface-2)" }}>
            <Avatar name={c.title} src={c.avatarUrl} size={32} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-semibold">{c.title}</p>
              <p className="truncate text-[10px]" style={{ color: "var(--text-mute)" }}>
                {c.type === "channel" ? "kanal" : "guruh"} · {formatCount(c.membersCount)} a'zo
              </p>
            </div>
            <button
              onClick={async () => {
                try {
                  await fetch(`/api/chats/${c.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: c.joined ? "leave" : "join" }) });
                  toast(c.joined ? "Chiqdingiz" : "Qo'shildingiz", "ok");
                  load();
                  if (!c.joined) onJoined(c.id);
                } catch {
                  toast("Bajarilmadi", "err");
                }
              }}
              className="btn !px-2.5 !py-1 text-[11px]"
              style={c.joined ? {} : { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "transparent" }}
            >
              {c.joined ? "Chiqish" : "Kirish"}
            </button>
          </div>
        ))}
        {!rows.length && <p className="py-2 text-center text-[11px]" style={{ color: "var(--text-mute)" }}>Ochiq kanallar topilmadi</p>}
      </div>
    </div>
  );
}

/* ================= 4) YARATISH MODALI (guruh / kanal) ================= */
export function CreateChatModal({ open, onClose, onCreated, people }: { open: boolean; onClose: () => void; onCreated: (id: string) => void; people: { id: string; name: string; avatarUrl: string | null }[] }) {
  const { toast } = useApp();
  const [type, setType] = useState<"group" | "channel">("group");
  const [title, setTitle] = useState("");
  const [about, setAbout] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function create() {
    if (title.trim().length < 3) return toast("Nom kamida 3 belgi bo'lsin", "err");
    setBusy(true);
    try {
      const res = await api<{ id: string }>("/api/chats", { method: "POST", body: { type, title: title.trim(), about, isPublic, memberIds: picked } });
      toast(type === "channel" ? "Kanal yaratildi — siz egasi va bosh adminsiz" : "Guruh yaratildi", "ok");
      setTitle(""); setAbout(""); setPicked([]);
      onClose();
      onCreated(res.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Yaratilmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={type === "channel" ? "Yangi kanal" : "Yangi guruh"}>
      <div className="space-y-3">
        <div className="flex gap-2">
          {([["group", "Guruh", "users"], ["channel", "Kanal", "bolt"]] as const).map(([v, label, icon]) => (
            <button key={v} onClick={() => setType(v)} className="flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-semibold" style={type === v ? { background: "var(--accent)", color: "var(--accent-ink)" } : { background: "var(--surface-2)", color: "var(--text-dim)" }}>
              <Icon name={icon} size={15} /> {label}
            </button>
          ))}
        </div>
        <input className="input" placeholder={type === "channel" ? "Kanal nomi (masalan: Yangiliklar)" : "Guruh nomi"} value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea className="input min-h-[60px] resize-none" placeholder="Tavsif (ixtiyoriy)" value={about} onChange={(e) => setAbout(e.target.value)} />
        <label className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
          <span className="text-[12.5px]">
            Ochiq
            <span className="block text-[10.5px]" style={{ color: "var(--text-mute)" }}>Qidiruvdan topilib, hamma qo'shila oladi</span>
          </span>
          <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="h-5 w-5" style={{ accentColor: "var(--accent)" }} />
        </label>
        {type === "group" && (
          <div className="scroll-thin max-h-40 space-y-1 overflow-y-auto pr-1">
            {people.slice(0, 12).map((p) => (
              <button key={p.id} onClick={() => setPicked((x) => (x.includes(p.id) ? x.filter((i) => i !== p.id) : [...x, p.id]))} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5" style={{ background: picked.includes(p.id) ? "color-mix(in srgb,var(--accent) 12%, transparent)" : "var(--surface-2)" }}>
                <Avatar name={p.name} src={p.avatarUrl} size={28} />
                <span className="text-[12.5px]">{p.name}</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn">Bekor qilish</button>
          <button onClick={create} disabled={busy} className="btn btn-primary">
            <Icon name="plus" size={15} /> Yaratish
          </button>
        </div>
      </div>
    </Modal>
  );
}

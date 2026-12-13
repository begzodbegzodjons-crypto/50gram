"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Copy,
  Eye,
  Info,
  Mic,
  MessageSquare,
  MicOff,
  MonitorUp,
  Radio,
  Send,
  Users,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import type { MessageView } from "@/lib/data";
import { Avatar } from "@/components/Avatar";
import { Composer } from "@/components/chat/Composer";
import { LogoMark } from "@/components/Logo";
import { fmtChatTime, fmtCount, fmtDuration } from "@/lib/format";
import { efirgaQoshilishAction, efirniTugatishAction } from "@/lib/actions";
import { RTC_CONFIG } from "@/lib/rtc-config";
import { g50On } from "@/lib/sync-events";
import { useSync } from "@/components/SyncProvider";

type LiveStreamView = {
  id: number;
  slug: string;
  title: string;
  description: string;
  coverUrl: string | null;
  status: string;
  quality: string;
  peakViewers: number;
  startedAt: number;
  endedAt: number | null;
  chatTitle: string;
  chatEmoji: string;
};

type Person = { userId: number; name: string; emoji: string; avatarColor: string };

/**
 * Jonli efir — WebRTC (host → tomoshabinlar, P2P mesh).
 *
 * Tezlik (Cloudflare bepul reja uchun moslashtirilgan):
 *  • Signalizatsiya /api/sync uzun-poll orqali — hello/offer/answer ~1s ichida.
 *  • Tomoshabin "hello" tez-ketma-ket yuboradi (1.5s × 8, keyin 3s) — ulanish bir necha soniyada.
 *  • Bepul TURN relalari — mobil tarmoq/NAT ortida ham efir ulanadi.
 *  • Ulanish uzilsa — avtomatik qayta ulanish (hello qayta yuboriladi).
 *  • Efir chati inkremental polling (after=lastId) + sync oqimi — to'liq ro'yxat
 *    qayta yuklanmaydi (payload 30-50 baravar kichik).
 */
export function LiveRoom({
  stream,
  host,
  viewers,
  me,
  chat,
  joined,
}: {
  stream: LiveStreamView;
  host: { id: number; name: string; emoji: string; color: string };
  viewers: Person[];
  me: { id: number; name: string; emoji: string; color: string };
  chat: { id: number; title: string; canPost: boolean; messages: MessageView[] } | null;
  joined: boolean;
}) {
  const { setRtc, setSignalCursor, online } = useSync();

  const [messages, setMessages] = useState<MessageView[]>(chat?.messages ?? []);
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [shareOn, setShareOn] = useState(false);
  const [showViewers, setShowViewers] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(() => Math.max(0, Math.floor(((stream.endedAt ?? Date.now()) - stream.startedAt) / 1000)));
  const [liveStatus, setLiveStatus] = useState(stream.status);
  const [streamConnected, setStreamConnected] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const pipRef = useRef<HTMLVideoElement>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const connectedRef = useRef(false);
  const offerInFlightRef = useRef<Set<number>>(new Set());
  const lastChatIdRef = useRef(chat?.messages.at(-1)?.id ?? 0);
  const pendingIceRef = useRef<Map<number, RTCIceCandidateInit[]>>(new Map());
  const lastSignalIdRef = useRef(0);

  const isHost = host.id === me.id;
  const isLive = liveStatus === "jonli";
  const hlsUrl = process.env.NEXT_PUBLIC_LIVE_HLS_URL;

  const setConnected = useCallback((value: boolean) => {
    connectedRef.current = value;
    setStreamConnected(value);
  }, []);

  /* ---------- host kamerasi ---------- */
  const startCamera = useCallback(async () => {
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 960 }, height: { ideal: 540 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = media;
      if (videoRef.current) {
        videoRef.current.srcObject = media;
        await videoRef.current.play().catch(() => undefined);
      }
      if (pipRef.current) {
        pipRef.current.srcObject = media;
        await pipRef.current.play().catch(() => undefined);
      }
      setCameraReady(true);
      setCameraError(null);
    } catch {
      setCameraError("Kamera yoki mikrofonga ruxsat berilmadi. Brauzer sozlamalaridan ruxsat bering.");
    }
  }, []);

  useEffect(() => {
    if (!isHost && !joined) return;
    const kickoff = setTimeout(() => void startCamera(), 0);
    const pcs = pcsRef.current;
    return () => {
      clearTimeout(kickoff);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      pcs.forEach((pc) => pc.close());
      pcs.clear();
    };
  }, [isHost, joined, startCamera]);

  useEffect(() => {
    if (!isLive) return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - stream.startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [isLive, stream.startedAt]);

  /* ---------- signal almashinuvi ---------- */
  const postSignal = useCallback(
    async (to: number, kind: "hello" | "offer" | "answer" | "ice" | "bye", payload?: unknown) => {
      try {
        await fetch(`/api/jonli/${stream.slug}/signal`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ to, kind, payload: payload ?? null }),
        });
      } catch {
        /* tarmoq */
      }
    },
    [stream.slug],
  );

  const flushIce = useCallback(async (pc: RTCPeerConnection, peerId: number) => {
    const pending = pendingIceRef.current.get(peerId) ?? [];
    pendingIceRef.current.set(peerId, []);
    for (const candidate of pending) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* eskirgan */
      }
    }
  }, []);

  /* Host: yangi tomoshabinga offer yuborish */
  const connectViewer = useCallback(
    async (viewerId: number) => {
      if (pcsRef.current.get(viewerId)) return;
      if (!streamRef.current || streamRef.current.getTracks().length === 0) return;
      if (offerInFlightRef.current.has(viewerId)) return;
      offerInFlightRef.current.add(viewerId);
      try {
        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcsRef.current.set(viewerId, pc);
        streamRef.current.getTracks().forEach((track) => pc.addTrack(track, streamRef.current!));
        pc.onicecandidate = (event) => {
          if (event.candidate) void postSignal(viewerId, "ice", event.candidate.toJSON());
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "failed" || pc.connectionState === "closed") {
            // Tomoshabin uzildi — pc'ni tozalash (hello kelsa qayta ulaymiz)
            try {
              pc.close();
            } catch {
              /* yopilgan */
            }
            pcsRef.current.delete(viewerId);
            offerInFlightRef.current.delete(viewerId);
          }
        };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await postSignal(viewerId, "offer", { sdp: pc.localDescription?.toJSON() ?? null });
      } catch {
        pcsRef.current.delete(viewerId);
        offerInFlightRef.current.delete(viewerId);
      }
    },
    [postSignal],
  );

  /* Tomoshabin: offer kelganda javob berish */
  const handleSignal = useCallback(
    async (signal: { kind: string; from: number; payload: unknown }) => {
      if (!isLive) return;
      if (signal.kind === "hello" && isHost) {
        void connectViewer(signal.from);
        return;
      }
      if (signal.kind === "offer") {
        const payload = signal.payload as { sdp?: RTCSessionDescriptionInit } | null;
        if (!payload?.sdp) return;
        try {
          const pc = new RTCPeerConnection(RTC_CONFIG);
          pcsRef.current.set(signal.from, pc);
          pc.ontrack = (event) => {
            const [remote] = event.streams;
            if (remote) {
              remoteStreamRef.current = remote;
              setConnected(true);
            }
          };
          pc.onicecandidate = (event) => {
            if (event.candidate) void postSignal(signal.from, "ice", event.candidate.toJSON());
          };
          pc.onconnectionstatechange = () => {
            if (pc.connectionState === "connected") setConnected(true);
            if (pc.connectionState === "failed" || pc.connectionState === "closed") {
              setConnected(false);
              try {
                pc.close();
              } catch {
                /* yopilgan */
              }
              pcsRef.current.delete(signal.from);
              // Hostga qayta hello — avtomatik qayta ulanish
              if (!isHost) void postSignal(host.id, "hello");
            }
          };
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await flushIce(pc, signal.from);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await postSignal(signal.from, "answer", { sdp: pc.localDescription?.toJSON() ?? null });
        } catch {
          /* javob berilmadi */
        }
        return;
      }
      if (signal.kind === "answer" && isHost) {
        const payload = signal.payload as { sdp?: RTCSessionDescriptionInit } | null;
        const pc = pcsRef.current.get(signal.from);
        if (!payload?.sdp || !pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await flushIce(pc, signal.from);
        } catch {
          /* javob qo'llanmadi */
        }
        return;
      }
      if (signal.kind === "ice") {
        const candidate = signal.payload as RTCIceCandidateInit | null;
        if (!candidate) return;
        const pc = pcsRef.current.get(signal.from);
        if (pc?.remoteDescription) {
          try {
            await pc.addIceCandidate(candidate);
          } catch {
            /* eskirgan */
          }
        } else {
          const list = pendingIceRef.current.get(signal.from) ?? [];
          list.push(candidate);
          pendingIceRef.current.set(signal.from, list);
        }
      }
    },
    [connectViewer, flushIce, host.id, isHost, isLive, postSignal, setConnected],
  );

  /* ---------- sync rejimi + boshlang'ich catch-up ---------- */
  useEffect(() => {
    setRtc("jonli", stream.id);
    return () => setRtc(null, null);
  }, [setRtc, stream.id]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch(`/api/jonli/${stream.slug}/signal?since=0`, { cache: "no-store" });
        if (!response.ok || !alive) return;
        const json = (await response.json()) as {
          signals: Array<{ id: number; kind: string; from: number; payload: unknown }>;
          since: number;
          status: string;
        };
        if (!alive) return;
        setSignalCursor(json.since ?? 0);
        lastSignalIdRef.current = json.since ?? 0;
        if (json.status) setLiveStatus(json.status);
        for (const signal of json.signals) {
          await handleSignal(signal);
        }
      } catch {
        /* tarmoq */
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream.slug]);

  useEffect(() => {
    const off = g50On<{ scope: string; id: number; signals: Array<{ kind: string; from: number; payload: unknown }> }>(
      "g50:signals",
      (event) => {
        if (event.scope !== "jonli" || event.id !== stream.id) return;
        for (const signal of event.signals) void handleSignal(signal);
      },
    );
    const offLive = g50On<{ streamId: number; status: string }>("g50:livestatus", (event) => {
      if (event.streamId !== stream.id) return;
      setLiveStatus(event.status);
      if (event.status !== "jonli") {
        pcsRef.current.forEach((pc) => pc.close());
        pcsRef.current.clear();
        setConnected(false);
      }
    });
    return () => {
      off();
      offLive();
    };
  }, [handleSignal, stream.id]);

  /* ---------- tomoshabin: hostga "hello" (tez boshlanish, keyin sekin) ---------- */
  useEffect(() => {
    if (isHost || !joined || !isLive) return;
    let alive = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      if (!alive) return;
      if (!connectedRef.current && attempts < 48) {
        attempts += 1;
        void postSignal(host.id, "hello");
        timer = setTimeout(tick, attempts <= 8 ? 1500 : 3000);
      } else {
        timer = setTimeout(tick, 2000);
      }
    };
    tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [host.id, isHost, isLive, joined, postSignal]);

  /* ---------- efir chati: inkremental polling + sync oqimi ---------- */
  useEffect(() => {
    const off = g50On<MessageView[]>("g50:messages", (incoming) => {
      const fresh = incoming.filter((message) => message.chatId === chat?.id);
      if (fresh.length === 0) return;
      setMessages((current) => {
        const known = new Set(current.map((message) => message.id));
        const newOnes = fresh.filter((message) => !known.has(message.id));
        if (newOnes.length === 0) return current;
        lastChatIdRef.current = Math.max(lastChatIdRef.current, ...newOnes.map((message) => message.id));
        return [...current, ...newOnes];
      });
    });
    return off;
  }, [chat?.id]);

  useEffect(() => {
    if (!chat) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      try {
        const after = lastChatIdRef.current;
        const url = after > 0 ? `/api/chat/${chat.id}/xabarlar?after=${after}` : `/api/chat/${chat.id}/xabarlar`;
        const response = await fetch(url, { cache: "no-store" });
        if (response.ok && alive) {
          const json = (await response.json()) as { messages: MessageView[]; incremental?: boolean };
          if (json.incremental) {
            if (json.messages.length > 0) {
              setMessages((current) => {
                const known = new Set(current.map((message) => message.id));
                const newOnes = json.messages.filter((message) => !known.has(message.id));
                if (newOnes.length > 0) {
                  lastChatIdRef.current = Math.max(lastChatIdRef.current, ...newOnes.map((message) => message.id));
                  return [...current, ...newOnes];
                }
                return current;
              });
            }
          } else {
            setMessages(json.messages);
            lastChatIdRef.current = json.messages.at(-1)?.id ?? 0;
          }
        }
      } catch {
        /* tarmoq */
      }
      if (alive) timer = setTimeout(() => void poll(), 4000);
    };
    void poll();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [chat?.id]);

  /* ---------- fallback signal poll (sync offline bo'lsa) ---------- */
  useEffect(() => {
    if (!isLive || online) return;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const since = lastSignalIdRef.current;
        const response = await fetch(`/api/jonli/${stream.slug}/signal?since=${since}`, { cache: "no-store" });
        if (!response.ok || !alive) return;
        const json = (await response.json()) as {
          signals: Array<{ id: number; kind: string; from: number; payload: unknown }>;
          since: number;
          status: string;
        };
        lastSignalIdRef.current = json.since ?? since;
        if (json.status) setLiveStatus(json.status);
        for (const signal of json.signals) {
          await handleSignal(signal);
        }
      } catch {
        /* tarmoq */
      }
    }, 6000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [handleSignal, isLive, online, stream.slug]);

  /* ---------- masofaviy oqim elementga ulash ---------- */
  useEffect(() => {
    if (streamConnected && remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
      void remoteVideoRef.current.play().catch(() => undefined);
    }
  }, [streamConnected]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const toggleCamera = () => {
    const next = !cameraOn;
    setCameraOn(next);
    streamRef.current?.getVideoTracks().forEach((track) => (track.enabled = next));
  };
  const toggleMic = () => {
    const next = !micOn;
    setMicOn(next);
    streamRef.current?.getAudioTracks().forEach((track) => (track.enabled = next));
  };
  const shareScreen = async () => {
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = display.getVideoTracks()[0];
      if (videoRef.current) {
        videoRef.current.srcObject = display;
        await videoRef.current.play().catch(() => undefined);
      }
      setShareOn(true);
      // Barcha tomoshabinlarga ekran oqimini almashtirish
      for (const pc of pcsRef.current.values()) {
        const sender = pc.getSenders().find((item) => item.track?.kind === "video");
        if (sender && track) await sender.replaceTrack(track);
      }
      track.onended = async () => {
        setShareOn(false);
        const cameraTrack = streamRef.current?.getVideoTracks()[0];
        for (const pc of pcsRef.current.values()) {
          const sender = pc.getSenders().find((item) => item.track?.kind === "video");
          if (sender && cameraTrack) await sender.replaceTrack(cameraTrack);
        }
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
        }
      };
    } catch {
      setToast("Ekran ulashish bekor qilindi");
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setToast("Havola nusxalandi ✓");
    } catch {
      setToast("Havolani nusxalab bo'lmadi");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col" style={{ background: "#080d13", color: "#eef4fb" }}>
      <header className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 md:px-4">
        <Link href="/jonli" className="icon-btn" aria-label="Orqaga"><ArrowLeft size={19} /></Link>
        <LogoMark size={28} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold" style={{ fontSize: 13 }}>{stream.title}</span>
            {isLive ? <span className="pill pill-live"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> Jonli</span> : <span className="pill">Yakunlangan</span>}
          </div>
          <div className="truncate" style={{ fontSize: 10.5, color: "rgba(238,244,251,.6)" }}>
            {host.name} · {stream.chatEmoji} {stream.chatTitle} · {stream.quality}
          </div>
        </div>
        <span className="pill" style={{ background: "rgba(255,255,255,.1)", color: "#fff" }}><Eye size={12} /> {fmtCount(viewers.length)}</span>
        <span className="pill" style={{ background: "rgba(255,255,255,.1)", color: "#fff" }}><Radio size={12} /> {fmtDuration(elapsed)}</span>
        <button type="button" className="icon-btn" onClick={() => void copyLink()} aria-label="Havolani nusxalash" title="Havolani nusxalash"><Copy size={17} /></button>
        <button type="button" className={`icon-btn md:hidden ${chatOpen ? "active" : ""}`} onClick={() => setChatOpen((value) => !value)} aria-label="Efir chati"><MessageSquare size={17} /></button>
        <button type="button" className={`icon-btn ${showViewers ? "active" : ""}`} onClick={() => setShowViewers((value) => !value)} aria-label="Tomoshabinlar"><Users size={17} /></button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="relative flex min-h-[300px] flex-1 flex-col">
          <div className="relative flex-1 overflow-hidden bg-black">
            {/* Tomoshabin: host oqimi */}
            {!isHost && streamConnected ? (
              <video ref={remoteVideoRef} autoPlay playsInline controls className="h-full w-full object-contain" />
            ) : hlsUrl && !isHost ? (
              <video src={hlsUrl} autoPlay muted playsInline controls className="h-full w-full object-contain" />
            ) : isHost && cameraReady && cameraOn ? (
              <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" style={{ transform: shareOn ? "none" : "scaleX(-1)" }} />
            ) : stream.coverUrl ? (
              <img src={stream.coverUrl} alt={stream.title} className="h-full w-full object-cover opacity-70" />
            ) : (
              <div className="grid h-full w-full place-items-center" style={{ background: "linear-gradient(135deg, #132234, #1d2c46)" }}>
                <div className="flex flex-col items-center gap-3">
                  <Avatar emoji={host.emoji} color={host.color} size={84} live={isLive} label={host.name} />
                  <span className="font-semibold" style={{ fontSize: 15 }}>{host.name}</span>
                  {!isHost && joined && isLive ? (
                    <span className="pill" style={{ background: "rgba(255,255,255,.1)", color: "#fff", fontSize: 10 }}>
                      {streamConnected ? "Ulandi" : "Efirga ulanmoqda…"}
                    </span>
                  ) : null}
                </div>
              </div>
            )}

            <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,.35), transparent 30%, transparent 65%, rgba(0,0,0,.7))" }} />

            <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
              {isLive ? <span className="pill pill-live"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> Jonli efir</span> : <span className="pill" style={{ background: "rgba(0,0,0,.5)", color: "#fff" }}>Efir yakunlandi</span>}
              <span className="pill" style={{ background: "rgba(0,0,0,.5)", color: "#fff" }}><Eye size={11} /> {fmtCount(viewers.length)} tomoshabin</span>
              <span className="pill" style={{ background: "rgba(0,0,0,.5)", color: "#fff" }}>{stream.quality}</span>
            </div>

            <div className="absolute inset-x-3 bottom-3">
              <div className="font-display font-bold" style={{ fontSize: "clamp(16px, 2.2vw, 24px)" }}>{stream.title}</div>
              <div className="mt-0.5 flex items-center gap-1.5" style={{ fontSize: 11.5, color: "rgba(255,255,255,.75)" }}>
                <Avatar emoji={host.emoji} color={host.color} size={18} label={host.name} />
                {host.name} · {fmtChatTime(stream.startedAt)} dan beri
              </div>
            </div>

            {!isHost && joined && !streamConnected ? (
              <div className="absolute bottom-16 right-3 h-24 w-40 overflow-hidden rounded-xl" style={{ border: "1px solid rgba(255,255,255,.2)", background: "#000", boxShadow: "0 10px 30px rgba(0,0,0,.4)" }}>
                <video ref={pipRef} autoPlay muted playsInline className="h-full w-full object-cover" style={{ transform: "scaleX(-1)" }} />
                <span className="absolute left-1.5 top-1.5 rounded px-1 py-0.5" style={{ background: "rgba(0,0,0,.55)", fontSize: 9 }}>Siz</span>
              </div>
            ) : null}

            {cameraError ? (
              <div className="absolute inset-x-3 top-14 rounded-xl px-3 py-2" style={{ background: "rgba(220,38,38,.85)", fontSize: 11.5 }}>
                {cameraError}
              </div>
            ) : null}

            {!isHost && !joined && isLive ? (
              <div className="absolute inset-0 grid place-items-center" style={{ background: "rgba(4,8,12,.55)", backdropFilter: "blur(2px)" }}>
                <form action={efirgaQoshilishAction} className="flex flex-col items-center gap-2 rounded-2xl px-5 py-4" style={{ background: "rgba(9,16,24,.86)", border: "1px solid rgba(255,255,255,.12)" }}>
                  <input type="hidden" name="streamId" value={stream.id} />
                  <input type="hidden" name="slug" value={stream.slug} />
                  <Radio size={22} style={{ color: "#ff6b76" }} />
                  <div className="font-semibold" style={{ fontSize: 13 }}>Efirga qo&apos;shilish</div>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.65)" }}>Host oqimini tomosha qilasiz</div>
                  <button type="submit" className="btn btn-primary" style={{ height: 34 }}><Video size={14} /> Qo&apos;shilish</button>
                </form>
              </div>
            ) : null}

            {!isLive ? (
              <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 flex-col items-center gap-1">
                <span className="font-display font-bold" style={{ fontSize: 20 }}>Efir yakunlandi</span>
                <span style={{ fontSize: 12, color: "rgba(255,255,255,.7)" }}>
                  Jami {fmtCount(stream.peakViewers)} ko&apos;rish · {fmtDuration(elapsed)} davomiylik
                </span>
                <Link href={`/suhbatlar/${chat?.id ?? ""}`} className="btn btn-primary mt-2" style={{ height: 32 }}>Suhbatga o&apos;tish</Link>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 px-3 py-2">
            <button type="button" className={`icon-btn ${micOn ? "active" : ""}`} onClick={toggleMic} aria-label="Mikrofon" style={{ color: micOn ? "#8ef0c2" : "#ff9b9b" }}>
              {micOn ? <Mic size={18} /> : <MicOff size={18} />}
            </button>
            <button type="button" className={`icon-btn ${cameraOn ? "active" : ""}`} onClick={toggleCamera} aria-label="Kamera" style={{ color: cameraOn ? "#8ef0c2" : "#ff9b9b" }}>
              {cameraOn ? <Video size={18} /> : <VideoOff size={18} />}
            </button>
            <button type="button" className={`icon-btn ${shareOn ? "active" : ""}`} onClick={() => void shareScreen()} aria-label="Ekranni ulashish">
              <MonitorUp size={18} />
            </button>
            <span className="ml-1 flex items-center gap-1.5" style={{ fontSize: 11, color: "rgba(255,255,255,.65)" }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: isHost ? (cameraReady ? "#2ecc71" : "#ff9b9b") : streamConnected ? "#2ecc71" : "#ff9b9b" }} />
              {isHost ? (cameraReady ? "Kamera ulangan" : "Kamera ulanmagan") : streamConnected ? "Efir ulangan" : "Efirga ulanmoqda"}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {isHost && isLive ? (
                <form action={efirniTugatishAction}>
                  <input type="hidden" name="streamId" value={stream.id} />
                  <button type="submit" className="btn btn-danger" style={{ height: 34 }}><X size={14} /> Efirni tugatish</button>
                </form>
              ) : (
                <Link href="/jonli" className="btn btn-ghost" style={{ height: 34, color: "#fff", borderColor: "rgba(255,255,255,.2)" }}><ArrowLeft size={14} /> Jonli efirlar</Link>
              )}
            </div>
          </div>
        </div>

        <aside className={`${chatOpen ? "flex" : "hidden"} h-[46vh] w-full shrink-0 flex-col border-t border-white/10 md:h-auto md:w-[330px] md:border-l md:border-t-0 md:flex`} style={{ background: "#0c141d" }}>
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
            <span className="font-semibold" style={{ fontSize: 12.5 }}>{stream.chatEmoji} {stream.chatTitle}</span>
            <span className="pill" style={{ background: "rgba(255,255,255,.1)", color: "#fff" }}><Users size={11} /> {viewers.length}</span>
          </div>

          {showViewers ? (
            <div className="scroll-area flex-1 overflow-y-auto p-2">
              {viewers.map((viewer) => (
                <div key={viewer.userId} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                  <Avatar emoji={viewer.emoji} color={viewer.avatarColor} size={28} label={viewer.name} />
                  <span className="truncate" style={{ fontSize: 12 }}>{viewer.name}{viewer.userId === me.id ? " (siz)" : ""}</span>
                </div>
              ))}
              {viewers.length === 0 ? <p style={{ fontSize: 11.5, opacity: 0.6 }}>Hozircha tomoshabin yo&apos;q.</p> : null}
            </div>
          ) : (
            <div className="scroll-area flex-1 overflow-y-auto p-2">
              {messages.length === 0 ? (
                <p style={{ fontSize: 11.5, opacity: 0.6 }}>Chat bo&apos;sh. Birinchi xabarni yozing.</p>
              ) : (
                messages.map((message) => (
                  <div key={message.id} className="mb-2 flex items-start gap-2">
                    {message.kind === "tizim" ? (
                      <div className="w-full text-center" style={{ fontSize: 10.5, color: "rgba(255,255,255,.5)" }}>{message.body}</div>
                    ) : (
                      <>
                        <Avatar emoji={message.senderEmoji} color={message.senderColor} size={24} label={message.senderName} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold" style={{ fontSize: 10.5, color: message.senderColor }}>{message.senderName}</span>
                            <span style={{ fontSize: 9, opacity: 0.45 }}>{fmtChatTime(message.createdAt)}</span>
                          </div>
                          {message.mediaUrl && message.kind === "rasm" ? (
                            <img src={message.mediaUrl} alt="" loading="lazy" className="mt-1 max-h-32 rounded-lg object-cover" />
                          ) : null}
                          <div style={{ fontSize: 11.5, lineHeight: 1.5, color: "rgba(255,255,255,.85)", whiteSpace: "pre-wrap" }}>{message.body}</div>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {chat && chat.canPost ? (
            <Composer
              chatId={chat.id}
              chatTitle={chat.title}
              canPost
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(null)}
              onSent={(message) => setMessages((current) => [...current, message])}
            />
          ) : (
            <div className="border-t border-white/10 p-3" style={{ fontSize: 11.5, color: "rgba(255,255,255,.6)" }}>
              <Info size={13} className="mb-1" /> Bu kanalda faqat adminlar yozadi. Efirni tomosha qilishda davom eting.
            </div>
          )}
        </aside>
      </div>

      {toast ? (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl px-4 py-2" style={{ background: "rgba(15,23,32,.95)", border: "1px solid rgba(255,255,255,.12)", fontSize: 12 }}>
          {toast}
        </div>
      ) : null}

      {isHost ? (
        <div className="flex items-center justify-center gap-2 px-3 py-1.5" style={{ background: "rgba(255,255,255,.04)", fontSize: 10.5, color: "rgba(255,255,255,.55)" }}>
          <Info size={11} /> WebRTC P2P efir: kamera va ovoz tomoshabinlarga to&apos;g&apos;ridan-to&apos;g&apos;ri yuboriladi
        </div>
      ) : null}

      {!chat ? (
        <div className="border-t border-white/10 px-3 py-2" style={{ fontSize: 11.5 }}>
          <Send size={12} className="mr-1 inline" /> Efir chatiga qo&apos;shilish uchun suhbatga a&apos;zo bo&apos;ling.
        </div>
      ) : null}
    </div>
  );
}

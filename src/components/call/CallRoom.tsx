"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneOff,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
} from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { LogoMark, Wordmark } from "@/components/Logo";
import { fmtDuration } from "@/lib/format";
import { MediaRelay, type RelayState } from "@/lib/media-relay";
import { qongiroqniQabulQilishAction, qongiroqniTugatishAction } from "@/lib/actions";
import { startRingtone } from "@/lib/ringtone";
import { RTC_CONFIG } from "@/lib/rtc-config";
import { g50On } from "@/lib/sync-events";
import { useSync } from "@/components/SyncProvider";

export type CallRoomData = {
  id: number;
  chatId: number;
  chatTitle: string;
  chatEmoji: string;
  kind: string;
  status: string;
  duration: number;
  startedAt: number;
  /** Qabul qilingan vaqt — taymer SHU vaqtdan hisoblanadi (Telegram mantiqi) */
  answeredAt?: number | null;
  initiatorId: number;
  initiatorName: string;
  initiatorEmoji: string;
  initiatorColor: string;
  myStatus?: string | null;
  peerId?: number | null;
  peerName?: string | null;
  peerEmoji?: string | null;
  peerColor?: string | null;
  participants: Array<{ userId: number; name: string; emoji: string; avatarColor: string; status: string }>;
};

const STATUS_LABEL: Record<string, string> = {
  jiringlamoqda: "Qo'ng'iroq qilinmoqda…",
  davom: "Suhbat davom etmoqda",
  tugadi: "Qo'ng'iroq yakunlandi",
  o_tkazildi: "Qo'ng'iroq o'tkazib yuborildi",
  rad: "Qo'ng'iroq rad etildi",
};

type SyncRoomLike = {
  callId: number;
  status: string;
  duration: number;
  participants: Array<{ userId: number; status: string }>;
};

/**
 * Qo'ng'iroq xonasi — WebRTC video/ovoz (1:1 va guruh mesh).
 *
 * Tezlik va ishonchlilik:
 *  • Signalizatsiya /api/sync uzun-poll orqali — offer/answer/ICE ~1s ichida yetadi
 *    (avvalgi 1.2s interval polling'dan 3-4 baravar tez).
 *  • Bepul TURN relalari (openrelay) — NAT/simmetrik firewall ortida ham ulanadi.
 *  • Guruh mesh: ishtirokchilar juft-juft bog'lanadi (kichik id offer yuboradi).
 *  • Ulanish uzilsa (failed) — avtomatik qayta urinish (hello nudge).
 */
export function CallRoom({
  room,
  me,
}: {
  room: CallRoomData;
  me: { id: number; name: string; emoji: string; avatarColor: string };
}) {
  const { setRtc, setSignalCursor, online } = useSync();

  const [status, setStatus] = useState(room.status);
  const [duration, setDuration] = useState(room.duration);
  const [elapsed, setElapsed] = useState(0);
  const [participants, setParticipants] = useState(room.participants);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraOn, setCameraOn] = useState(room.kind === "video");
  const [micOn, setMicOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [peerConnected, setPeerConnected] = useState(false);
  const [peerStream, setPeerStream] = useState<MediaStream | null>(null);
  const [connectedIds, setConnectedIds] = useState<number[]>([]);
  const [networkNote, setNetworkNote] = useState<string | null>(null);
  // ZAXIRA OQIM (WSS relley): P2P ulanmagan tarmoqlarda ham ovoz/videyo o'tadi.
  // "off" → "connecting" → "live" — foydalanuvchiga neytral matn ko'rsatiladi.
  const [relayState, setRelayState] = useState<RelayState>("off");
  const [relayMedia, setRelayMedia] = useState<{ url: string; mime: string; hasVideo: boolean } | null>(null);
  // MANTIQ: kamera/mikrofon ruxsat etilmasa ham qo'ng'iroq davom etadi (faqat eshitish rejimi).
  // Mesh ulanishi media holatidan qat'i nazar, max 2.5s ichida boshlanadi.
  const [mediaSettled, setMediaSettled] = useState(false);

  const selfVideoRef = useRef<HTMLVideoElement>(null);
  const peerVideoRef = useRef<HTMLVideoElement>(null);
  const peerAudioRef = useRef<HTMLAudioElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const relayRef = useRef<MediaRelay | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pcsRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const offerInFlightRef = useRef<Set<number>>(new Set());
  const pendingIceRef = useRef<Map<number, RTCIceCandidateInit[]>>(new Map());
  const retriedRef = useRef<Set<number>>(new Set());
  const isVideo = room.kind === "video";
  const isCaller = me.id === room.initiatorId;
  const isGroupCall = room.participants.length > 2;

  const active = status === "davom";
  const finished = status === "tugadi" || status === "o_tkazildi" || status === "rad";
  const isRinging = status === "jiringlamoqda";

  /* ---------- lokal media ---------- */
  const startMedia = useCallback(async () => {
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: isVideo ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" } : false,
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = media;
      if (selfVideoRef.current && isVideo) {
        selfVideoRef.current.srcObject = media;
        await selfVideoRef.current.play().catch(() => undefined);
      }
      setCameraReady(true);
      setMediaError(null);
    } catch {
      // MANTIQ (Telegram kabi): mikrofon/kamera bo'lmasa ham qo'ng'iroq davom etadi —
      // JIMGINA audio trek yaratiladi (faqat eshitish + qarshi tomon eshitadi) va
      // zaxira oqim uchun ham ishonchli trek bo'ladi.
      setCameraReady(false);
      setMediaError(
        isVideo
          ? "Kamera topilmadi yoki ruxsat berilmadi. Ovozli rejimda davom etishingiz mumkin."
          : "Mikrofon ruxsati berilmadi. Brauzer sozlamalarini tekshiring.",
      );
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          const ctx = new Ctx();
          audioCtxRef.current = ctx;
          const gain = ctx.createGain();
          gain.gain.value = 0;
          const osc = ctx.createOscillator();
          osc.frequency.value = 1;
          osc.connect(gain);
          const dst = ctx.createMediaStreamDestination();
          gain.connect(dst);
          osc.start();
          if (!streamRef.current) streamRef.current = dst.stream;
        }
      } catch {
        /* jimgina — media yo'q bo'lsa ham qo'ng'iroq davom etadi */
      }
    } finally {
      // MANTIQ: media muvaffaqiyatli bo'lmasa ham qo'ng'iroq oqimi davom etadi
      setMediaSettled(true);
    }
  }, [isVideo]);

  /* ---------- signallarni qayta ishlash ---------- */
  const postSignal = useCallback(
    async (to: number, kind: "hello" | "offer" | "answer" | "ice" | "bye", payload?: unknown) => {
      try {
        await fetch(`/api/qongiroq/${room.id}/signal`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ to, kind, payload: payload ?? null }),
        });
      } catch {
        /* tarmoq */
      }
    },
    [room.id],
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection, peerId: number) => {
    const pending = pendingIceRef.current.get(peerId) ?? [];
    pendingIceRef.current.set(peerId, []);
    for (const candidate of pending) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* eskirgan candidate */
      }
    }
  }, []);

  const markConnected = useCallback((peerId: number, connected: boolean) => {
    setConnectedIds((current) => {
      const has = current.includes(peerId);
      if (connected && !has) return [...current, peerId];
      if (!connected && has) return current.filter((id) => id !== peerId);
      return current;
    });
  }, []);

  const ensurePc = useCallback(
    (peerId: number): RTCPeerConnection => {
      const existing = pcsRef.current.get(peerId);
      if (existing) return existing;
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcsRef.current.set(peerId, pc);

      streamRef.current?.getTracks().forEach((track) => pc.addTrack(track, streamRef.current!));

      pc.onicecandidate = (event) => {
        if (event.candidate) void postSignal(peerId, "ice", event.candidate.toJSON());
      };
      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          setPeerStream(stream);
          markConnected(peerId, true);
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          markConnected(peerId, true);
          setNetworkNote(null);
        }
        if (pc.connectionState === "failed") {
          markConnected(peerId, false);
          // Avtomatik qayta urinish: pc'ni yopib, hello nudge yuborish
          if (!retriedRef.current.has(peerId)) {
            retriedRef.current.add(peerId);
            try {
              pc.close();
            } catch {
              /* yopilgan */
            }
            pcsRef.current.delete(peerId);
            offerInFlightRef.current.delete(peerId);
            void postSignal(peerId, "hello");
            setNetworkNote("Ulanish uzildi — qayta ulanmoqda…");
          }
        }
        if (pc.connectionState === "closed") markConnected(peerId, false);
      };
      return pc;
    },
    [markConnected, postSignal],
  );

  /** Offer yuborish — bir vaqtda bitta offer per peer. Media yo'q bo'lsa ham recvonly offer yuboriladi. */
  const offerPeer = useCallback(
    async (peerId: number) => {
      if (offerInFlightRef.current.has(peerId) || pcsRef.current.has(peerId)) return;
      offerInFlightRef.current.add(peerId);
      try {
        const pc = ensurePc(peerId);
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: isVideo });
        await pc.setLocalDescription(offer);
        await postSignal(peerId, "offer", { sdp: pc.localDescription?.toJSON() ?? null });
      } catch {
        pcsRef.current.delete(peerId);
        offerInFlightRef.current.delete(peerId);
      }
    },
    [ensurePc, isVideo, postSignal],
  );

  const handleSignal = useCallback(
    async (signal: { kind: string; from: number; payload: unknown }) => {
      if (finished) return;
      if (signal.kind === "hello") {
        // Kichik id'dagi tomon offer yuboradi — mesh'da aniq rol bo'linishi
        if (me.id < signal.from) void offerPeer(signal.from);
        return;
      }
      if (signal.kind === "offer") {
        const payload = signal.payload as { sdp?: RTCSessionDescriptionInit } | null;
        if (!payload?.sdp) return;
        try {
          const pc = ensurePc(signal.from);
          offerInFlightRef.current.delete(signal.from);
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await flushPendingIce(pc, signal.from);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await postSignal(signal.from, "answer", { sdp: pc.localDescription?.toJSON() ?? null });
        } catch {
          /* javob berilmadi */
        }
        return;
      }
      if (signal.kind === "answer") {
        const payload = signal.payload as { sdp?: RTCSessionDescriptionInit } | null;
        if (!payload?.sdp) return;
        const pc = pcsRef.current.get(signal.from);
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await flushPendingIce(pc, signal.from);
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
            /* eskirgan candidate */
          }
        } else {
          const list = pendingIceRef.current.get(signal.from) ?? [];
          list.push(candidate);
          pendingIceRef.current.set(signal.from, list);
        }
      }
    },
    [ensurePc, finished, flushPendingIce, me.id, offerPeer, postSignal],
  );

  /* ---------- sync rejimi + boshlang'ich signal catch-up ---------- */
  useEffect(() => {
    setRtc("qongiroq", room.id);
    return () => setRtc(null, null);
  }, [room.id, setRtc]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch(`/api/qongiroq/${room.id}/signal?since=0`, { cache: "no-store" });
        if (!response.ok || !alive) return;
        const json = (await response.json()) as {
          signals: Array<{ id: number; kind: string; from: number; payload: unknown }>;
          since: number;
        };
        if (!alive) return;
        setSignalCursor(json.since ?? 0);
        for (const signal of json.signals) {
          await handleSignal(signal);
        }
      } catch {
        /* tarmoq — sync oqimi baribir ishlaydi */
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id]);

  useEffect(() => {
    const off = g50On<{ scope: string; id: number; signals: Array<{ kind: string; from: number; payload: unknown }> }>(
      "g50:signals",
      (event) => {
        if (event.scope !== "qongiroq" || event.id !== room.id) return;
        for (const signal of event.signals) void handleSignal(signal);
      },
    );
    return off;
  }, [handleSignal, room.id]);

  const refreshRoom = useCallback(async () => {
    try {
      const response = await fetch(`/api/qongiroq/${room.id}`, { cache: "no-store" });
      if (!response.ok) return;
      const json = (await response.json()) as CallRoomData;
      setStatus(json.status);
      setParticipants(json.participants);
      if (json.duration) setDuration(json.duration);
    } catch {
      /* tarmoq */
    }
  }, [room.id]);

  /* ---------- xona holati: sync orqali, offline bo'lsa fallback poll ---------- */
  useEffect(() => {
    const off = g50On<SyncRoomLike>("g50:room", (next) => {
      if (next.callId !== room.id) return;
      setStatus(next.status);
      if (next.duration) setDuration(next.duration);
      setParticipants((current) => {
        if (next.participants.length !== current.length) {
          // yangi ishtirokchi — serverdan to'liq ma'lumot olish kerak bo'ladi
          void refreshRoom();
          return current;
        }
        return current.map((person) => {
          const updated = next.participants.find((row) => row.userId === person.userId);
          return updated ? { ...person, status: updated.status } : person;
        });
      });
    });
    return off;
  }, [refreshRoom, room.id]);

  useEffect(() => {
    if (finished) return;
    if (online) return; // sync ishlayapti — poll shart emas
    const timer = setInterval(() => void refreshRoom(), 5000);
    return () => clearInterval(timer);
  }, [finished, online, refreshRoom]);

  /* ---------- mesh ulanishlarni boshlash (holat imzosi o'zgarganda) ---------- */
  const roomSignature = participants.map((person) => `${person.userId}:${person.status}`).join("|");
  useEffect(() => {
    if (finished || !mediaSettled) return;
    // Qoidalar: kichik id offer yuboradi, katta id kutadi (hello nudge bilan)
    for (const person of participants) {
      if (person.userId === me.id) continue;
      if (person.status !== "qoshildi") continue;
      if (pcsRef.current.has(person.userId)) continue;
      if (me.id < person.userId) {
        void offerPeer(person.userId);
      } else {
        void postSignal(person.userId, "hello");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomSignature, mediaSettled, finished]);

  /* ---------- hello nudge davri (ulanmaguncha) ---------- */
  useEffect(() => {
    if (finished || !mediaSettled) return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 20) return;
      const targets = participants.filter(
        (person) => person.userId !== me.id && person.status === "qoshildi" && !connectedIds.includes(person.userId),
      );
      for (const person of targets) {
        if (me.id < person.userId) {
          void offerPeer(person.userId);
        } else {
          void postSignal(person.userId, "hello");
        }
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [mediaSettled, connectedIds, finished, me.id, offerPeer, participants, postSignal]);

  /* ---------- lokal media start ---------- */
  useEffect(() => {
    const kickoff = setTimeout(() => void startMedia(), 0);
    // Media ruxsat berilmasa yoki kechiksa — mesh baribir 2.5s dan keyin boshlanadi
    const settle = setTimeout(() => setMediaSettled(true), 2500);
    return () => {
      clearTimeout(kickoff);
      clearTimeout(settle);
      relayRef.current?.close();
      relayRef.current = null;
      audioCtxRef.current?.close().catch(() => undefined);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      pcsRef.current.forEach((pc) => pc.close());
      pcsRef.current.clear();
    };
  }, [startMedia]);

  /* ---------- davomiylik: QABUL qilingan vaqtdan hisoblanadi (Telegram mantiqi) ---------- */
  useEffect(() => {
    if (status !== "davom") return;
    const answerTime = room.answeredAt ?? room.startedAt;
    const timer = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - answerTime) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [status, room.answeredAt, room.startedAt]);

  /* ---------- qo'ng'iroq ovozlari ---------- */
  useEffect(() => {
    if (finished || peerConnected || relayState !== "off" || isGroupCall) return;
    const stop = startRingtone(isCaller ? "outgoing" : "incoming");
    return () => stop();
  }, [finished, isCaller, isGroupCall, peerConnected, relayState]);

  /* ---------- zaxira oqim (WSS relley): P2P ulanmaganda avtomatik yoqiladi ---------- */
  const anyPeerConnected = peerConnected || connectedIds.length > 0;
  useEffect(() => {
    if (finished || isGroupCall) return;
    if (active && !anyPeerConnected) {
      const timer = setTimeout(() => {
        const stream = streamRef.current;
        if (!stream || stream.getTracks().length === 0) return;
        if (relayRef.current) return;
        const relay = new MediaRelay({
          room: room.id,
          kind: isVideo ? "video" : "audio",
          stream,
          onState: setRelayState,
          onRemoteMedia: setRelayMedia,
          onRemoteLeft: () => setRelayMedia(null),
        });
        relayRef.current = relay;
        void relay.start();
      }, 8_000);
      return () => clearTimeout(timer);
    }
    // MANTIQ: P2P keyinroq ulansa — sifatli yo'ldan davom etamiz, relay yopiladi
    if (anyPeerConnected && relayRef.current) {
      relayRef.current.close();
      relayRef.current = null;
      setRelayState("off");
      setRelayMedia(null);
    }
  }, [active, anyPeerConnected, finished, isGroupCall, isVideo, room.id]);

  const mediaConnected = anyPeerConnected || relayState === "live";

  /* ---------- masofaviy oqimni elementlarga ulash (P2P yoki zaxira oqim) ---------- */
  useEffect(() => {
    if (relayMedia) {
      if (relayMedia.hasVideo && isVideo && peerVideoRef.current) {
        peerVideoRef.current.srcObject = null;
        peerVideoRef.current.src = relayMedia.url;
        void peerVideoRef.current.play().catch(() => undefined);
      }
      if (peerAudioRef.current) {
        peerAudioRef.current.srcObject = null;
        peerAudioRef.current.src = relayMedia.url;
        void peerAudioRef.current.play().catch(() => undefined);
      }
      return;
    }
    if (peerStream && isVideo && peerVideoRef.current) {
      peerVideoRef.current.src = "";
      peerVideoRef.current.srcObject = peerStream;
      void peerVideoRef.current.play().catch(() => undefined);
    }
    if (peerStream && peerAudioRef.current) {
      peerAudioRef.current.src = "";
      peerAudioRef.current.srcObject = peerStream;
      void peerAudioRef.current.play().catch(() => undefined);
    }
  }, [peerStream, relayMedia, isVideo]);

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
      for (const pc of pcsRef.current.values()) {
        const sender = pc.getSenders().find((item) => item.track?.kind === "video");
        if (sender && track) await sender.replaceTrack(track);
      }
      if (selfVideoRef.current) {
        selfVideoRef.current.srcObject = display;
        await selfVideoRef.current.play().catch(() => undefined);
      }
      setSharing(true);
      track.onended = async () => {
        setSharing(false);
        const cameraTrack = streamRef.current?.getVideoTracks()[0];
        for (const pc of pcsRef.current.values()) {
          const sender = pc.getSenders().find((item) => item.track?.kind === "video");
          if (sender && cameraTrack) await sender.replaceTrack(cameraTrack);
        }
        if (selfVideoRef.current && streamRef.current) {
          selfVideoRef.current.srcObject = streamRef.current;
        }
      };
    } catch {
      setSharing(false);
    }
  };

  const shownSeconds = active ? Math.max(elapsed, duration) : duration;
  const self = participants.find((person) => person.userId === me.id);
  const others = participants.filter((person) => person.userId !== me.id);
  const peer = others[0];
  const peerLabel = peer?.name ?? room.peerName ?? room.initiatorName;

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden" style={{ background: "radial-gradient(circle at 20% 10%, #16283d, #080e15 55%, #060a10)" }}>
      <header className="flex items-center gap-2.5 px-4 py-3">
        <Link href={`/suhbatlar/${room.chatId}`} className="icon-btn" style={{ color: "rgba(255,255,255,.7)" }} aria-label="Orqaga">
          <ArrowLeft size={19} />
        </Link>
        <LogoMark size={30} />
        <div>
          <Wordmark size={17} className="block" />
          <span style={{ fontSize: 10, color: "rgba(255,255,255,.55)" }}>
            {isVideo ? "Video qo'ng'iroq" : "Ovozli qo'ng'iroq"} · xavfsiz ulanish
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="pill" style={{ background: "rgba(255,255,255,.08)", color: "#fff" }} title="Signal kanali">
            <Wifi size={11} /> {online ? "jonli" : "kutish"}
          </span>
          <span className="pill" style={{ background: "rgba(255,255,255,.08)", color: "#fff" }}>
            <ShieldCheck size={11} /> Shifrlangan
          </span>
          <span className="pill" style={{ background: "rgba(255,255,255,.08)", color: "#fff" }}>
            <Users size={11} /> {participants.length}
          </span>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 pb-4">
        {/* Masofaviy video (peer) */}
        <div className="relative w-full">
          <div
            className="relative mx-auto aspect-video w-full max-w-3xl overflow-hidden rounded-2xl"
            style={{ background: "linear-gradient(135deg, #101b28, #182738)", border: "1px solid rgba(255,255,255,.08)" }}
          >
            {isVideo && (peerStream || relayMedia?.hasVideo) ? (
              <video ref={peerVideoRef} autoPlay playsInline className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2">
                <span className="relative">
                  {isRinging || !mediaConnected ? (
                    <span className="absolute inset-0 animate-ping rounded-full" style={{ background: "rgba(59,155,255,.16)" }} />
                  ) : null}
                  <Avatar
                    emoji={peer?.emoji ?? room.initiatorEmoji}
                    color={peer?.avatarColor ?? room.initiatorColor}
                    size={116}
                    label={peerLabel}
                  />
                </span>
                <h1 className="font-display font-bold text-white" style={{ fontSize: 22 }}>{peerLabel}</h1>
                <span style={{ fontSize: 12, color: mediaConnected ? "#8ef0c2" : "rgba(255,255,255,.6)" }}>
                  {mediaConnected
                    ? relayState === "live"
                      ? "Ulanish o'rnatildi · zaxira oqim"
                      : "Ulanish o'rnatildi · ovoz yoqilgan"
                    : isRinging
                      ? "Jiringlamoqda…"
                      : "Ulanish kutilmoqda…"}
                </span>
              </div>
            )}

            {isVideo && (peerStream || relayMedia?.hasVideo) ? (
              <div className="absolute left-2.5 top-2.5 flex gap-1.5">
                <span className="pill" style={{ background: "rgba(0,0,0,.5)", color: "#fff", fontSize: 9.5 }}>
                  {peerLabel}
                </span>
              </div>
            ) : null}
            <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-lg px-2 py-1" style={{ background: "rgba(0,0,0,.55)", fontSize: 10 }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: mediaConnected ? "#2ecc71" : "#f5a623" }} />
              {mediaConnected ? "Ulandi" : "Ulanmoqda…"}
            </div>
            {isVideo && sharing ? (
              <div className="absolute left-2.5 bottom-2.5">
                <span className="pill" style={{ background: "rgba(59,155,255,.4)", color: "#fff", fontSize: 9.5 }}>Ekran ulashilmoqda</span>
              </div>
            ) : null}
            {networkNote ? (
              <div className="absolute left-2.5 top-2.5">
                <span className="pill" style={{ background: "rgba(245,166,35,.35)", color: "#fff", fontSize: 9.5 }}>{networkNote}</span>
              </div>
            ) : null}
          </div>

          {/* O'z videomiz — kichik oyna */}
          {isVideo && cameraReady && cameraOn ? (
            <div
              className="absolute bottom-3 right-3 h-28 w-40 overflow-hidden rounded-xl md:h-32 md:w-48"
              style={{ border: "1px solid rgba(255,255,255,.2)", background: "#000", boxShadow: "0 10px 30px rgba(0,0,0,.4)" }}
            >
              <video ref={selfVideoRef} autoPlay muted playsInline className="h-full w-full object-cover" style={{ transform: sharing ? "none" : "scaleX(-1)" }} />
              <span className="absolute left-1.5 top-1.5 rounded px-1 py-0.5" style={{ background: "rgba(0,0,0,.55)", fontSize: 9 }}>Siz</span>
              {!micOn ? (
                <span className="absolute bottom-1 left-1.5 rounded px-1" style={{ background: "rgba(220,38,38,.8)", fontSize: 9 }}>
                  <MicOff size={9} />
                </span>
              ) : null}
            </div>
          ) : null}

          {mediaError ? (
            <div className="mx-auto mt-2 max-w-3xl rounded-xl px-3 py-2" style={{ background: "rgba(220,38,38,.18)", color: "#ffc9c9", fontSize: 11.5, border: "1px solid rgba(220,38,38,.3)" }}>
              {mediaError}
            </div>
          ) : null}
        </div>

        {!isVideo || !(peerStream || relayMedia?.hasVideo) ? (
          <div className="mt-3 flex flex-col items-center gap-1" style={{ fontSize: 12.5, color: active && mediaConnected ? "#8ef0c2" : "rgba(255,255,255,.6)" }}>
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: active && mediaConnected ? "#2ecc71" : "rgba(255,255,255,.4)" }} />
              {active && mediaConnected
                ? `Suhbat davom etmoqda · ${fmtDuration(shownSeconds)}`
                : relayState === "connecting"
                  ? "Ulanish zaxira oqimga o'tkazilmoqda…"
                  : STATUS_LABEL[status] ?? STATUS_LABEL.jiringlamoqda}
              <span className="muted" style={{ fontSize: 11 }}>· {room.chatEmoji} {room.chatTitle}</span>
            </div>
            {relayState === "live" ? (
              <div className="muted" style={{ fontSize: 10.5 }}>
                Suhbat barqaror kanal orqali davom etmoqda — ovozda biroz kechikish mumkin
              </div>
            ) : null}
          </div>
        ) : null}

        {isGroupCall ? (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {others.slice(0, 6).map((person) => {
              const connected = connectedIds.includes(person.userId);
              return (
                <div key={person.userId} className="flex items-center gap-2 rounded-xl px-2.5 py-1.5" style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.08)" }}>
                  <Avatar emoji={person.emoji} color={person.avatarColor} size={26} online={connected} label={person.name} />
                  <span style={{ fontSize: 11.5 }}>{person.name}</span>
                  <span style={{ fontSize: 9.5, color: connected ? "#8ef0c2" : "rgba(255,255,255,.5)" }}>
                    {connected ? "ulandi" : person.status === "qoshildi" ? "ulanmoqda" : "taklif qilindi"}
                  </span>
                </div>
              );
            })}
            <div className="rounded-xl px-2.5 py-1.5" style={{ background: "rgba(255,255,255,.04)", fontSize: 10.5, color: "rgba(255,255,255,.55)" }}>
              Guruh qo&apos;ng&apos;irogi — har bir ishtirokchi bir-biri bilan to&apos;g&apos;ridan-to&apos;g&apos;ri P2P ulanadi
            </div>
          </div>
        ) : null}
      </div>

      {/* Masofaviy ovoz — video bo'lmasa ham ishlaydi */}
      <audio ref={peerAudioRef} autoPlay className="hidden" />

      <div className="sticky bottom-0 border-t border-white/10 px-4 py-3" style={{ background: "rgba(6,10,16,.85)", backdropFilter: "blur(16px)" }}>
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-2">
          <button type="button" className="icon-btn" onClick={toggleMic} aria-label="Mikrofon" style={{ background: micOn ? "rgba(255,255,255,.08)" : "rgba(220,38,38,.8)", color: "#fff", width: 46, height: 46, borderRadius: 15 }}>
            {micOn ? <Mic size={20} /> : <MicOff size={20} />}
          </button>
          {isVideo ? (
            <button type="button" className="icon-btn" onClick={toggleCamera} aria-label="Kamera" style={{ background: cameraOn ? "rgba(255,255,255,.08)" : "rgba(220,38,38,.8)", color: "#fff", width: 46, height: 46, borderRadius: 15 }}>
              {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
            </button>
          ) : null}
          <button type="button" className="icon-btn" onClick={() => void shareScreen()} aria-label="Ekran" style={{ background: sharing ? "rgba(59,155,255,.4)" : "rgba(255,255,255,.08)", color: "#fff", width: 46, height: 46, borderRadius: 15 }}>
            <MonitorUp size={20} />
          </button>
          <button type="button" className="icon-btn" onClick={() => {
            const next = !speakerOn;
            setSpeakerOn(next);
            if (peerAudioRef.current) peerAudioRef.current.muted = !next;
          }} aria-label="Dinamik" style={{ background: "rgba(255,255,255,.08)", color: "#fff", width: 46, height: 46, borderRadius: 15 }}>
            {speakerOn ? <Volume2 size={20} /> : <VolumeX size={20} />}
          </button>

          {isRinging && room.initiatorId !== me.id ? (
            <form action={qongiroqniQabulQilishAction}>
              <input type="hidden" name="callId" value={room.id} />
              <button type="submit" className="btn btn-primary" style={{ height: 46, padding: "0 20px", borderRadius: 15 }}>
                <Phone size={18} /> Qabul qilish
              </button>
            </form>
          ) : null}

          {!finished ? (
            <form action={qongiroqniTugatishAction}>
              <input type="hidden" name="callId" value={room.id} />
              <input type="hidden" name="seconds" value={shownSeconds} />
              <button type="submit" className="btn" style={{ height: 46, padding: "0 20px", borderRadius: 15, background: "linear-gradient(135deg, #ff5a66, #c81e34)", color: "#fff" }}>
                <PhoneOff size={19} /> Tugatish
              </button>
            </form>
          ) : (
            <Link href={`/suhbatlar/${room.chatId}`} className="btn btn-primary" style={{ height: 46, padding: "0 20px", borderRadius: 15 }}>
              <ArrowLeft size={18} /> Suhbatga qaytish
            </Link>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2" style={{ fontSize: 10, color: "rgba(255,255,255,.4)" }}>
          <span className="flex items-center gap-1"><Mic size={10} /> Mikrofon</span>
          <span>·</span>
          <span className="flex items-center gap-1"><Video size={10} /> Kamera</span>
          <span>·</span>
          <span className="flex items-center gap-1"><MonitorUp size={10} /> Ekran ulashish</span>
          <span>·</span>
          <span>{self ? (mediaConnected ? "Siz suhbatdasiz" : "Ulanish o'rnatilmoqda") : "Qo'shilish kutilmoqda"}</span>
        </div>
      </div>
    </div>
  );
}

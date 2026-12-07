"use client";

/* eslint-disable react-hooks/preserve-manual-memoization -- MediaGrid WebRTC dvigateli: ref-heavy uslub (pcRef/hangupRef render-assign), react-compiler qo'lda memoizatsiyani saqlolmaydi; komponent optimization'siz to'g'ri ishlaydi */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Avatar, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { ModuleBoundary } from "@/components/ModuleBoundary";
import { api } from "@/lib/client";

/* ================================================================== */
/*  MediaGrid 2.5 WebRTC dvigateli (mijoz qismi)                       */
/*  - perfect negotiation (glare yo'q)                                 */
/*  - ICE kandidat navbati (remote SDP'dan oldin kelganlar yo'qolmaydi)*/
/*  - 12s ulanmasa → relay-only fallback                               */
/*  - freeze/stall detektori (W3C getStats)                            */
/*  - server policy state-machine (L0..L4) + audio-first               */
/*  - uzilishda: yangi mandat + ICE restart + relay switch             */
/*  - sahifa yangilansa: qo'ng'iroqqa qayta ulanish (resync)           */
/* ================================================================== */

/**
 * WebAudio asosida qo'ng'iroq signali (fayl talab qilmaydi):
 *  - chiquvchi ("gudok"): UZ/RU uslubi — 425Hz, 0.8s ovoz / 3.2s jimlik;
 *  - kiruvchi ("zvonok"): klassik jiring — 425+450Hz qo'sh tovush, 0.5s × 2 / 2s jimlik.
 * Mobil brauzerlar AudioContext'ni suspend qilishi mumkin — har siklda resume qilamiz.
 */
class Ringer {
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private vib: ReturnType<typeof setInterval> | null = null;

  private ensure(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const C = AC.AudioContext ?? AC.webkitAudioContext;
      if (!C) return null;
      try {
        this.ctx = new C();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  /** Autoplay siyosati uchun: birinchi tegishda ochiladi. */
  unlock = () => {
    this.ensure();
  };

  private tone(freqs: number[], startOffset: number, dur: number, gain: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = f;
      const t0 = ctx.currentTime + startOffset;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + 0.03);
      g.gain.setValueAtTime(gain, t0 + Math.max(0.1, dur - 0.08));
      g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    }
  }

  start(mode: "incoming" | "outgoing") {
    this.stop();
    if (mode === "incoming") {
      // "zvonok" — ikki zarbali jiring (425+450Hz), har 3.5s'da takrorlanadi
      const ring = () => {
        const ctx = this.ensure();
        if (!ctx || ctx.state !== "running") return; // autoplay bloki — keyingi siklda yana urinamiz
        this.tone([425, 450], 0, 0.5, 0.28);
        this.tone([425, 450], 0.6, 0.5, 0.28);
      };
      ring();
      this.timer = setInterval(ring, 3500);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        const pat = [600, 200, 600, 1200];
        navigator.vibrate(pat);
        this.vib = setInterval(() => navigator.vibrate(pat), 3500);
      }
    } else {
      // "gudok" — 425Hz, 0.8s ovoz / 3.2s jimlik (real telefon liniyasi kabi)
      const gudok = () => {
        const ctx = this.ensure();
        if (!ctx || ctx.state !== "running") return;
        this.tone([425], 0, 0.8, 0.2);
      };
      gudok();
      this.timer = setInterval(gudok, 4000);
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.vib) clearInterval(this.vib);
    this.timer = null;
    this.vib = null;
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(0);
  }
}
const ringer = new Ringer();

export type Peer = { id: string; name: string; avatarUrl?: string | null; username?: string };
export type CallKind = "audio" | "video";
export type Phase = "idle" | "outgoing" | "incoming" | "connecting" | "live" | "ended";
export type PolicyLevel = "L0" | "L1" | "L2" | "L3" | "L4";

export type Advice = {
  level: PolicyLevel;
  maxVideoKbps: number;
  maxFramerate: number;
  scaleResolutionDownBy: number;
  degradationPreference: "maintain-framerate" | "maintain-resolution" | "balanced";
  audioPriority: boolean;
  audioOnly: boolean;
  iceRestart: boolean;
  relaySwitch: boolean;
  relayOnly: boolean;
  simulcastLayers: number;
  preferCodec: string;
  reason: string;
  severity: "ok" | "warn" | "critical";
  escalated: boolean;
  deescalated: boolean;
};

export type LiveStats = {
  rtt: number;
  loss: number;
  jitter: number;
  kbps: number;
  audioKbps: number;
  fps: number;
  freezes: number;
  freezeMs: number;
  dropped: number;
  pli: number;
  availableOut: number;
  quality: number;
  candidateType: string;
  iceState: string;
  connState: string;
  relay: string;
  stalled: number;
  trendLoss: number;
  trendRtt: number;
};

export type HealLog = { at: number; text: string; severity: Advice["severity"] };

type CallCtx = {
  phase: Phase;
  peer: Peer | null;
  kind: CallKind;
  callId: string | null;
  stats: LiveStats;
  advice: Advice | null;
  level: PolicyLevel;
  heals: HealLog[];
  spark: { rtt: number[]; loss: number[] };
  muted: boolean;
  camOff: boolean;
  sharing: boolean;
  audioOnlyMode: boolean;
  seconds: number;
  minimized: boolean;
  playBlocked: boolean;
  unlockMedia: () => void;
  resumable: { callId: string; kind: string; peer: Peer | null } | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  start: (peer: Peer, kind: CallKind) => Promise<void>;
  accept: () => Promise<void>;
  reject: () => Promise<void>;
  hangup: (reason?: string) => Promise<void>;
  resume: () => Promise<void>;
  toggleMute: () => void;
  toggleCam: () => void;
  shareScreen: () => Promise<void>;
  minimize: () => void;
};

const EMPTY: LiveStats = {
  rtt: 0, loss: 0, jitter: 0, kbps: 0, audioKbps: 0, fps: 0, freezes: 0, freezeMs: 0, dropped: 0, pli: 0,
  availableOut: 0, quality: 100, candidateType: "—", iceState: "new", connState: "new", relay: "MediaGrid",
  stalled: 0, trendLoss: 0, trendRtt: 0,
};

const Ctx = createContext<CallCtx | null>(null);

export function useCall() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCall must be used inside CallProvider");
  return v;
}

type Signal = { id: number; callId: string; from: string | null; kind: string; payload: Record<string, unknown>; at: string };

const RELAY_FALLBACK_MS = 5500; // P2P ulanmasa — TURN relay rejimi (kandidat qayta almashinuvi bilan)
const ICE_RESTART_MS = 11000;   // hali ulanmagan — ICE restart (heal)
const ICE_TIMEOUT_MS = 22000;   // restart ham yordam bermadi — qo'ng'iroqni yopish
const WS_MAX_RETRY = 6;         // shuncha urinishdan keyin HTTP polling zaxirasiga o'tamiz
const APPLY_MIN_GAP_MS = 1500;
const REPORT_EVERY = 2; // har 2 namuna (≈2s) serverga
const CALL_API_RETRIES = 4;     // CPU limit (Error 1102) burstlari — qo'ng'iroq muhim so'rovlarida ko'proq retry
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function CallProvider({ children }: { children: ReactNode }) {
  const { user, toast } = useApp();

  const [phase, setPhase] = useState<Phase>("idle");
  const [peer, setPeer] = useState<Peer | null>(null);
  const [kind, setKind] = useState<CallKind>("video");
  const [callId, setCallId] = useState<string | null>(null);
  const [stats, setStats] = useState<LiveStats>(EMPTY);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [heals, setHeals] = useState<HealLog[]>([]);
  const [spark, setSpark] = useState<{ rtt: number[]; loss: number[] }>({ rtt: [], loss: [] });
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [audioOnlyMode, setAudioOnlyMode] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [minimized, setMinimized] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [resumable, setResumable] = useState<CallCtx["resumable"]>(null);
  const [playBlocked, setPlayBlockedState] = useState(false);
  const setPlayBlocked = useCallback((v: boolean) => setPlayBlockedState(v), []);
  useEffect(() => {
    playBlockedSetter.fn = setPlayBlockedState;
    return () => {
      playBlockedSetter.fn = null;
    };
  }, []);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const cameraTrack = useRef<MediaStreamTrack | null>(null);
  const pendingCandidates = useRef<RTCIceCandidateInit[]>([]);
  // KRITIK: yuborilgan kandidatlar tarixi. Peer WS xonasiga FAQLAT keyin qo'shiladi
  // (accept bosilganda) — shu paytgacha xonaga broadcast qilingan kandidatlar
  // YO'QOLADI. Peer qo'shilganda / accept kelganda ularni QAYTA yuborish shart,
  // aks holda ikkinchi tomonda ICE juftliklari hosil bo'lmaydi → qo'ng'iroq ulanmaydi.
  const sentCandidates = useRef<RTCIceCandidateInit[]>([]);
  const pendingOffer = useRef<RTCSessionDescriptionInit | null>(null);
  const offerRetry = useRef(0);
  const remoteSet = useRef(false);
  const makingOffer = useRef(false);
  const polite = useRef(true);
  const cursor = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const wsRetry = useRef(0);
  const pendingSignals = useRef<string[]>([]);
  const ticketRef = useRef<string | null>(null);
  const [signalingMode, setSignalingMode] = useState<"ws" | "poll">("ws");
  const relayId = useRef<string | null>(null);
  const relayLabel = useRef("MediaGrid");
  const sampleCount = useRef(0);
  const lastApply = useRef(0);
  const lastAdviceKey = useRef("");
  const lastBytes = useRef({ sent: 0, recv: 0, frames: 0, at: Date.now() });
  const trendWin = useRef<{ rtt: number; loss: number; at: number }[]>([]);
  const stallCount = useRef(0);
  const healLock = useRef(false);
  const startedAt = useRef(0);
  const relayTried = useRef(false);
  const phaseRef = useRef<Phase>("idle");
  const sweepN = useRef(0);
  if (typeof window !== "undefined") (window as unknown as { __g50call?: string }).__g50call = "idle";
  const callIdRef = useRef<string | null>(null);
  const peerRef = useRef<Peer | null>(null);
  phaseRef.current = phase;
  if (typeof window !== "undefined") (window as unknown as { __g50call?: string }).__g50call = phase;
  callIdRef.current = callId;
  peerRef.current = peer;

  const log = useCallback((text: string, severity: Advice["severity"] = "ok") => {
    setHeals((h) => [{ at: Date.now(), text, severity }, ...h].slice(0, 14));
  }, []);

  /* ---------------- signal yuborish (WebSocket asosiy, HTTP zaxira) ---------------- */
  const send = useCallback((sigKind: string, payload: Record<string, unknown> = {}, to?: string | null) => {
    const frame = JSON.stringify({ kind: sigKind, payload, to: to ?? peerRef.current?.id ?? null });
    const sock = wsRef.current;
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(frame);
      return Promise.resolve();
    }
    if (sock && sock.readyState === WebSocket.CONNECTING) {
      pendingSignals.current.push(frame);
      return Promise.resolve();
    }
    const id = callIdRef.current;
    if (!id) return Promise.resolve();
    return api("/api/rtc/signal", { method: "POST", body: { callId: id, kind: sigKind, to: to ?? peerRef.current?.id ?? null, payload } }).catch(() => undefined);
  }, []);

  const cleanup = useCallback(() => {
    try {
      pcRef.current?.getSenders().forEach((s) => s.track?.stop());
      pcRef.current?.close();
    } catch { /* ignore */ }
    localRef.current?.getTracks().forEach((t) => t.stop());
    // Signallash socketini yopamiz (final teardown — track'lar bilan birga)
    try { wsRef.current?.close(); } catch { /* ignore */ }
    wsRef.current = null;
    pendingSignals.current = [];
    wsRetry.current = 0;
    ticketRef.current = null;
    cursor.current = 0;
    setSignalingMode("ws");
    pcRef.current = null;
    localRef.current = null;
    cameraTrack.current = null;
    pendingCandidates.current = [];
    remoteSet.current = false;
    makingOffer.current = false;
    cursor.current = 0;
    relayId.current = null;
    relayTried.current = false;
    stallCount.current = 0;
    healLock.current = false;
    sampleCount.current = 0;
    lastAdviceKey.current = "";
    trendWin.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setStats(EMPTY);
    setAdvice(null);
    setSpark({ rtt: [], loss: [] });
    setSeconds(0);
    setMuted(false);
    setCamOff(false);
    setSharing(false);
    setAudioOnlyMode(false);
    setMinimized(false);
  }, []);

  /* ---------------- lokal media (video ishlamasa — audio bilan davom) ---------------- */
  /**
   * Simulcast: audio ustuvor (48kbps, high priority) + 3 video qatlami (q/h/f).
   * Tarmoq yomonlashganda bitta qatlam o'rniga sifat pasayadi — kadr muzmaydi.
   * Safari ba'zi versiyalarda scaleResolutionDownBy qo'llamaydi — xato bo'lsa
   * bitta encoding'ga qaytamiz (iOS qo'ng'iroqni yo'qotmaydi).
   */
  const attachTracks = useCallback(async (pc: RTCPeerConnection, stream: MediaStream, wantVideo: boolean) => {
    const audioTrack = stream.getAudioTracks()[0];
    if (audioTrack) {
      const audioTx = pc.addTransceiver(audioTrack, { direction: "sendrecv", streams: [stream] });
      try {
        const p = audioTx.sender.getParameters();
        p.encodings = [{ maxBitrate: 48_000, priority: "high", networkPriority: "high" }];
        await audioTx.sender.setParameters(p);
      } catch { /* ba'zi brauzerlar rad etadi — standart ovoz sifati ishlaydi */ }
    }
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack && wantVideo) {
      // Eski Android WebView'lar (Chrome < 72) simulcast sendEncodings'ni qo'llamaydi va
      // addTransceiver xato beradi — try/catch bilan bitta qatlamga qaytamiz.
      let tx: RTCRtpTransceiver;
      try {
        tx = pc.addTransceiver(videoTrack, {
          direction: "sendrecv",
          streams: [stream],
          sendEncodings: [
            { rid: "q", maxBitrate: 180_000, scaleResolutionDownBy: 4, maxFramerate: 20 },
            { rid: "h", maxBitrate: 600_000, scaleResolutionDownBy: 2, maxFramerate: 30 },
            { rid: "f", maxBitrate: 1_800_000, scaleResolutionDownBy: 1, maxFramerate: 30 },
          ],
        });
      } catch {
        log("Simulcast qo'llanmadi — bitta video qatlam bilan davom", "warn");
        tx = pc.addTransceiver(videoTrack, { direction: "sendrecv", streams: [stream] });
      }
      try {
        const p = tx.sender.getParameters();
        if (p.encodings?.length) await tx.sender.setParameters(p);
      } catch {
        // Safari fallback: bitta qatlam — qo'ng'iroq davom etadi
        try {
          const p = tx.sender.getParameters();
          p.encodings = [{}];
          await tx.sender.setParameters(p);
        } catch { /* ignore */ }
      }
    }
  }, []);

  const attachLocal = useCallback(
    async (pc: RTCPeerConnection, wantVideo: boolean) => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: wantVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } : false,
        });
      } catch {
        if (!wantVideo) throw new Error("Mikrofonga ruxsat berilmadi");
        // Video qurilmasi band/ruxsatsiz → OVOZ bilan davom etamiz (aloqa uzilmaydi)
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        setAudioOnlyMode(true);
        log("Kamera ochilmadi — qo'ng'iroq ovoz rejimida davom etadi", "warn");
        toast("Kamera mavjud emas, ovozli rejimda davom etamiz", "err");
      }
      localRef.current?.getTracks().forEach((t) => t.stop());
      localRef.current = stream;
      cameraTrack.current = stream.getVideoTracks()[0] ?? null;
      await attachTracks(pc, stream, wantVideo);
      setLocalStream(stream);
      return stream;
    },
    [attachTracks, log, toast],
  );

  /* ---------------- perfect negotiation ---------------- */
  const negotiate = useCallback(async (iceRestart = false) => {
    const pc = pcRef.current;
    if (!pc) return;
    try {
      makingOffer.current = true;
      const offer = await pc.createOffer({ iceRestart, offerToReceiveAudio: true, offerToReceiveVideo: kind === "video" });
      if (pc.signalingState !== "stable") return;
      await pc.setLocalDescription(offer);
      await send("offer", { sdp: pc.localDescription?.toJSON() });
    } catch (e) {
      log(`Muzokara xatosi: ${e instanceof Error ? e.message : "noma'lum"}`, "critical");
    } finally {
      makingOffer.current = false;
    }
  }, [kind, log, send]);

  const flushCandidates = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !remoteSet.current) return;
    const queued = pendingCandidates.current;
    pendingCandidates.current = [];
    for (const c of queued) {
      try {
        await pc.addIceCandidate(c);
      } catch { /* nomuvofiq kandidat */ }
    }
  }, []);

  /** O'z yig'ilgan kandidatlarimni qayta yuborish: peer WS xonasiga kech qo'shilgan
   *  bo'lsa yoki biz PC qayta qurgan bo'lsak — birinchi marta yuborilganlar yo'qalgan. */
  const resendCandidates = useCallback(() => {
    for (const c of sentCandidates.current) void send("ice", { candidate: c });
  }, [send]);

  /** Peer'dan kandidatlarini qayta yuborishni so'rash (biz PC qayta qurganimizdan keyin). */
  const requestPeerCandidates = useCallback(() => {
    void send("resend-ice", {});
  }, [send]);

  const makePc = useCallback(
    (iceServers: RTCIceServer[], relayOnly: boolean, label?: string) => {
      try {
        pcRef.current?.close();
      } catch { /* ignore */ }
      const pc = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 6,
        iceTransportPolicy: relayOnly ? "relay" : "all",
        bundlePolicy: "max-bundle",
        rtcpMuxPolicy: "require",
      });
      pcRef.current = pc;
      remoteSet.current = false;
      pendingCandidates.current = [];
      sentCandidates.current = []; // yangi PC — yangi kandidatlar tarixi
      if (label) {
        relayLabel.current = label;
        setStats((s) => ({ ...s, relay: label }));
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          const c = e.candidate.toJSON();
          sentCandidates.current.push(c); // peer keyin qo'shilsa — qayta yuborish uchun saqlanadi
          void send("ice", { candidate: c });
        }
      };
      pc.ontrack = (e) => {
        // Audio va video track alohida kelishi mumkin — bitta stream'ga yig'amiz
        let ms = remoteStreamRef.current;
        if (!ms || ms.getTracks().every((t) => t.readyState === "ended")) {
          ms = new MediaStream();
          remoteStreamRef.current = ms;
        }
        if (!ms.getTracks().some((t) => t.id === e.track.id)) ms.addTrack(e.track);
        e.track.enabled = true;
        if (e.track.kind === "audio") {
          // ovoz kanali har doim ochiq
          e.track.addEventListener("unmute", () => setRemoteStream(new MediaStream(ms!.getTracks())), { once: true });
        }
        setRemoteStream(new MediaStream(ms.getTracks()));
        setPlayBlocked(false);
      };
      pc.onnegotiationneeded = () => {
        if (phaseRef.current === "live" || phaseRef.current === "connecting") void negotiate();
      };
      pc.onconnectionstatechange = () => {
        setStats((s) => ({ ...s, connState: pc.connectionState }));
        if (pc.connectionState === "connected") {
          setPhase("live");
          startedAt.current = Date.now();
          log("Ulanish o'rnatildi · MediaGrid muhofazasi faol", "ok");
        }
        if (pc.connectionState === "failed") void heal("Ulanish holati: failed");
      };
      pc.oniceconnectionstatechange = () => {
        setStats((s) => ({ ...s, iceState: pc.iceConnectionState }));
        if (pc.iceConnectionState === "disconnected") {
          log("ICE 'disconnected' — 3.5s kutilib, tiklash boshlanadi", "warn");
          setTimeout(() => {
            if (pcRef.current?.iceConnectionState === "disconnected") void heal("ICE disconnected davom etmoqda");
          }, 3500);
        }
        if (pc.iceConnectionState === "failed") void heal("ICE 'failed'");
      };
      return pc;
    },
    [log, negotiate, send],
  );

  /* ---------------- self-healing ---------------- */
  const heal = useCallback(
    async (why: string) => {
      const pc = pcRef.current;
      if (!pc || healLock.current || phaseRef.current === "idle") return;
      healLock.current = true;
      log(`${why} → yangi mandat + ICE restart (ovoz saqlanadi)`, "critical");
      try {
        const fresh = await api<{ iceServers: RTCIceServer[]; relay: { id: string; name: string } | null }>(
          `/api/rtc/credentials?exclude=${relayId.current ?? ""}&callId=${callIdRef.current ?? ""}&relayOnly=${relayTried.current ? "1" : "0"}`,
        );
        if (fresh.relay) relayId.current = fresh.relay.id;
        relayLabel.current = fresh.relay?.name ?? relayLabel.current;
        pc.setConfiguration({ iceServers: fresh.iceServers });
        setStats((s) => ({ ...s, relay: relayLabel.current }));
        if (pc.connectionState !== "closed") pc.restartIce();
        await api("/api/rtc/stats", {
          method: "POST",
          body: { callId: callIdRef.current, restarted: true, healed: true, metrics: { iceState: pc.iceConnectionState, connState: pc.connectionState } },
        }).catch(() => undefined);
        await negotiate(true);
        log("Audio-first: ovoz kanali ustuvor, video tiklanguncha pasaytirildi", "warn");
      } catch {
        log("Tiklash muvaffaqiyatsiz — zaxira relay kutilmoqda", "critical");
      } finally {
        setTimeout(() => (healLock.current = false), 2200);
      }
    },
    [log, negotiate],
  );

  /* ---------------- policy qo'llash (rate-limited) ---------------- */
  const applyAdvice = useCallback(
    async (a: Advice) => {
      const pc = pcRef.current;
      if (!pc) return;
      const key = `${a.level}:${a.maxVideoKbps}:${a.maxFramerate}:${a.scaleResolutionDownBy}:${a.audioOnly}`;
      const now = Date.now();
      if (key === lastAdviceKey.current || now - lastApply.current < APPLY_MIN_GAP_MS) return;
      lastAdviceKey.current = key;
      lastApply.current = now;

      for (const sender of pc.getSenders()) {
        if (!sender.track) continue;
        const isVideo = sender.track.kind === "video";
        try {
          const params = sender.getParameters();
          if (isVideo) {
            // L4: video o'chadi (40kbps placeholder), lekin audio hech qachon tegilmaydi
            const base = a.audioOnly ? 40_000 : a.maxVideoKbps * 1000;
            const fps = a.audioOnly ? 5 : a.maxFramerate;
            const layers = params.encodings?.length ?? 0;
            if (a.audioOnly || layers <= 1) {
              const enc = (params.encodings && params.encodings[0]) || ({} as RTCRtpEncodingParameters);
              params.encodings = [
                {
                  ...enc,
                  maxBitrate: base,
                  maxFramerate: fps,
                  scaleResolutionDownBy: a.scaleResolutionDownBy,
                  degradationPreference: a.degradationPreference,
                } as RTCRtpEncodingParameters,
              ];
            } else {
              // Simulcast: har qatlam proporsional pasayadi (muzlash o'rniga sifat tushadi)
              const ratio = layers >= 3 ? [0.13, 0.43, 1] : [0.33, 1];
              params.encodings = params.encodings.map((e, i) => ({
                ...e,
                maxBitrate: Math.round(base * (ratio[i] ?? 1)),
                maxFramerate: fps,
                degradationPreference: a.degradationPreference,
              } as RTCRtpEncodingParameters));
            }
            await sender.setParameters(params);
            if (cameraTrack.current) cameraTrack.current.enabled = !a.audioOnly && !camOff;
          } else {
            const enc = (params.encodings && params.encodings[0]) || ({} as RTCRtpEncodingParameters);
            params.encodings = [{ ...enc, maxBitrate: a.level === "L3" || a.level === "L4" ? 32_000 : 48_000, dtx: true } as RTCRtpEncodingParameters];
            await sender.setParameters(params);
            sender.track.enabled = !muted; // audio doim yuboriladi (mute — foydalanuvchi ixtiyorida)
          }
        } catch {
          // Safari/brauzer rad etdi (masalan scaleResolutionDownBy) — bitta qatlamga qaytib ko'ramiz
          try {
            const params = sender.getParameters();
            if (isVideo) params.encodings = [{} as RTCRtpEncodingParameters];
            await sender.setParameters(params);
          } catch { /* keyingi namunada urinamiz */ }
        }
      }
      setAudioOnlyMode(a.audioOnly);
    },
    [camOff, muted],
  );

  /* ---------------- stats watchdog ---------------- */
  const collect = useCallback(async () => {
    const pc = pcRef.current;
    const id = callIdRef.current;
    if (!pc || !id) return;

    let rtt = 0, lostP = 0, recvP = 0, jitter = 0, fps = 0, frames = 0, freezes = 0, freezeMs = 0;
    let dropped = 0, pli = 0, bytesSent = 0, bytesRecv = 0, availableOut = 0, candidateType = stats.candidateType;
    let audioRecv = 0;
    const candidates = new Map<string, string>();

    try {
      const report = await pc.getStats();
      report.forEach((raw) => {
        const r = raw as unknown as Record<string, number | string | boolean | undefined>;
        const t = String(r.type);
        if (t === "local-candidate" || t === "remote-candidate") {
          candidates.set(String(r.id), String(r.candidateType ?? "host"));
        } else if (t === "candidate-pair" && (r.nominated || r.selected || r.state === "succeeded")) {
          const crt = r.currentRoundTripTime;
          if (typeof crt === "number" && crt > 0) rtt = Math.max(rtt, Math.round(crt * 1000));
          if (typeof r.availableOutgoingBitrate === "number") availableOut = Math.round(r.availableOutgoingBitrate / 1000);
          const lc = candidates.get(String(r.localCandidateId));
          if (lc) candidateType = lc;
        } else if (t === "inbound-rtp") {
          recvP += Number(r.packetsReceived ?? 0);
          lostP += Math.max(0, Number(r.packetsLost ?? 0));
          bytesRecv += Number(r.bytesReceived ?? 0);
          if (String(r.kind) === "video") {
            fps = Number(r.framesPerSecond ?? 0);
            frames = Number(r.framesDecoded ?? 0);
            freezes = Number(r.freezeCount ?? 0);
            freezeMs = Math.round(Number(r.totalFreezesDuration ?? 0) * 1000);
            dropped = Number(r.framesDropped ?? 0);
            pli = Number(r.pliCount ?? 0);
          } else {
            jitter = Math.max(jitter, Number(r.jitter ?? 0) * 1000);
            audioRecv += Number(r.packetsReceived ?? 0);
          }
        } else if (t === "outbound-rtp") {
          bytesSent += Number(r.bytesSent ?? 0);
          if (String(r.kind) === "video" && typeof r.targetBitrate === "number") availableOut = Math.max(availableOut, Math.round(Number(r.targetBitrate) / 1000));
        }
      });
    } catch {
      return;
    }

    const now = Date.now();
    const dt = Math.max(0.4, (now - lastBytes.current.at) / 1000);
    const kbps = Math.max(0, Math.round(((bytesSent - lastBytes.current.sent) * 8) / 1000 / dt));
    const audioKbps = Math.max(0, Math.round(((bytesRecv - lastBytes.current.recv) * 8) / 1000 / dt));
    const stalled = frames === lastBytes.current.frames && fps < 3 && phaseRef.current === "live" ? stallCount.current + 1 : 0;
    stallCount.current = stalled;
    lastBytes.current = { sent: bytesSent, recv: bytesRecv, frames, at: now };

    const loss = recvP + lostP > 0 ? Math.round((lostP / (recvP + lostP)) * 1000) / 10 : 0;

    // trend (oxirgi 12 namuna qiyasi)
    trendWin.current = [...trendWin.current, { rtt, loss, at: now }].slice(-30);
    const win = trendWin.current.slice(-12);
    const trendLoss = win.length > 3 ? Math.round((win[win.length - 1]!.loss - win[0]!.loss) * 10) / 10 : 0;
    const trendRtt = win.length > 3 ? Math.round(win[win.length - 1]!.rtt - win[0]!.rtt) : 0;

    const quality = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          (100 - rtt / 5) * 0.24 +
            Math.max(0, 100 - loss * 11) * 0.28 +
            Math.max(0, 100 - jitter * 1.1) * 0.16 +
            Math.min(100, (fps / 30) * 100) * 0.2 +
            Math.max(0, 100 - freezes * 12) * 0.12,
        ),
      ),
    );

    const next: LiveStats = {
      rtt, loss, jitter: Math.round(jitter), kbps, audioKbps, fps: Math.round(fps * 10) / 10,
      freezes, freezeMs, dropped, pli, availableOut, quality, candidateType,
      iceState: pc.iceConnectionState, connState: pc.connectionState, relay: relayLabel.current, stalled, trendLoss, trendRtt,
    };
    setStats(next);
    setSpark((s) => ({ rtt: [...s.rtt, rtt].slice(-30), loss: [...s.loss, loss].slice(-30) }));

    sampleCount.current += 1;
    if (sampleCount.current % REPORT_EVERY !== 0) return;

    const res = await api<{ advice: Advice; quality: number; level: PolicyLevel; relaySwitch?: { relay: { id: string; name: string } | null; iceServers: RTCIceServer[] } | null }>(
      "/api/rtc/stats",
      {
        method: "POST",
        body: {
          callId: id,
          healed: stalled >= 4,
          bytesSent: bytesSent - (lastBytes.current.sent - kbps * 1000 * dt) / 8,
          metrics: {
            rttMs: rtt, lossPct: loss, jitterMs: jitter, kbps, fps, audioKbps, candidateType,
            iceState: pc.iceConnectionState, connState: pc.connectionState,
            stalledFrames: stalled, freezes, freezeDurationMs: freezeMs, framesDropped: dropped, pliCount: pli,
            availableOutKbps: availableOut, trendLoss, trendRtt,
          },
        },
      },
    ).catch(() => null);

    if (!res) return;
    setAdvice(res.advice);
    if (res.relaySwitch?.iceServers && pcRef.current) {
      const pc2 = pcRef.current;
      relayId.current = res.relaySwitch.relay?.id ?? relayId.current;
      relayLabel.current = res.relaySwitch.relay?.name ?? relayLabel.current;
      try {
        pc2.setConfiguration({ iceServers: res.relaySwitch.iceServers });
        pc2.restartIce();
        log(`Server relayni almashtirdi → ${relayLabel.current}`, "warn");
      } catch { /* keyingi namuna */ }
    }
    if (res.advice.severity !== "ok" || res.advice.escalated || res.advice.deescalated) await applyAdvice(res.advice);

    // relay telemetriyasi (EWMA) — har 5 namunada
    if (sampleCount.current % 5 === 0 && relayId.current) {
      void api("/api/rtc/telemetry", { method: "POST", body: { relayId: relayId.current, rttMs: rtt, lossPct: loss, failed: pc.iceConnectionState === "failed" } }).catch(() => undefined);
    }
  }, [applyAdvice, log, stats.candidateType]);

  /* ---------------- offer retry: answer kelmasa qayta yuborish ---------------- */
  useEffect(() => {
    if (phase !== "outgoing" && phase !== "connecting") return;
    offerRetry.current = 0;
    const t = setInterval(() => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState === "connected") return;
      if (pc.signalingState === "have-local-offer" && offerRetry.current < 3) {
        offerRetry.current += 1;
        log(`Javob kutilmoqda… offer qayta yuborildi (${offerRetry.current}/3)`, "warn");
        void send("offer", { sdp: pc.localDescription?.toJSON() });
      }
    }, 6000);
    return () => clearInterval(t);
  }, [phase, log, send]);

  /* ---------------- ulanish taymerlari ---------------- */
  useEffect(() => {
    if (phase !== "connecting" && phase !== "outgoing") return;
    const relayTimer = setTimeout(async () => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState === "connected" || relayTried.current) return;
      relayTried.current = true;
      log("P2P ulanmadi → majburiy TURN relay rejimi", "warn");
      try {
        const fresh = await api<{ iceServers: RTCIceServer[]; relay: { id: string; name: string } | null; hasTurn?: boolean }>(
          `/api/rtc/credentials?callId=${callIdRef.current ?? ""}&relayOnly=1`,
        );
        relayId.current = fresh.relay?.id ?? relayId.current;
        // TURN mavjud bo'lmasa relay-only rejim foydasiz — ICE restart bilan qayta urinamiz
        const useRelayOnly = Boolean(fresh.hasTurn);
        const local = localRef.current;
        const newPc = makePc(fresh.iceServers, useRelayOnly, fresh.relay?.name ?? relayLabel.current);
        if (local) await attachTracks(newPc, local, kind === "video");
        // KRITIK: yangi PC — peer'ning eski kandidatlari yangi agent uchun yo'q.
        // Peer'dan qayta yuborishni so'raymiz va o'z yangi kandidatlarimizni trickle qilamiz.
        await negotiate(true);
        requestPeerCandidates();
        log("Relay rejimi: kandidatlar qayta almashmoqda", "warn");
      } catch {
        log("Relay rejimiga o'tish muvaffaqiyatsiz", "critical");
      }
    }, RELAY_FALLBACK_MS);

    const restartTimer = setTimeout(() => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState === "connected") return;
      void heal("Ulanish sekin — ICE restart qilinmoqda");
    }, ICE_RESTART_MS);

    const iceTimer = setTimeout(() => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState === "connected") return;
      log(`ICE timeout (${ICE_TIMEOUT_MS / 1000}s) — qo'ng'iroq tugatildi`, "critical");
      toast("Ulanish o'rnatilmadi. Tarmoqni tekshirib qayta urinib ko'ring.", "err");
      void hangupRef.current?.("ice-timeout");
    }, ICE_TIMEOUT_MS);

    return () => {
      clearTimeout(relayTimer);
      clearTimeout(restartTimer);
      clearTimeout(iceTimer);
    };
  }, [phase]);

  const hangupRef = useRef<((reason?: string) => Promise<void>) | null>(null);
  const acceptRef = useRef<(() => Promise<void>) | null>(null);

  /* ---------------- signal qayta ishlash (WS va polling uchun umumiy) ---------------- */
  const handleSignal = useCallback(
    async (msg: { kind?: string; payload?: Record<string, unknown> | null; from?: string | null }) => {
      if (!msg.kind) return;
      if (msg.from && user?.id && msg.from === user.id) return;
      const pc = pcRef.current;

      if (msg.kind === "offer") {
        const desc = msg.payload?.sdp as RTCSessionDescriptionInit | undefined;
        if (!desc) return;
        if (!pc) {
          // PC accept'dan keyin yaratiladi — offer'ni saqlab turamiz, yo'qotmaymiz!
          pendingOffer.current = desc;
          return;
        }
        pendingOffer.current = desc;
        const collision = desc.type === "offer" && (makingOffer.current || pc.signalingState !== "stable");
        if (collision && !polite.current) return; // impolite: o'z offerimiz ustun
        try {
          if (collision) await pc.setLocalDescription({ type: "rollback" } as unknown as RTCSessionDescription);
          await pc.setRemoteDescription(new RTCSessionDescription(desc));
          remoteSet.current = true;
          await flushCandidates();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await send("answer", { sdp: pc.localDescription?.toJSON() }, msg.from);
          // Peer PC qayta qurgan bo'lishi mumkin (relay fallback) — uning yangi agentiga
          // o'z kandidatlarimizni qayta yuboramiz (dublikatlar addIceCandidate'da yutib ketadi).
          resendCandidates();
          setPhase("connecting");
        } catch { /* SDP nomuvofiq */ }
      } else if (msg.kind === "answer" && pc) {
        try {
          if (pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.payload?.sdp as RTCSessionDescriptionInit));
            remoteSet.current = true;
            await flushCandidates();
            setPhase("connecting");
            log("Javob qabul qilindi · media oqimi boshlandi", "ok");
          }
        } catch (e) {
          log(`Answer qo'llanmadi: ${e instanceof Error ? e.message : "xato"}`, "critical");
        }
      } else if (msg.kind === "ice" && pc) {
        const cand = msg.payload?.candidate as RTCIceCandidateInit | undefined;
        if (!cand) return;
        if (remoteSet.current) {
          try {
            await pc.addIceCandidate(cand);
          } catch { /* ignore — dublikat/eski avlod kandidati */ }
        } else {
          pendingCandidates.current.push(cand); // navbatda saqlanadi
        }
      } else if (msg.kind === "accept") {
        setPhase("connecting");
        log("Qabul qilindi — media muzokarasi boshlandi", "ok");
        // TUZATISH: qabul qiluvchi endi signallash xonasida — offer SHU paytda
        // yuboriladi. Ilgari offer start'da yuborilardi, lekin qabul qiluvchi
        // xonaga accept'da qo'shiladi va offer bekor ketardi → javob hech qachon
        // kelmasdi, qo'ng'iroq bir tomonlama "ulanmoqda..." da qotib qolardi.
        // PC start'da offer yubormaydi → signalingState "stable" — muzokara toza.
        void negotiate();
        // KRITIK TUZATISH: qo'ng'iroqchi ring paytida (xona bo'sh bo'lganda) yuborgan
        // ICE kandidatlari YO'QOLGAN edi. Qabul qiluvchi ularsiz ICE juftliklari
        // hosil qila olmaydi → ulanish abadiy "ulanmoqda..." da qotardi. Endi
        // barcha yig'ilgan kandidatlarni qayta yuboramiz.
        resendCandidates();
      } else if (msg.kind === "resend-ice") {
        // Peer PC qayta qurgan — unga o'z kandidatlarimni qayta yuboraman
        resendCandidates();
      } else if (msg.kind === "reject") {
        if (phaseRef.current === "idle" || phaseRef.current === "ended") return; // dublikat kanal
        const reason = String(msg.payload?.reason ?? "");
        if (reason) {
          const denied = /Permission|ruxsat|NotFound|NotAllowed/i.test(reason);
          toast(denied ? "Suhbatdosh kamera/mikrofon ruxsatini bermadi" : `Suhbatdosh javob bera olmadi: ${reason.slice(0, 50)}`, "err");
        } else {
          toast("Qo'ng'iroq rad etildi", "err");
        }
        cleanup();
        setCallId(null);
        setPhase("idle");
      } else if (msg.kind === "hangup") {
        cleanup();
        setCallId(null);
        setPhase("idle");
        toast("Qo'ng'iroq tugadi", "info");
      } else if (msg.kind === "restart") {
        log("Ikkinchi tomon qayta ulanmoqda — ICE restart", "warn");
        // Peer qayta yig'iladi — o'zlarimizniki qayta yuboramiz, unikisini so'raymiz
        resendCandidates();
        requestPeerCandidates();
      } else if (msg.kind === "room-state") {
        const peers = (msg.payload as unknown as { peers?: string[] })?.peers ?? [];
        if (peers.length) {
          log(`Xonada ${peers.length} qatnashchi mavjud`, "ok");
          // WS qayta ulanganda: xona allaqachon to'la — peer bizning kandidatlarni
          // ko'rmasligi mumkin. Qayta yuboramiz.
          resendCandidates();
        }
      } else if (msg.kind === "peer-joined") {
        log("Suhbatdosh signallash kanaliga ulandi", "ok");
        // KRITIK TUZATISH: peer xonaga endi qo'shildi — shu paytgacha broadcast
        // qilingan o'z ICE kandidatlarimiz unga YETIB BORMAGAN edi (xona bo'sh
        // bo'lgan). Endi ularni qayta yuboramiz — aks holda peer hech qachon
        // ulanolmaydi.
        resendCandidates();
      } else if (msg.kind === "peer-left") {
        log("Suhbatdosh signallash kanalidan chiqdi (qayta ulanish kutilmoqda)", "warn");
      } else if (msg.kind === "state") {
        const st = (msg.payload ?? {}) as { muted?: boolean; cameraOff?: boolean };
        if (st.muted != null) log(st.muted ? "Suhbatdosh mikrofonni o'chirdi" : "Suhbatdosh mikrofonni yoqdi", "ok");
        if (st.cameraOff != null) log(st.cameraOff ? "Suhbatdosh kamerani o'chirdi" : "Suhbatdosh kamerani yoqdi", "ok");
      }
    },
    [user, cleanup, flushCandidates, log, negotiate, requestPeerCandidates, resendCandidates, send, toast],
  );

  /* ---------------- WebSocket signallash (asosiy yo'l, ~30ms) ---------------- */
  const connectSignaling = useCallback(
    (callIdStr: string, ticket: string) => {
      if (typeof window === "undefined") return;
      ticketRef.current = ticket;
      try { wsRef.current?.close(); } catch { /* ignore */ }
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const url = `${proto}://${location.host}/api/rtc/ws?callId=${encodeURIComponent(callIdStr)}&u=${encodeURIComponent(user?.id ?? "")}&t=${encodeURIComponent(ticket)}`;
      const sock = new WebSocket(url);

      sock.onopen = () => {
        wsRetry.current = 0;
        setSignalingMode("ws");
        // socket uzilgan paytdagi navbatni yuborib yuboramiz
        pendingSignals.current.splice(0).forEach((m) => sock.send(m));
      };
      sock.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { kind?: string; payload?: Record<string, unknown> | null; from?: string | null };
          if (msg.kind === "pong") return;
          void handleSignal(msg);
        } catch { /* noto'g'ri frame */ }
      };
      sock.onclose = () => {
        if (wsRef.current !== sock) return; // teardown yoki almashtirilgan socket
        wsRef.current = null;
        if (phaseRef.current === "idle" || phaseRef.current === "ended") return;
        const attempt = wsRetry.current++;
        if (attempt >= WS_MAX_RETRY) {
          // WS bo'lmaydi → HTTP polling zaxira rejimi (endpoint saqlangan)
          const queued = pendingSignals.current.splice(0);
          for (const f of queued) {
            try {
              const o = JSON.parse(f) as { kind: string; payload?: Record<string, unknown>; to?: string | null };
              void send(o.kind, o.payload ?? {}, o.to);
            } catch { /* ignore */ }
          }
          setSignalingMode("poll");
          return;
        }
        const delay = Math.min(8000, 500 * 2 ** attempt);
        setTimeout(() => {
          if (phaseRef.current === "idle" || phaseRef.current === "ended" || !callIdRef.current) return;
          const refresh = attempt >= 2; // chipta eskirgan bo'lishi mumkin
          const retryWith = (t: string) => connectSignaling(callIdRef.current!, t);
          if (refresh) {
            void api<{ ticket: string }>("/api/rtc/ticket", { method: "POST", body: { callId: callIdRef.current } })
              .then((r) => retryWith(r.ticket))
              .catch(() => retryWith(ticketRef.current ?? ticket));
          } else {
            retryWith(ticketRef.current ?? ticket);
          }
        }, delay);
      };
      sock.onerror = () => {
        try { sock.close(); } catch { /* ignore */ }
      };

      wsRef.current = sock;
    },
    [handleSignal, send, user],
  );

  /* ---------------- ikki kanalli signallash: WS realtime + HTTP polling zaxira ----------------
   * WS xabarlari bazaga yozilmaydi, HTTP signal esa WS'ga tushmaydi — ikkisi alohida
   * oqim. Qo'ng'iroq davomida IKKALA qabulchi ham ishlaydi: WS ~30ms kechikishda,
   * polling WS uzilgan taqdirdda zaxira yo'lni ta'minlaydi (dublikat bo'lmaydi —
   * bir xabar faqat bitta oqimda bo'ladi). */
  useEffect(() => {
    if (!callId || phase === "idle" || phase === "ended" || phase === "incoming") return;
    let alive = true;
    const tick = async () => {
      try {
        const res = await api<{ signals: Signal[] }>(`/api/rtc/signal?callId=${callId}&since=${cursor.current}`);
        for (const s of res.signals) {
          if (!alive) return;
          cursor.current = Math.max(cursor.current, s.id);
          if (s.from === user?.id) continue;
          await handleSignal({ kind: s.kind, payload: s.payload, from: s.from });
        }
      } catch { /* keyingi urinish */ }
    };
    tick();
    // Moslashuvchan interval: fonda kamroq so'rov (batareya + server yukini tejaymiz)
    let poll: ReturnType<typeof setInterval> | null = null;
    const startPolling = () => {
      if (poll) clearInterval(poll);
      poll = setInterval(tick, document.visibilityState === "visible" ? 2200 : 6000);
    };
    startPolling();
    const onVis = () => {
      if (document.visibilityState === "visible") void tick();
      startPolling();
    };
    document.addEventListener("visibilitychange", onVis);
    // poll rejimida har 30s'da WS'ni qayta sinab ko'ramiz — tiklansa polling'dan foydamiz qoladi
    const wsProbe = setInterval(() => {
      if (signalingMode === "poll" && callIdRef.current && ticketRef.current) connectSignaling(callIdRef.current, ticketRef.current);
    }, 30000);
    return () => {
      alive = false;
      if (poll) clearInterval(poll);
      clearInterval(wsProbe);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [signalingMode, callId, phase, user, handleSignal, connectSignaling]);

  // 20 soniyalik heartbeat — oraliq proksilar bo'sh socketni yopib qo'ymasin
  useEffect(() => {
    const t = setInterval(() => {
      const s = wsRef.current;
      if (s && s.readyState === WebSocket.OPEN) s.send(JSON.stringify({ kind: "ping" }));
    }, 20000);
    return () => clearInterval(t);
  }, []);

  /* Zvonok/gudok uchun AudioContext autoplay qulfi: mobil brauzerlarda birinchi
   * tegish talab qilinadi. Sahifada birinchi nuqtani bosganda ochiladi —
   * aks holda kiruvchi qo'ng'iroqda zvonok ovozi chiqmasligi mumkin. */
  useEffect(() => {
    const opts = { once: false, passive: true };
    const onGesture = () => {
      ringer.unlock();
    };
    document.addEventListener("pointerdown", onGesture, opts);
    document.addEventListener("touchstart", onGesture, opts);
    document.addEventListener("keydown", onGesture, opts);
    return () => {
      document.removeEventListener("pointerdown", onGesture);
      document.removeEventListener("touchstart", onGesture);
      document.removeEventListener("keydown", onGesture);
    };
  }, []);

  /* ---------------- incoming + resumable polling ---------------- */
  useEffect(() => {
    if (!user) return;
    let alive = true;
    const tick = async () => {
      try {
        /* CPU diet: javobsiz qo'ng'iroqlarni "missed" qilish UPDATE'i har ~6-pollda
           bir marta (sweep) — har 2s'lik polling'da yozish limitni yeydi. */
        sweepN.current += 1;
        const sweep = sweepN.current % 6 === 0 ? "?sweep=1" : "";
        const res = await api<{
          incoming: { callId: string; kind: CallKind; caller: Peer }[];
          resumable: { callId: string; kind: string; peer: Peer | null }[];
        }>(`/api/rtc/incoming${sweep}`, {}, 1);
        if (!alive) return;
        const first = res.incoming[0];
        // TUZATISH: ekranda jiringlab turgan qo'ng'iroq serverda endi "ringing"
        // bo'lmasa (qo'ng'iroqchi bekor qildi / rad etildi / 60s javobsiz qoldi) —
        // jiringni to'xtatamiz va UI'ni tozalaymiz.
        if (phaseRef.current === "incoming") {
          const shown = callIdRef.current;
          if (!shown || !res.incoming.some((c) => c.callId === shown)) {
            cleanup();
            setCallId(null);
            setPhase("idle");
            toast("Qo'ng'iroq bekor qilindi", "info");
          } else {
            // SW push'dan kelgan qo'ng'iroqda peer ma'lumoti bo'sh bo'lishi mumkin —
            // polling bilan boyitamiz (avatar/username to'liq bo'ladi).
            const cur = res.incoming.find((c) => c.callId === shown);
            if (cur && !peerRef.current?.id && cur.caller.id) {
              peerRef.current = cur.caller;
              setPeer(cur.caller);
            }
          }
          return;
        }
        if (first && phaseRef.current === "idle") {
          setCallId(first.callId);
          setKind(first.kind);
          setPeer(first.caller);
          peerRef.current = first.caller;
          // MUHIM: muzokara roli — qabul qiluvchi har doim "polite" (offer to'qnashuvida
          // rollback qiladi). Ilgari ID solishtirilgani uchun ikkala tomon bir vaqtda
          // impolite bo'lib qolib, glare deadlock'ga uchragan edi.
          polite.current = true;
          setPhase("incoming");
          // Fonda turganda — tizim bildirishnomasi (SW orqali), ovoz bilan.
          if (document.visibilityState === "hidden" && "serviceWorker" in navigator && "Notification" in window && Notification.permission === "granted") {
            void navigator.serviceWorker.ready.then((reg) =>
              reg.showNotification(`${first.kind === "video" ? "Video" : "Ovozli"} qo'ng'iroq · ${first.caller.name}`, {
                body: "Javob berish uchun bosing",
                tag: `call-${first.callId}`,
                renotify: true,
                requireInteraction: true,
                icon: "/icon-192.png",
                badge: "/icon-192.png",
                vibrate: [400, 150, 400, 150, 400, 800],
                data: { url: `/app/chats?call=${encodeURIComponent(first.callId)}`, callId: first.callId },
                actions: [
                  { action: "accept", title: "Javob berish" },
                  { action: "decline", title: "Rad etish" },
                ],
              } as NotificationOptions & { renotify?: boolean }),
            );
          }
          // Push bildirishnomasidagi "Javob berish" bosilgan bo'lsa — darhol qabul.
          const sp = new URLSearchParams(window.location.search);
          if (sp.get("call") === first.callId && sp.get("act") === "accept") {
            setTimeout(() => void acceptRef.current?.(), 200);
          }
          return;
        }
        setResumable(
          phaseRef.current === "idle" && res.resumable[0]
            ? { callId: res.resumable[0].callId, kind: res.resumable[0].kind, peer: res.resumable[0].peer }
            : null,
        );
      } catch { /* ignore */ }
    };
    tick();
    // Moslashuvchan interval: ko'rinayotgan tabda 2s, fonda 7s (tezlik + batareya)
    let t: ReturnType<typeof setInterval> | null = null;
    const startPolling = () => {
      if (t) clearInterval(t);
      t = setInterval(tick, document.visibilityState === "visible" ? 2000 : 7000);
    };
    startPolling();
    const onVis = () => {
      if (document.visibilityState === "visible") void tick();
      startPolling();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      if (t) clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [cleanup, toast, user]);

  /* ---------------- timerlar ---------------- */
  useEffect(() => {
    if (phase !== "live") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    const s = setInterval(collect, 1000);
    return () => {
      clearInterval(t);
      clearInterval(s);
    };
  }, [phase, collect]);

  /* ---------------- actions ---------------- */
  const start = useCallback(
    async (target: Peer, callKind: CallKind) => {
      // Avvalgi qo'ng'iroq qolgan bo'lsa — tozalab, yangisini boshlaymiz (tugma hech qachon "jim" qolmaydi)
      const ph = phaseRef.current;
      if (ph !== "idle" && ph !== "ended") {
        if (ph === "incoming") {
          await api("/api/rtc/session", { method: "POST", body: { act: "reject", callId: callIdRef.current } }).catch(() => undefined);
        } else {
          await api("/api/rtc/session", { method: "POST", body: { act: "end", callId: callIdRef.current, reason: "yangi qo'ng'iroq" } }).catch(() => undefined);
        }
        cleanup();
        setCallId(null);
        setPhase("idle");
        phaseRef.current = "idle";
      }
      setPeer(target);
      peerRef.current = target;
      setKind(callKind);
      setPhase("outgoing");
      setHeals([]);
      // MUHIM: muzokara roli — qo'ng'iroqchi "impolite" (o'z offeri ustun),
      // qabul qiluvchi "polite". Bir vaqtda relay-fallback offerlari to'qnashsa
      // rol'lar qat'iy bo'lishi kerak — aks holda deadlock (ikkalasi ham o'zini
      // kutadi) va qo'ng'iroq ulanmaydi.
      polite.current = false;
      try {
        /* CPU diet (Error 1102): /api/rtc/session burstlari qayta urinish bilan yengiladi.
           4 retry + tashqi 1 qayta urinish — maksimum ~5s + ~5s. */
        let res: { callId: string; iceServers: RTCIceServer[]; relay: { id: string; name: string } | null; admission: { state: string }; ticket?: string };
        try {
          res = await api(
            "/api/rtc/session",
            { method: "POST", body: { act: "start", peerId: target.id, kind: callKind } },
            CALL_API_RETRIES,
          );
        } catch (firstErr) {
          log("Server band — 1.2s'dan keyin yana urinilmoqda", "warn");
          await sleepMs(1200);
          try {
            res = await api(
              "/api/rtc/session",
              { method: "POST", body: { act: "start", peerId: target.id, kind: callKind } },
              CALL_API_RETRIES,
            );
          } catch {
            throw firstErr instanceof Error ? firstErr : new Error("Qo'ng'iroq boshlanmadi");
          }
        }
        setCallId(res.callId);
        callIdRef.current = res.callId;
        relayId.current = res.relay?.id ?? null;
        if (res.ticket) connectSignaling(res.callId, res.ticket);
        const pc = makePc(res.iceServers, false, res.relay?.name ?? "MediaGrid");
        await attachLocal(pc, callKind === "video");
        // TUZATISH: offer bu yerda yuborilmaydi. Qabul qiluvchi faqat "accept"
        // bosilganda signallash xonasiga qo'shiladi — bundan oldin yuborilgan
        // offer WS xonasiga yetib bormaydi (yo'qoladi). Offer endi handleSignal
        // ichida "accept" signali kelganda yuboriladi. Shu tufayli "javob bersa
        // bir tomonlama qo'ng'iroq turibdi" muammosi tugaydi.
        log(`Qo'ng'iroq boshlandi · relay ${res.relay?.name ?? "avto"} · admission ${res.admission?.state ?? "open"}`, "ok");
      } catch (e) {
        const msg = e instanceof Error ? e.message : "noma'lum xato";
        toast(/Permission|ruxsat|NotFound/i.test(msg) ? "Kamera/mikrofon ruxsati kerak — sozlamalardan bering" : `Qo'ng'iroq boshlanmadi: ${msg.slice(0, 60)}`, "err");
        log(`start xatosi: ${msg}`, "critical");
        // Sessiyani yopamiz — aks holda qabul qiluvchi 60s jiringlayveradi
        await api("/api/rtc/session", { method: "POST", body: { act: "end", callId: callIdRef.current, reason: "qo'ng'iroqchi bekor qildi" } }).catch(() => undefined);
        cleanup();
        setCallId(null);
        setPhase("idle");
      }
    },
    [attachLocal, cleanup, connectSignaling, log, makePc, toast, user?.id],
  );

  const accept = useCallback(async () => {
    if (!callId) return;
    setPhase("connecting");
    try {
      const res = await api<{ iceServers: RTCIceServer[]; relay: { id: string; name: string } | null; ticket?: string }>(
        "/api/rtc/session",
        { method: "POST", body: { act: "accept", callId } },
        CALL_API_RETRIES,
      );
      relayId.current = res.relay?.id ?? relayId.current;
      if (res.ticket) connectSignaling(callId, res.ticket);
      const pc = makePc(res.iceServers, false, res.relay?.name ?? "MediaGrid");
      await attachLocal(pc, kind === "video");
      await send("accept", {});
      // Offer accept'dan oldin kelgan bo'lsa — darhol qo'llaymiz va javob yuboramiz
      if (pendingOffer.current) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(pendingOffer.current));
          remoteSet.current = true;
          await flushCandidates();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await send("answer", { sdp: pc.localDescription?.toJSON() }, peerRef.current?.id ?? null);
          pendingOffer.current = null;
          setPhase("connecting");
          log("Offer qabul qilindi · javob yuborildi", "ok");
        } catch (e) {
          log(`SDP xatosi: ${e instanceof Error ? e.message : "noma'lum"}`, "critical");
        }
      }
      log("Qabul qilindi · audio-first siyosati faol", "ok");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "media xatosi";
      // Qabul qiluvchi media ocholmadi (ruxsat yo'q / kamera band) → qo'ng'iroqchiga
      // HTTP signal yuboriladi (WS holatiga bog'liq emas), aks holda u "Ulanmoqda…" da qotib qoladi.
      if (callIdRef.current) {
        void api("/api/rtc/signal", {
          method: "POST",
          body: { callId: callIdRef.current, kind: "reject", to: peerRef.current?.id ?? null, payload: { reason: msg } },
        }).catch(() => undefined);
      }
      toast(/Permission|ruxsat|NotFound/i.test(msg) ? "Kamera/mikrofonga ruxsat bering va qayta urinib ko'ring" : `Qabul qilinmadi: ${msg.slice(0, 60)}`, "err");
      cleanup();
      setCallId(null);
      setPhase("idle");
    }
  }, [attachLocal, callId, cleanup, connectSignaling, kind, log, makePc, send, toast]);
  acceptRef.current = accept;

  const reject = useCallback(async () => {
    if (callId) await api("/api/rtc/session", { method: "POST", body: { act: "reject", callId } }).catch(() => undefined);
    cleanup();
    setCallId(null);
    setPhase("idle");
  }, [callId, cleanup]);

  const hangup = useCallback(
    async (reason = "tugatildi") => {
      if (callIdRef.current) {
        await api("/api/rtc/session", {
          method: "POST",
          body: {
            act: "end",
            callId: callIdRef.current,
            reason,
            metrics: {
              rttMs: stats.rtt, lossPct: stats.loss, jitterMs: stats.jitter, kbps: stats.kbps,
              fps: stats.fps, freezes: stats.freezes, candidateType: stats.candidateType,
            },
          },
        }).catch(() => undefined);
      }
      cleanup();
      setCallId(null);
      setPhase("idle");
    },
    [cleanup, stats],
  );
  hangupRef.current = hangup;

  const resume = useCallback(async () => {
    if (!resumable) return;
    const target = resumable;
    setCallId(target.callId);
    callIdRef.current = target.callId;
    setPeer(target.peer);
    peerRef.current = target.peer;
    setKind((target.kind as CallKind) ?? "video");
    setPhase("connecting");
    polite.current = false; // reconnect faqat qo'ng'iroqchi tomonidan boshlanadi
    try {
      const res = await api<{ iceServers: RTCIceServer[]; relay: { id: string; name: string } | null; ticket?: string }>("/api/rtc/session", {
        method: "POST",
        body: { act: "reconnect", callId: target.callId },
      });
      relayId.current = res.relay?.id ?? relayId.current;
      relayTried.current = true;
      if (res.ticket) connectSignaling(target.callId, res.ticket);
      const pc = makePc(res.iceServers, true, res.relay?.name ?? "MediaGrid");
      await attachLocal(pc, kind === "video");
      await negotiate(true);
      setResumable(null);
      log("Qo'ng'iroqqa qayta ulanildi (resync + relay-only)", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Qayta ulanish muvaffaqiyatsiz", "err");
      cleanup();
      setPhase("idle");
    }
  }, [attachLocal, cleanup, connectSignaling, kind, log, makePc, negotiate, resumable, toast, user?.id]);

  // MUHIM: mute/kamera faqat track.enabled bilan — track.stop() qo'ng'iroqni
  // butunlay yo'q qiladi va ikkinchi tomon uni qayta olmaydi (Cloudflare Realtime
  // ~30s media oqmasa track'ni yig'shtirib yuboradi). stop() faqat final teardown'da.
  const toggleMute = useCallback(() => {
    const t = localRef.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setMuted(!t.enabled);
    void send("state", { muted: !t.enabled });
  }, [send]);

  const toggleCam = useCallback(() => {
    const t = localRef.current?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setCamOff(!t.enabled);
    void send("state", { cameraOff: !t.enabled });
  }, [send]);

  const shareScreen = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc) return;
    if (sharing) {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender && cameraTrack.current) await sender.replaceTrack(cameraTrack.current);
      setSharing(false);
      log("Ekran ulashuvi to'xtatildi — kameraga qaytdik", "ok");
      return;
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const track = display.getVideoTracks()[0]!;
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) await sender.replaceTrack(track);
      track.onended = () => {
        if (sender && cameraTrack.current) void sender.replaceTrack(cameraTrack.current);
        setSharing(false);
      };
      setSharing(true);
      log("Ekran ulashildi — bitrate avtomatik moslandi", "ok");
      await negotiate();
    } catch {
      toast("Ekran ulashish bekor qilindi", "err");
    }
  }, [log, negotiate, sharing, toast]);

  // Ringer: fazaga qarab gudok / jiring
  useEffect(() => {
    if (phase === "incoming") ringer.start("incoming");
    else if (phase === "outgoing") ringer.start("outgoing");
    else ringer.stop();
    if (phase === "incoming" && peer) document.title = `📞 ${peer.name} qo'ng'iroq qilmoqda`;
    else if (phase === "idle" || phase === "ended") document.title = "50gram";
    return () => {
      if (phase === "idle" || phase === "ended") ringer.stop();
    };
  }, [phase, peer]);

  // Autoplay qulfi — yuqorida document darajasidagi gesture listener bilan (doimiy).

  /* ---------------- Service Worker push → darhol kiruvchi qo'ng'iroq ----------------
   * Ilova ochiq (hatto fonda tab) bo'lsa SW push xabarini sahifaga yo'naltiradi.
   * 2.5s polling'ni kutmasdan kiruvchi qo'ng'iroq oynasi DARHOL chiqadi. */
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const onMsg = (ev: MessageEvent) => {
      const d = ev.data as {
        type?: string;
        push?: { type?: string; callId?: string; callKind?: string; callerName?: string; chatId?: string; senderName?: string; text?: string };
        url?: string;
      } | null;
      if (!d) return;
      if (d.type === "navigate" && d.url) {
        window.location.assign(d.url);
        return;
      }
      if (d.type !== "push" || !d.push) return;
      const p = d.push;
      if (p.type === "call" && p.callId && phaseRef.current === "idle") {
        setCallId(p.callId);
        callIdRef.current = p.callId;
        setKind((p.callKind as CallKind) ?? "video");
        setPeer({ id: "", name: p.callerName ?? "Qo'ng'iroq", avatarUrl: null });
        peerRef.current = { id: "", name: p.callerName ?? "Qo'ng'iroq", avatarUrl: null };
        polite.current = true; // qabul qiluvchi — polite
        setPhase("incoming");
      }
      if (p.type === "call-cancelled" && p.callId && callIdRef.current === p.callId && phaseRef.current === "incoming") {
        cleanup();
        setCallId(null);
        setPhase("idle");
        toast("Qo'ng'iroq bekor qilindi", "info");
      }
      if (p.type === "message") {
        window.dispatchEvent(new CustomEvent("g50-message", { detail: { chatId: p.chatId, senderName: p.senderName, text: p.text } }));
      }
    };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, [cleanup, toast]);

  const value = useMemo<CallCtx>(
    () => ({
      phase, peer, kind, callId, stats, advice, level: advice?.level ?? "L0", heals, spark, muted, camOff, sharing,
      audioOnlyMode, seconds, minimized, resumable, localStream, remoteStream, playBlocked,
      unlockMedia: () => {
        ringer.unlock();
        setPlayBlocked(false);
        const vids = document.querySelectorAll("video");
        vids.forEach((v) => {
          v.muted = v.dataset.local === "1";
          v.play().catch(() => undefined);
        });
        // AUDIO QO'NG'IROQLARI: audio qo'ng'iroqda yoki L4 audio-only rejimida
        // video element bo'lmaydi — ovoz faqat audio element orqali chiqadi.
        document.querySelectorAll("audio").forEach((a) => {
          a.play().catch(() => undefined);
        });
      },
      start, accept, reject, hangup, resume, toggleMute, toggleCam, shareScreen,
      minimize: () => setMinimized((m) => !m),
    }),
    [phase, peer, kind, callId, stats, advice, heals, spark, muted, camOff, sharing, audioOnlyMode, seconds, minimized, resumable, localStream, remoteStream, playBlocked, start, accept, reject, hangup, resume, toggleMute, toggleCam, shareScreen],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <ModuleBoundary module="calls" title="Qo'ng'iroq oynasi">
        <CallOverlay />
      </ModuleBoundary>
    </Ctx.Provider>
  );
}

/* ================================================================== */
/*  UI                                                                 */
/* ================================================================== */

function Video({ stream, muted, mirror, className, local }: { stream: MediaStream | null; muted?: boolean; mirror?: boolean; className?: string; local?: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const onBlocked = usePlayBlockedSetter();
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    el.srcObject = stream;
    el.volume = 1;
    const p = el.play();
    if (p) {
      p.catch((err: Error) => {
        if (/NotAllowedError|AbortError/i.test(err.name) && !local) onBlocked(true);
      });
    }
  }, [stream, local, onBlocked]);
  return (
    <video
      ref={ref}
      muted={muted}
      playsInline
      autoPlay
      data-local={local ? "1" : "0"}
      className={className}
      style={mirror ? { transform: "scaleX(-1)" } : undefined}
      onPlay={() => local ? undefined : onBlocked(false)}
    />
  );
}

const playBlockedSetter: { fn: ((v: boolean) => void) | null } = { fn: null };
function usePlayBlockedSetter() {
  return (v: boolean) => playBlockedSetter.fn?.(v);
}

/**
 * RemoteAudio — ovoz qo'ng'iroqlari va L4 audio-only rejimi uchun.
 *
 * KRITIK TUZATISH ("ovoz yo'q" xatosi): ilgari remote stream FAQAT <Video>
 * elementiga berilardi. Audio qo'ng'iroqda, kichraytirilgan holatda va
 * audio-only rejimida Video element umuman render qilinmagan → peer'dan
 * kelgan audio track hech qanday elementga ulanmagan → OVOZ CHIQMAGAN.
 * Endi remote ovoz uchun alohida <audio> element doim mavjud.
 */
function RemoteAudio({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const onBlocked = usePlayBlockedSetter();
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    el.srcObject = stream;
    el.volume = 1;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tryPlay = () => {
      const p = el.play();
      if (p) {
        p.then(() => {
          onBlocked(false);
        }).catch((err: Error) => {
          if (/NotAllowedError|AbortError/i.test(err.name) && tries < 8) {
            tries += 1;
            timer = setTimeout(tryPlay, 1200); // autoplay kechikishi — qayta urinamiz
          } else if (!/InterruptError/i.test(err.name)) {
            onBlocked(true);
          }
        });
      }
    };
    tryPlay();
    return () => {
      if (timer) clearTimeout(timer);
      try { el.pause(); el.srcObject = null; } catch { /* ignore */ }
    };
  }, [stream, onBlocked]);
  return <audio ref={ref} playsInline className="hidden" data-remote-audio="1" />;
}

function Spark({ data, color, max }: { data: number[]; color: string; max: number }) {
  if (data.length < 2) return <span className="text-xs opacity-50">—</span>;
  const w = 84;
  const h = 20;
  const pts = data
    .map((v, i) => `${(i / (data.length - 1)) * w},${h - Math.min(1, v / Math.max(1, max)) * h}`)
    .join(" ");
  return (
    <svg width={w} height={h} className="overflow-visible">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function QualityBars({ q }: { q: number }) {
  const bars = q > 80 ? 4 : q > 60 ? 3 : q > 35 ? 2 : 1;
  const color = q > 80 ? "var(--online)" : q > 55 ? "var(--accent)" : q > 30 ? "var(--warning)" : "var(--danger)";
  return (
    <span className="flex items-end gap-1" title={`Sifat ${q}/100`}>
      {[6, 9, 12, 15].map((hh, i) => (
        <span key={hh} className="w-1 rounded-sm" style={{ height: hh, background: i < bars ? color : "rgba(255,255,255,.22)" }} />
      ))}
    </span>
  );
}

const LEVEL_COLOR: Record<PolicyLevel, string> = {
  L0: "var(--online)",
  L1: "color-mix(in srgb, var(--online) 70%, var(--on-media))",
  L2: "var(--warning)",
  L3: "color-mix(in srgb, var(--warning) 60%, var(--danger))",
  L4: "var(--danger)",
};
const LEVEL_TEXT: Record<PolicyLevel, string> = {
  L0: "Barqaror",
  L1: "Yumshoq pasaytirish",
  L2: "Moslashuv",
  L3: "Ovoz ustuvor",
  L4: "Faqat ovoz + tiklash",
};

function fmtDuration(s: number) {
  const m = Math.floor(s / 60);
  return `${m.toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;
}

function CallOverlay() {
  const c = useCall();
  const [showHud, setShowHud] = useState(true);

  /* TASK 7 — lokal preview: 96x128, tortib o'tkaziladi, burchaklarga yopishadi */
  const [lpPos, setLpPos] = useState<{ left: number; top: number } | null>(null);
  const lpDrag = useRef<{ dx: number; dy: number } | null>(null);
  const LP_W = 96;
  const LP_H = 128;
  const BAR_SAFE = 120; /* boshqaruv paneli balandligi + hoshiya */

  function lpClamp(left: number, top: number) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    return {
      left: Math.max(8, Math.min(left, w - LP_W - 8)),
      top: Math.max(72, Math.min(top, h - LP_H - BAR_SAFE)),
    };
  }

  function lpSnap() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const lefts = [8, w - LP_W - 8];
    const tops = [72, h - LP_H - BAR_SAFE];
    const cur = lpPos ?? { left: w - LP_W - 16, top: 96 };
    const left = lefts.reduce((a, b) => (Math.abs(b - cur.left) < Math.abs(a - cur.left) ? b : a));
    const top = tops.reduce((a, b) => (Math.abs(b - cur.top) < Math.abs(a - cur.top) ? b : a));
    setLpPos({ left, top });
  }

  function onLpPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    lpDrag.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
  }
  function onLpPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!lpDrag.current) return;
    setLpPos(lpClamp(e.clientX - lpDrag.current.dx, e.clientY - lpDrag.current.dy));
  }
  function onLpPointerUp() {
    if (!lpDrag.current) return;
    lpDrag.current = null;
    lpSnap();
  }

  const waiting = c.phase === "outgoing" || c.phase === "connecting";
  const callStatePill = waiting
    ? "Ulanmoqda"
    : c.stats.iceState === "disconnected" || c.stats.connState === "disconnected"
      ? "Qayta ulanmoqda"
      : c.stats.quality < 35
        ? "Sifat past"
        : null;

  if (c.phase === "idle" || c.phase === "ended") {
    if (!c.resumable) return null;
    return (
      <div className="fixed inset-x-0 top-3 z-94 flex justify-center px-3">
        <button onClick={c.resume} className="card pop flex items-center gap-3 px-4 py-2.5 shadow-lg">
          <span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: "color-mix(in srgb,var(--accent) 20%, transparent)", color: "var(--accent)" }}>
            <Icon name="phone" size={15} />
          </span>
          <span className="text-left">
            <span className="block text-xs font-medium">Qo'ng'iroq hali faol: {c.resumable.peer?.name ?? "suhbatdosh"}</span>
            <span className="block text-xs" style={{ color: "var(--text-dim)" }}>Bosing — qayta ulanadi (resync)</span>
          </span>
          <Icon name="chevron" size={15} />
        </button>
      </div>
    );
  }

  if (c.phase === "incoming") {
    return (
      <div className="fixed inset-0 z-96 grid place-items-center bg-black/75 p-5 backdrop-blur-md">
        <div className="card rise w-full max-w-sm p-7 text-center shadow-lg">
          <div className="relative mx-auto w-fit">
            <span className="pulsering absolute inset-0 rounded-full" />
            <Avatar name={c.peer?.name ?? ""} src={c.peer?.avatarUrl} size={92} ring="accent" />
          </div>
          <p className="mt-4 font-display text-xl font-medium">{c.peer?.name}</p>
          <p className="text-sm" style={{ color: "var(--text-dim)" }}>Kiruvchi {c.kind === "video" ? "video" : "ovozli"} qo'ng'iroq</p>
          <div className="mt-6 flex justify-center gap-4">
            <button onClick={c.reject} className="grid h-14 w-14 place-items-center rounded-full text-white transition-transform hover:scale-105" style={{ background: "var(--danger)" }}>
              <Icon name="close" size={22} />
            </button>
            <button onClick={c.accept} className="grid h-14 w-14 place-items-center rounded-full transition-transform hover:scale-105" style={{ background: "var(--online)", color: "var(--accent-ink)" }}>
              <Icon name={c.kind === "video" ? "video" : "phone"} size={22} />
            </button>
          </div>
          <p className="mt-4 text-xs" style={{ color: "var(--text-mute)" }}>Audio-first: tarmoq yomonlashsa ham ovoz uzilmaydi</p>
        </div>
      </div>
    );
  }

  const videoVisible = c.kind === "video" && c.remoteStream && !c.advice?.audioOnly;

  if (c.minimized) {
    return (
      <>
        {/* Kichraytirilgan holatda ham ovoz davom etsin — Video element yo'q, audio kerak */}
        <RemoteAudio stream={c.remoteStream} />
        <button onClick={c.minimize} className="card fixed bottom-20 right-4 z-95 flex items-center gap-2.5 px-3 py-2 shadow-lg md:bottom-5">
        <span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: "color-mix(in srgb,var(--accent) 20%, transparent)", color: "var(--accent)" }}>
          <Icon name={c.kind === "video" ? "video" : "phone"} size={15} />
        </span>
        <span className="text-left">
          <span className="block text-xs font-medium">{c.peer?.name}</span>
          <span className="block text-xs" style={{ color: "var(--text-dim)" }}>
            {c.phase === "live" ? fmtDuration(c.seconds) : "ulanmoqda…"} · {c.level}
          </span>
        </span>
        <QualityBars q={c.stats.quality} />
        </button>
      </>
    );
  }

  return (
    <div
      className="fixed inset-0 z-95 overflow-hidden"
      style={{ background: "var(--overlay-bg)" }}
      onPointerDown={() => {
        // Autoplay bloki bo'lsa — istalgan joyga bosish ovoz/video ochadi (aniq ko'rsatma)
        if (c.playBlocked) c.unlockMedia();
        ringer.unlock();
      }}
    >
      {/* AUDIO QO'NG'IROQ / L4 audio-only: ovoz uchun alohida element (video bo'lsa Video o'zi ovoz chiqaradi) */}
      {!videoVisible && c.remoteStream && <RemoteAudio stream={c.remoteStream} />}
      {videoVisible ? (
        <Video stream={c.remoteStream} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center" style={{ background: "radial-gradient(70% 60% at 50% 30%, color-mix(in srgb,var(--accent) 16%, var(--overlay-bg)), var(--overlay-bg) 75%)" }}>
          <div className="relative grid place-items-center">
            {[0, 1, 2].map((i) => (
              <span key={i} className="spinslow absolute rounded-full border" style={{ width: 220 + i * 70, height: 220 + i * 70, borderColor: "color-mix(in srgb,var(--accent) 18%, transparent)", animationDuration: `${18 + i * 9}s` }} />
            ))}
            <Avatar name={c.peer?.name ?? ""} src={c.peer?.avatarUrl} size={132} />
            {c.advice?.audioOnly && (
              <p className="absolute -bottom-9 whitespace-nowrap text-xs font-medium text-white/85">Ovoz rejimi · video tiklanmoqda</p>
            )}
          </div>
        </div>
      )}

      <div className="absolute inset-x-0 top-0 flex flex-wrap items-center gap-2 p-4" style={{ background: "linear-gradient(180deg, rgba(0,0,0,.62), transparent)" }}>
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate text-base font-medium text-white">
            {c.peer?.name ?? "Qo'ng'iroq"}
            <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: "rgba(255,255,255,.16)" }}>
              {c.kind === "video" ? "VIDEO" : "OVOZ"}
            </span>
            <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: `${LEVEL_COLOR[c.level]}22`, color: LEVEL_COLOR[c.level] }}>
              {c.level} · {LEVEL_TEXT[c.level]}
            </span>
          </p>
          <p className="text-xs text-white/70">
            {waiting ? "Ulanmoqda…" : fmtDuration(c.seconds)} · {c.stats.relay} · {c.stats.candidateType}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="chip !bg-white/12 !text-white" style={{ borderColor: "rgba(255,255,255,.18)" }}>
            <QualityBars q={c.stats.quality} /> {c.stats.quality}/100
          </span>
          <button onClick={() => setShowHud((v) => !v)} className="grid h-8 w-8 place-items-center rounded-full bg-white/12 text-white" title="Diagnostika">
            <Icon name={showHud ? "eye" : "layers"} size={15} />
          </button>
          <button onClick={c.minimize} className="grid h-8 w-8 place-items-center rounded-full bg-white/12 text-white" title="Kichraytirish">
            <Icon name="close" size={15} />
          </button>
        </div>
      </div>

      {/* Ulanish holati — kichkina pill tepada */}
      {callStatePill && (
        <div className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1 text-xs font-medium" style={{ background: "var(--on-media-scrim)", color: "var(--on-media)", backdropFilter: "blur(8px)" }} role="status">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: waiting ? "var(--warning)" : callStatePill === "Qayta ulanmoqda" ? "var(--danger)" : "var(--warning)", animation: waiting || callStatePill === "Qayta ulanmoqda" ? "blink 1.2s ease-in-out infinite" : undefined }}
          />
          {callStatePill}
        </div>
      )}

      {c.playBlocked && (
        <button
          onClick={c.unlockMedia}
          className="absolute inset-x-0 top-1/2 z-20 mx-auto flex w-fit -translate-y-1/2 animate-pulse items-center gap-2.5 rounded-full px-6 py-4 text-base font-bold text-white shadow-2xl"
          style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
        >
          <Icon name="volume" size={20} />
          Ovoz va videoni yoqish uchun shu yerga bosing
        </button>
      )}

      {c.localStream && (
        <div
          className="absolute touch-none overflow-hidden rounded-md border shadow-lg"
          style={{
            width: LP_W,
            height: LP_H,
            borderColor: "var(--on-media-scrim)",
            background: "var(--overlay-bg-2)",
            ...(lpPos ? { left: lpPos.left, top: lpPos.top } : { right: 16, top: 96 }),
          }}
          onPointerDown={onLpPointerDown}
          onPointerMove={onLpPointerMove}
          onPointerUp={onLpPointerUp}
          role="img"
          aria-label="O'z kamerangiz"
        >
          {c.kind === "video" && !c.camOff ? (
            <Video stream={c.localStream} muted mirror local className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full w-full place-items-center" style={{ color: "var(--on-media-dim)" }}>
              <Icon name={c.camOff ? "mute" : "camera"} size={22} />
            </div>
          )}
          <span className="absolute bottom-1 left-1 rounded px-1.5 py-0.5 text-xs font-medium" style={{ background: "var(--on-media-scrim)", color: "var(--on-media)" }}>
            {c.sharing ? "EKRAN" : "SIZ"}
          </span>
        </div>
      )}

      {showHud && (
        <aside className="absolute left-4 top-24 hidden w-72 flex-col gap-2 rounded-2xl p-3 text-xs text-white lg:flex" style={{ background: "rgba(8,12,16,.8)", border: "1px solid rgba(255,255,255,.1)" }}>
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-[0.09em]" style={{ color: "var(--accent)" }}>
            <Icon name="bolt" size={12} /> MediaGrid diagnostika
          </p>
          <div className="flex items-center justify-between gap-2">
            <span className="text-white/60">RTT</span>
            <span className="flex items-center gap-2">
              <Spark data={c.spark.rtt} color="var(--accent-2)" max={400} />
              <b className="font-mono">{c.stats.rtt}ms</b>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-white/60">Yo'qotish</span>
            <span className="flex items-center gap-2">
              <Spark data={c.spark.loss} color="var(--danger)" max={15} />
              <b className="font-mono">{c.stats.loss}%</b>
            </span>
          </div>
          {[
            ["Jitter", `${c.stats.jitter} ms`],
            ["Video bitrate", `${c.stats.kbps} kbps`],
            ["Audio oqim", `${c.stats.audioKbps} kbps`],
            ["Mavjud kanal", `${c.stats.availableOut} kbps`],
            ["Kadr/s", String(c.stats.fps)],
            ["Muzlashlar", `${c.stats.freezes} (${c.stats.freezeMs} ms)`],
            ["Stalled", String(c.stats.stalled)],
            ["ICE", `${c.stats.iceState}/${c.stats.connState}`],
            ["Trend", `loss ${c.stats.trendLoss > 0 ? "+" : ""}${c.stats.trendLoss} · rtt ${c.stats.trendRtt > 0 ? "+" : ""}${c.stats.trendRtt}`],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between">
              <span className="text-white/60">{k}</span>
              <span className="font-mono font-medium">{v}</span>
            </div>
          ))}
          <div className="mt-1 rounded-xl p-2" style={{ background: "rgba(255,255,255,.07)" }}>
            <p className="font-medium" style={{ color: c.advice?.severity === "critical" ? "var(--danger)" : c.advice?.severity === "warn" ? "var(--warning)" : "var(--online)" }}>
              {c.advice?.reason ?? "Kuzatilmoqda…"}
            </p>
            <p className="mt-1 text-xs text-white/55">
              Policy: {c.level} · audio {c.advice?.audioPriority ? "ustuvor" : "oddiy"} · video {c.advice?.maxVideoKbps ?? 1400} kbps
            </p>
          </div>
          {c.heals.length > 0 && (
            <div className="scroll-thin max-h-28 space-y-1 overflow-y-auto pr-1">
              {c.heals.map((h, i) => (
                <p key={i} className="text-xs leading-snug" style={{ color: h.severity === "critical" ? "var(--danger)" : h.severity === "warn" ? "var(--warning)" : "rgba(255,255,255,.6)" }}>
                  · {h.text}
                </p>
              ))}
            </div>
          )}
        </aside>
      )}

      <div className="absolute inset-x-0 bottom-0 flex justify-center" style={{ background: "linear-gradient(0deg, rgba(0,0,0,.7), transparent)", padding: "20px 16px calc(20px + env(safe-area-inset-bottom))" }}>
        <div className="flex items-center gap-3 rounded-full px-5 py-3" style={{ background: "var(--on-media-scrim)", backdropFilter: "blur(8px)" }}>
          <Control on={c.muted} onClick={c.toggleMute} icon={c.muted ? "mute" : "mic"} danger={c.muted} label="Mikrofon" />
          {c.kind === "video" && <Control on={c.camOff} onClick={c.toggleCam} icon="camera" danger={c.camOff} label="Kamera" />}
          {c.kind === "video" && <Control on={c.sharing} onClick={c.shareScreen} icon="layers" label="Ekran" />}
          <Control on={false} onClick={() => void c.hangup("foydalanuvchi tugatdi")} icon="close" danger label="Tugatish" wide />
        </div>
      </div>
    </div>
  );
}

function Control({ icon, onClick, on, danger, label, wide }: { icon: Parameters<typeof Icon>[0]["name"]; onClick: () => void; on: boolean; danger?: boolean; label: string; wide?: boolean }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`grid place-items-center rounded-full transition-transform hover:scale-105 ${wide ? "h-14 w-20" : "h-14 w-14"}`}
      style={{ background: danger ? "var(--danger)" : on ? "rgba(255,255,255,.24)" : "rgba(255,255,255,.13)", color: "var(--on-media)", backdropFilter: "blur(6px)" }}
    >
      <Icon name={icon} size={wide ? 20 : 22} />
    </button>
  );
}

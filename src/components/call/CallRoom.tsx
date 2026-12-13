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
} from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { LogoMark, Wordmark } from "@/components/Logo";
import { fmtDuration } from "@/lib/format";
import { qongiroqniQabulQilishAction, qongiroqniTugatishAction } from "@/lib/actions";
import { startRingtone } from "@/lib/ringtone";

export type CallRoomData = {
  id: number;
  chatId: number;
  chatTitle: string;
  chatEmoji: string;
  kind: string;
  status: string;
  duration: number;
  startedAt: number;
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

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

/**
 * Qo'ng'iroq xonasi — 1:1 WebRTC video/ovoz qo'ng'iroq.
 * Signalizatsiya TiDB orqali polling (Cloudflare bepul reja).
 */
export function CallRoom({
  room,
  me,
}: {
  room: CallRoomData;
  me: { id: number; name: string; emoji: string; avatarColor: string };
}) {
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

  const selfVideoRef = useRef<HTMLVideoElement>(null);
  const peerVideoRef = useRef<HTMLVideoElement>(null);
  const peerAudioRef = useRef<HTMLAudioElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const lastSignalIdRef = useRef(0);
  const offerSentRef = useRef(false);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const peerIdRef = useRef<number | null>(room.peerId ?? null);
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
      setCameraReady(false);
      setMediaError(
        isVideo
          ? "Kamera topilmadi yoki ruxsat berilmadi. Ovozli rejimda davom etishingiz mumkin."
          : "Mikrofon ruxsati berilmadi. Brauzer sozlamalarini tekshiring.",
      );
    }
  }, [isVideo]);

  useEffect(() => {
    const kickoff = setTimeout(() => void startMedia(), 0);
    return () => {
      clearTimeout(kickoff);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      pcRef.current?.close();
      pcRef.current = null;
    };
  }, [startMedia]);

  /* ---------- WebRTC yordamchilari ---------- */
  const sendSignal = useCallback(
    async (to: number, kind: "offer" | "answer" | "ice" | "bye", payload: unknown) => {
      try {
        await fetch(`/api/qongiroq/${room.id}/signal`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ to, kind, payload }),
        });
      } catch {
        /* tarmoq */
      }
    },
    [room.id],
  );

  const ensurePc = useCallback((): RTCPeerConnection => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    streamRef.current?.getTracks().forEach((track) => pc.addTrack(track, streamRef.current!));

    pc.onicecandidate = (event) => {
      if (event.candidate && peerIdRef.current) {
        void sendSignal(peerIdRef.current, "ice", event.candidate.toJSON());
      }
    };
    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (stream) {
        setPeerStream(stream);
        setPeerConnected(true);
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") setPeerConnected(true);
      if (pc.connectionState === "failed" || pc.connectionState === "closed") setPeerConnected(false);
    };
    return pc;
  }, [sendSignal]);

  const startAsCaller = useCallback(async () => {
    if (offerSentRef.current || !peerIdRef.current) return;
    offerSentRef.current = true;
    const pc = ensurePc();
    try {
      const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: isVideo });
      await pc.setLocalDescription(offer);
      await sendSignal(peerIdRef.current, "offer", { sdp: pc.localDescription?.toJSON() ?? null });
    } catch {
      offerSentRef.current = false;
    }
  }, [ensurePc, isVideo, sendSignal]);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const pending = pendingIceRef.current;
    pendingIceRef.current = [];
    for (const candidate of pending) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* eskirgan candidate */
      }
    }
  }, []);

  const handleSignal = useCallback(
    async (signal: { kind: string; from: number; payload: unknown }) => {
      if (signal.kind === "offer") {
        const payload = signal.payload as { sdp?: RTCSessionDescriptionInit };
        if (!payload?.sdp) return;
        const pc = ensurePc();
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal(signal.from, "answer", { sdp: pc.localDescription?.toJSON() ?? null });
        } catch {
          /* javob berilmadi */
        }
        return;
      }
      if (signal.kind === "answer") {
        const payload = signal.payload as { sdp?: RTCSessionDescriptionInit };
        if (!payload?.sdp || !pcRef.current) return;
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await flushPendingIce(pcRef.current);
        } catch {
          /* javob qo'llanmadi */
        }
        return;
      }
      if (signal.kind === "ice") {
        const candidate = signal.payload as RTCIceCandidateInit;
        if (!candidate) return;
        if (pcRef.current?.remoteDescription) {
          try {
            await pcRef.current.addIceCandidate(candidate);
          } catch {
            /* eskirgan candidate */
          }
        } else {
          pendingIceRef.current.push(candidate);
        }
      }
    },
    [ensurePc, flushPendingIce, sendSignal],
  );

  /* ---------- signal polling (1.2s) ---------- */
  useEffect(() => {
    if (finished) return;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/qongiroq/${room.id}/signal?since=${lastSignalIdRef.current}`, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const json = (await response.json()) as {
          signals: Array<{ id: number; kind: string; from: number; payload: unknown }>;
          since: number;
        };
        if (!alive) return;
        lastSignalIdRef.current = json.since ?? lastSignalIdRef.current;
        for (const signal of json.signals) {
          await handleSignal(signal);
        }
      } catch {
        /* tarmoq */
      }
    }, 1200);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [finished, handleSignal, room.id]);

  /* ---------- xona holati polling (2.5s) ---------- */
  useEffect(() => {
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/qongiroq/${room.id}`, { cache: "no-store" });
        if (!response.ok) return;
        const json = (await response.json()) as CallRoomData;
        if (!alive) return;
        setStatus(json.status);
        setParticipants(json.participants);
        if (json.duration) setDuration(json.duration);
        if (json.peerId) peerIdRef.current = json.peerId;

        // 1:1 qo'ng'iroq: raqib qo'shilgan bo'lsa — offer yuborish (qo'ng'iroq qiluvchi tomon)
        const peer = json.participants.find((person) => person.userId !== me.id);
        const isOneToOne = json.participants.length <= 2;
        if (isOneToOne && isCaller && !offerSentRef.current && peer?.status === "qoshildi") {
          void startAsCaller();
        }
      } catch {
        /* tarmoq */
      }
    }, 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [isCaller, me.id, room.id, startAsCaller]);

  /* ---------- davomiylik ---------- */
  useEffect(() => {
    if (status !== "davom") return;
    const timer = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - room.startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [status, room.startedAt]);

  /* ---------- qo'ng'iroq ovozlari ---------- */
  useEffect(() => {
    if (finished || peerConnected) return;
    const stop = startRingtone(isCaller ? "outgoing" : "incoming");
    return () => stop();
  }, [finished, isCaller, peerConnected]);

  /* ---------- masofaviy oqimni elementlarga ulash ---------- */
  useEffect(() => {
    if (peerStream && isVideo && peerVideoRef.current) {
      peerVideoRef.current.srcObject = peerStream;
      void peerVideoRef.current.play().catch(() => undefined);
    }
    if (peerStream && peerAudioRef.current) {
      peerAudioRef.current.srcObject = peerStream;
      void peerAudioRef.current.play().catch(() => undefined);
    }
  }, [peerStream, isVideo]);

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
      const sender = pcRef.current?.getSenders().find((item) => item.track?.kind === "video");
      if (sender && track) await sender.replaceTrack(track);
      if (selfVideoRef.current) {
        selfVideoRef.current.srcObject = display;
        await selfVideoRef.current.play().catch(() => undefined);
      }
      setSharing(true);
      track.onended = async () => {
        setSharing(false);
        const cameraTrack = streamRef.current?.getVideoTracks()[0];
        if (sender && cameraTrack) await sender.replaceTrack(cameraTrack);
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
            {isVideo && peerStream ? (
              <video ref={peerVideoRef} autoPlay playsInline className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2">
                <span className="relative">
                  {isRinging || !peerConnected ? (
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
                <span style={{ fontSize: 12, color: peerConnected ? "#8ef0c2" : "rgba(255,255,255,.6)" }}>
                  {peerConnected
                    ? "Ulanish o'rnatildi · ovoz yoqilgan"
                    : isRinging
                      ? "Jiringlamoqda…"
                      : "Ulanish kutilmoqda…"}
                </span>
              </div>
            )}

            {isVideo && peerStream ? (
              <div className="absolute left-2.5 top-2.5 flex gap-1.5">
                <span className="pill" style={{ background: "rgba(0,0,0,.5)", color: "#fff", fontSize: 9.5 }}>
                  {peerLabel}
                </span>
              </div>
            ) : null}
            <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-lg px-2 py-1" style={{ background: "rgba(0,0,0,.55)", fontSize: 10 }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: peerConnected ? "#2ecc71" : "#f5a623" }} />
              {peerConnected ? "Ulandi" : "Ulanmoqda…"}
            </div>
            {isVideo && sharing ? (
              <div className="absolute left-2.5 bottom-2.5">
                <span className="pill" style={{ background: "rgba(59,155,255,.4)", color: "#fff", fontSize: 9.5 }}>Ekran ulashilmoqda</span>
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

        {!isVideo || !peerStream ? (
          <div className="mt-3 flex items-center gap-1.5" style={{ fontSize: 12.5, color: active && peerConnected ? "#8ef0c2" : "rgba(255,255,255,.6)" }}>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: active && peerConnected ? "#2ecc71" : "rgba(255,255,255,.4)" }} />
            {active && peerConnected
              ? `Suhbat davom etmoqda · ${fmtDuration(shownSeconds)}`
              : STATUS_LABEL[status] ?? STATUS_LABEL.jiringlamoqda}
            <span className="muted" style={{ fontSize: 11 }}>· {room.chatEmoji} {room.chatTitle}</span>
          </div>
        ) : null}

        {isGroupCall ? (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {others.slice(0, 6).map((person) => (
              <div key={person.userId} className="flex items-center gap-2 rounded-xl px-2.5 py-1.5" style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.08)" }}>
                <Avatar emoji={person.emoji} color={person.avatarColor} size={26} online={person.status === "qoshildi"} label={person.name} />
                <span style={{ fontSize: 11.5 }}>{person.name}</span>
                <span style={{ fontSize: 9.5, color: "rgba(255,255,255,.5)" }}>{person.status === "qoshildi" ? "qo'shildi" : "taklif qilindi"}</span>
              </div>
            ))}
            <div className="rounded-xl px-2.5 py-1.5" style={{ background: "rgba(255,255,255,.04)", fontSize: 10.5, color: "rgba(255,255,255,.55)" }}>
              Guruh qo&apos;ng&apos;iroqlarida ovoz P2P ulanish orqali boshqa ishtirokchi bilan bog&apos;lanadi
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
          <span>{self ? (peerConnected ? "Siz suhbatdasiz" : "Ulanish o'rnatilmoqda") : "Qo'shilish kutilmoqda"}</span>
        </div>
      </div>
    </div>
  );
}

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
  participants: Array<{ userId: number; name: string; emoji: string; avatarColor: string; status: string }>;
};

const STATUS_LABEL: Record<string, string> = {
  jiringlamoqda: "Qo'ng'iroq qilinmoqda…",
  davom: "Suhbat davom etmoqda",
  tugadi: "Qo'ng'iroq yakunlandi",
  o_tkazildi: "Qo'ng'iroq o'tkazib yuborildi",
  rad: "Qo'ng'iroq rad etildi",
};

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

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isVideo = room.kind === "video";
  const peer = participants.find((person) => person.userId !== me.id);
  const active = status === "davom";
  const finished = status === "tugadi" || status === "o_tkazildi" || status === "rad";

  const startMedia = useCallback(async () => {
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: isVideo ? { width: 1280, height: 720, facingMode: "user" } : false,
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = media;
      if (videoRef.current && isVideo) {
        videoRef.current.srcObject = media;
        await videoRef.current.play().catch(() => undefined);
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
    };
  }, [startMedia]);

  useEffect(() => {
    if (status !== "davom") return;
    const timer = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - room.startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [status, room.startedAt]);

  useEffect(() => {
    const timer = setInterval(async () => {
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
    }, 4000);
    return () => clearInterval(timer);
  }, [room.id]);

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
      if (videoRef.current) {
        videoRef.current.srcObject = display;
        await videoRef.current.play().catch(() => undefined);
      }
      setSharing(true);
      display.getVideoTracks()[0].onended = () => setSharing(false);
    } catch {
      setSharing(false);
    }
  };

  const shownSeconds = active ? Math.max(elapsed, duration) : duration;
  const self = participants.find((person) => person.userId === me.id);
  const others = participants.filter((person) => person.userId !== me.id);
  const isRinging = status === "jiringlamoqda";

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
        <div className="relative flex w-full flex-col items-center">
          <div className="relative">
            {isRinging ? (
              <>
                <span className="absolute inset-0 animate-ping rounded-full" style={{ background: "rgba(59,155,255,.16)" }} />
                <span className="absolute -inset-4 rounded-full" style={{ border: "1px solid rgba(59,155,255,.25)" }} />
              </>
            ) : null}
            <Avatar emoji={peer?.emoji ?? room.initiatorEmoji} color={peer?.avatarColor ?? room.initiatorColor} size={116} label={peer?.name ?? room.initiatorName} />
          </div>
          <h1 className="mt-4 font-display font-bold text-white" style={{ fontSize: 24 }}>
            {peer?.name ?? room.initiatorName}
          </h1>
          <div className="mt-1 flex items-center gap-1.5" style={{ fontSize: 12.5, color: active ? "#8ef0c2" : "rgba(255,255,255,.6)" }}>
            {active ? (
              <>
                <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: "#2ecc71" }} />
                {fmtDuration(shownSeconds)} · {STATUS_LABEL.davom}
              </>
            ) : (
              STATUS_LABEL[status] ?? STATUS_LABEL.jiringlamoqda
            )}
          </div>
          <div className="muted mt-1" style={{ fontSize: 11 }}>
            {room.chatEmoji} {room.chatTitle}
          </div>

          <div className="mt-4 flex items-center gap-1.5">
            {participants.slice(0, 6).map((person) => (
              <div key={person.userId} className="flex flex-col items-center gap-1">
                <Avatar emoji={person.emoji} color={person.avatarColor} size={34} online={person.status === "qoshildi"} label={person.name} />
                <span style={{ fontSize: 9, color: "rgba(255,255,255,.55)" }}>{person.userId === me.id ? "Siz" : person.name.split(" ")[0]}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-6 w-full">
          <div className="relative mx-auto aspect-video w-full max-w-3xl overflow-hidden rounded-2xl" style={{ background: "linear-gradient(135deg, #101b28, #182738)", border: "1px solid rgba(255,255,255,.08)" }}>
            {isVideo && cameraReady && cameraOn ? (
              <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" style={{ transform: sharing ? "none" : "scaleX(-1)" }} />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2">
                <Avatar emoji={me.emoji} color={me.avatarColor} size={72} label={me.name} />
                <span className="text-white" style={{ fontSize: 13 }}>{me.name} (siz)</span>
                <span style={{ fontSize: 11, color: "rgba(255,255,255,.55)" }}>
                  {isVideo ? (cameraOn ? "Kamera ulanmoqda…" : "Kamera o'chirilgan") : "Ovozli rejim · kamera o'chirilgan"}
                </span>
              </div>
            )}
            <div className="absolute left-2.5 top-2.5 flex gap-1.5">
              <span className="pill" style={{ background: "rgba(0,0,0,.5)", color: "#fff", fontSize: 9.5 }}>
                {sharing ? "Ekran ulashilmoqda" : "Sizning oqimingiz"}
              </span>
              {!micOn ? <span className="pill" style={{ background: "rgba(220,38,38,.8)", color: "#fff", fontSize: 9.5 }}><MicOff size={10} /> Ovoz o&apos;chirilgan</span> : null}
            </div>
            <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-lg px-2 py-1" style={{ background: "rgba(0,0,0,.55)", fontSize: 10 }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: cameraReady ? "#2ecc71" : "#ff9b9b" }} />
              {cameraReady ? "Kamera ulangan" : "Kamera yo'q"}
            </div>
          </div>

          {mediaError ? (
            <div className="mx-auto mt-2 max-w-3xl rounded-xl px-3 py-2" style={{ background: "rgba(220,38,38,.18)", color: "#ffc9c9", fontSize: 11.5, border: "1px solid rgba(220,38,38,.3)" }}>
              {mediaError}
            </div>
          ) : null}
        </div>

        {others.length > 0 ? (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {others.slice(0, 4).map((person) => (
              <div key={person.userId} className="flex items-center gap-2 rounded-xl px-2.5 py-1.5" style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.08)" }}>
                <Avatar emoji={person.emoji} color={person.avatarColor} size={26} online={person.status === "qoshildi"} label={person.name} />
                <span style={{ fontSize: 11.5 }}>{person.name}</span>
                <span style={{ fontSize: 9.5, color: "rgba(255,255,255,.5)" }}>{person.status === "qoshildi" ? "qo'shildi" : "taklif qilindi"}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="sticky bottom-0 border-t border-white/10 px-4 py-3" style={{ background: "rgba(6,10,16,.85)", backdropFilter: "blur(16px)" }}>
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-2">
          <button type="button" className="icon-btn" onClick={toggleMic} aria-label="Mikrofon" style={{ background: micOn ? "rgba(255,255,255,.08)" : "rgba(220,38,38,.8)", color: "#fff", width: 46, height: 46, borderRadius: 15 }}>
            {micOn ? <Mic size={20} /> : <MicOff size={20} />}
          </button>
          <button type="button" className="icon-btn" onClick={toggleCamera} aria-label="Kamera" style={{ background: cameraOn ? "rgba(255,255,255,.08)" : "rgba(220,38,38,.8)", color: "#fff", width: 46, height: 46, borderRadius: 15 }}>
            {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
          </button>
          <button type="button" className="icon-btn" onClick={() => void shareScreen()} aria-label="Ekran" style={{ background: sharing ? "rgba(59,155,255,.4)" : "rgba(255,255,255,.08)", color: "#fff", width: 46, height: 46, borderRadius: 15 }}>
            <MonitorUp size={20} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setSpeakerOn((value) => !value)} aria-label="Dinamik" style={{ background: "rgba(255,255,255,.08)", color: "#fff", width: 46, height: 46, borderRadius: 15 }}>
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
          <span className="flex items-center gap-1"><MonitorUp size={10} /> Ekran</span>
          <span>·</span>
          <span>{self ? "Siz suhbatdasiz" : "Qo'shilish kutilmoqda"}</span>
          <span>·</span>
          <span>Demo rejim: WebRTC signalizatsiyasi uchun README&apos;ga qarang</span>
        </div>
      </div>
    </div>
  );
}

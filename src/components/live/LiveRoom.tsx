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

  const videoRef = useRef<HTMLVideoElement>(null);
  const pipRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isHost = host.id === me.id;
  const isLive = stream.status === "jonli";
  const hlsUrl = process.env.NEXT_PUBLIC_LIVE_HLS_URL;

  const startCamera = useCallback(async () => {
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: true });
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
    return () => {
      clearTimeout(kickoff);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [isHost, joined, startCamera]);

  useEffect(() => {
    if (!isLive) return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - stream.startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [isLive, stream.startedAt]);

  useEffect(() => {
    if (!chat) return;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/chat/${chat.id}/xabarlar`, { cache: "no-store" });
        if (!response.ok) return;
        const json = (await response.json()) as { messages: MessageView[] };
        setMessages(json.messages);
      } catch {
        /* tarmoq */
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [chat]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (cameraReady && pipRef.current && streamRef.current) {
      pipRef.current.srcObject = streamRef.current;
      void pipRef.current.play().catch(() => undefined);
    }
  }, [cameraReady, chatOpen]);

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
      setShareOn(true);
      display.getVideoTracks()[0].onended = () => setShareOn(false);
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
            {hlsUrl && !isHost ? (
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

            {!isHost && joined ? (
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
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.65)" }}>Kamerangizni yoqib efirga qo&apos;shilasiz</div>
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
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: cameraReady ? "#2ecc71" : "#ff9b9b" }} />
              {cameraReady ? "Kamera ulangan" : "Kamera ulanmagan"}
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
                            <img src={message.mediaUrl} alt="" className="mt-1 max-h-32 rounded-lg object-cover" />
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
          <Info size={11} /> Demo rejim: efir oqimi lokal qurilmada ko&apos;rsatiladi. Ishlab chiqarishda Cloudflare Stream yoki WebRTC SFU ulang.
          <Link href="/jonli" style={{ color: "var(--accent)" }}>Batafsil</Link>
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

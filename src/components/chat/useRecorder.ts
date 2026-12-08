"use client";

/**
 * TASK 4: useRecorder — MediaRecorder (ovozli / dumaloq video) + media yuklash.
 * Holat bu hook'da; ro'yxat komponentlari bu holatga bog'lanmaydi
 * (yozib olish paytida chat ro'yxati qayta render BO'LMAYDI).
 */
import { useCallback, useRef, useState } from "react";
import { api } from "@/lib/client";

type SendFn = (text: string, extra: Partial<{ kind: string; mediaUrl: string }>) => Promise<void>;
type ToastFn = (text: string, kind?: "ok" | "err" | "info") => void;

/** TASK 10 (perf): 1MB dan katta fayl Worker POST fallback'iga KIRMAYDI. */
async function uploadFile(file: File): Promise<string> {
  const ct = file.type || "application/octet-stream";
  const p = await api<{ url: string; publicUrl: string }>(`/api/media?presign=1&ct=${encodeURIComponent(ct)}&name=${encodeURIComponent(file.name)}`);
  const res = await fetch(p.url, { method: "PUT", body: file, headers: { "Content-Type": ct } });
  if (!res.ok) throw new Error("Fayl yuklanmadi");
  return p.publicUrl;
}

export function useRecorder(send: SendFn, toast: ToastFn) {
  const [voiceMode, setVoiceMode] = useState<null | "voice" | "circle">(null);
  const [recSec, setRecSec] = useState(0);
  const [uploading, setUploading] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const recChunks = useRef<Blob[]>([]);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const upload = useCallback((f: File) => uploadFile(f), []);

  const stopRec = useCallback((sendIt: boolean) => {
    const mr = recRef.current;
    if (!mr) return;
    (mr as unknown as { _sendIt?: boolean })._sendIt = sendIt;
    if (mr.state !== "inactive") mr.stop();
    if (recTimer.current) clearInterval(recTimer.current);
    recTimer.current = null;
  }, []);

  const startRec = useCallback(async (kind: "voice" | "circle") => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === "circle" ? { width: 480, height: 480, facingMode: "user" } : false });
      const mr = new MediaRecorder(stream);
      recChunks.current = [];
      mr.ondataavailable = (e) => { if (e.data.size) recChunks.current.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const wasSend = (mr as unknown as { _sendIt?: boolean })._sendIt;
        setVoiceMode(null);
        setRecSec(0);
        if (!wasSend || !recChunks.current.length) return;
        const type = kind === "voice" ? "audio/webm" : "video/webm";
        const blob = new Blob(recChunks.current, { type });
        const ext = "webm";
        setUploading(true);
        try {
          const url = await upload(new File([blob], `${kind}-${Date.now()}.${ext}`, { type }));
          await send("", { kind, mediaUrl: url });
        } catch (e) {
          toast((e as Error).message || "Yuklashda xatolik", "err");
        } finally {
          setUploading(false);
        }
      };
      recRef.current = mr;
      mr.start();
      setVoiceMode(kind);
      setRecSec(0);
      recTimer.current = setInterval(() => setRecSec((s) => s + 1), 1000);
    } catch {
      toast("Mikrofon/kameraga ruxsat berilmadi", "err");
    }
  }, [send, toast, upload]);

  const pickFile = useCallback(async (f: File | undefined, kind: "image" | "file") => {
    if (!f) return;
    setUploading(true);
    try {
      const url = await upload(f);
      await send("", kind === "image" ? { kind: "image", mediaUrl: url } : { kind: "file", mediaUrl: url });
    } catch (e) {
      toast((e as Error).message || "Yuklashda xatolik", "err");
    } finally {
      setUploading(false);
    }
  }, [send, toast, upload]);

  return { voiceMode, recSec, uploading, startRec, stopRec, pickFile };
}

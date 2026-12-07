"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, useApp } from "@/components/providers";
import { api, formatCount } from "@/lib/client";
import { LivePanel } from "@/components/ChannelExtras";
import { Hash, Plus, Users, Globe, Lock, Check, Radio, Send, ChevronRight, X } from "lucide-react";
import type { ChatDTO, MessageDTO } from "@/lib/types";

/* ---------------------------------------------------------------- */
/*  YANGI DIZAYN — Kanallar tab (maket)                              */
/*  Real: /api/chats (kanal/guruh), /api/chats/discover,             */
/*  PUT /api/chats/:id (join/leave), /api/chats/:id/messages,        */
/*  LivePanel (real WebRTC jonli efir)                               */
/* ---------------------------------------------------------------- */

type Disc = { id: string; type: string; title: string; about: string | null; avatarUrl: string | null; membersCount: number; joined: boolean };

export function ChannelsClient() {
  const router = useRouter();
  const { user, toast } = useApp();

  const [myChats, setMyChats] = useState<ChatDTO[]>([]);
  const [disc, setDisc] = useState<Disc[]>([]);
  const [dq, setDq] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [draft, setDraft] = useState("");
  const [modal, setModal] = useState<null | "Kanal" | "Guruh">(null);
  const [chName, setChName] = useState("");
  const [chDesc, setChDesc] = useState("");
  const [chPrivacy, setChPrivacy] = useState("Ommaviy");
  const [busy, setBusy] = useState(false);
  const [showLive, setShowLive] = useState(false);

  const loadChats = useCallback(async () => {
    try {
      const r = await api<{ chats: ChatDTO[] }>("/api/chats?limit=200");
      setMyChats((r.chats ?? []).filter((c) => c.type === "channel" || c.type === "group"));
    } catch { /* jim */ }
  }, []);

  const loadDisc = useCallback(async () => {
    try {
      const r = await api<{ channels: Disc[]; groups: Disc[] }>(`/api/chats/discover?q=${encodeURIComponent(dq)}`);
      setDisc([...(r.channels ?? []), ...(r.groups ?? [])]);
    } catch { /* jim */ }
  }, [dq]);

  useEffect(() => { void loadChats(); }, [loadChats]);
  useEffect(() => { const t = setTimeout(() => void loadDisc(), 250); return () => clearTimeout(t); }, [loadDisc]);

  /* kanal xabarlari (kanal posti = chat xabari) */
  const loadMsgs = useCallback(async (chatId: string) => {
    try {
      const r = await api<{ messages: MessageDTO[] }>(`/api/chats/${chatId}/messages?limit=30`);
      setMessages(r.messages ?? []);
    } catch { setMessages([]); }
  }, []);

  useEffect(() => {
    if (!selected) return;
    void loadMsgs(selected);
    const t = setInterval(() => { if (document.visibilityState === "visible") void loadMsgs(selected); }, 5000);
    return () => clearInterval(t);
  }, [selected, loadMsgs]);

  const current = useMemo(() => myChats.find((c) => c.id === selected) ?? null, [myChats, selected]);
  const discJoined = useMemo(() => new Set([...myChats.map((c) => c.id), ...disc.filter((d) => d.joined).map((d) => d.id)]), [myChats, disc]);

  async function create() {
    if (!chName.trim()) { toast("Kanal / guruh nomini yozing", "err"); return; }
    setBusy(true);
    try {
      const r = await api<{ id: string }>("/api/chats", {
        method: "POST",
        body: { type: modal === "Kanal" ? "channel" : "group", title: chName, about: chDesc || undefined, isPublic: chPrivacy === "Ommaviy" },
      });
      toast(`${modal} yaratildi`, "ok");
      setModal(null); setChName(""); setChDesc("");
      await loadChats();
      setSelected(r.id);
    } catch (e) {
      toast((e as Error).message || "Yaratilmadi", "err");
    } finally { setBusy(false); }
  }

  async function toggleJoin(d: Disc) {
    try {
      await api(`/api/chats/${d.id}`, { method: "PUT", body: { action: discJoined.has(d.id) ? "leave" : "join" } });
      toast(discJoined.has(d.id) ? "Chiqdingiz" : `«${d.title}» ga obuna bo'ldingiz`, "ok");
      await loadChats();
      void loadDisc();
      if (!discJoined.has(d.id)) setSelected(d.id);
    } catch (e) {
      toast((e as Error).message || "Bajarilmadi", "err");
    }
  }

  async function post() {
    if (!selected || !draft.trim()) return;
    const text = draft.trim();
    setDraft("");
    try {
      await api(`/api/chats/${selected}/messages`, { method: "POST", body: { text, clientMessageId: `ch-${Date.now()}` } });
      await loadMsgs(selected);
    } catch (e) {
      toast((e as Error).message || "Yuborilmadi", "err");
    }
  }

  async function reactMsg(m: MessageDTO, emoji: string) {
    setMessages((prev) => prev.map((x) => {
      if (x.id !== m.id) return x;
      const had = x.reactions.find((r) => r.mine && r.emoji === emoji);
      let reactions = x.reactions.map((r) => ({ ...r }));
      if (had) reactions = reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r)).filter((r) => r.count > 0);
      else {
        const ex = reactions.find((r) => r.emoji === emoji);
        if (ex) { ex.count += 1; ex.mine = true; } else reactions.push({ emoji, count: 1, mine: true });
      }
      return { ...x, reactions };
    }));
    try { await api(`/api/messages/${m.id}`, { method: "PATCH", body: { emoji } }); } catch { /* jim */ }
  }

  const canPost = Boolean(current); // a'zo bo'lsa post yozadi

  return (
    <section className="min-w-0 px-2 pb-4 pt-2 sm:px-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        {/* Chap: yaratish + mening kanallarim + kashf */}
        <div className="min-w-0 rounded-[28px] bg-surface p-4 shadow-sm" style={{ border: "1px solid var(--border)" }}>
          <div className="flex gap-2">
            <button onClick={() => setModal("Kanal")} className="grad flex flex-1 items-center justify-center gap-1 rounded-2xl py-3 text-sm font-bold text-white"><Plus size={17} />Kanal ochish</button>
            <button onClick={() => setModal("Guruh")} className="flex flex-1 items-center justify-center gap-1 rounded-2xl py-3 text-sm font-bold" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}><Users size={17} />Guruh ochish</button>
          </div>

          <p className="mt-4 px-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--text-3)" }}>Mening kanal va guruhlarim</p>
          <div className="mt-2 space-y-2">
            {myChats.length === 0 && <p className="px-1 py-2 text-sm" style={{ color: "var(--text-3)" }}>Hali kanal/guruh yo&apos;q — yuqoridan oching yoki pastdan obuna bo&apos;ling.</p>}
            {myChats.map((c) => {
              const on = selected === c.id;
              return (
                <button key={c.id} onClick={() => setSelected(c.id)} className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors ${on ? "ring-1" : "hover:bg-surface-2"}`} style={on ? { background: "var(--brand-soft)", boxShadow: "0 0 0 1px var(--brand-soft)" } : undefined}>
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white" style={{ background: "var(--grad)" }}><Hash size={22} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold" style={{ color: "var(--text)" }}>{c.title}</span>
                    <span className="text-xs" style={{ color: "var(--text-3)" }}>{formatCount(c.membersCount)} a&apos;zo • {c.isPublic ? "Ommaviy" : "Maxfiy"}</span>
                  </span>
                  <ChevronRight size={16} style={{ color: "var(--text-3)" }} />
                </button>
              );
            })}
          </div>

          <p className="mt-5 px-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--text-3)" }}>Kashf etish — obuna bo&apos;lish</p>
          <div className="mt-2 flex items-center gap-2 rounded-2xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
            <input value={dq} onChange={(e) => setDq(e.target.value)} placeholder="Kanal/guruh qidirish…" className="w-full bg-transparent text-sm outline-none" style={{ color: "var(--text)" }} />
          </div>
          <div className="mt-2 space-y-2">
            {disc.filter((d) => !discJoined.has(d.id)).slice(0, 10).map((d) => (
              <div key={d.id} className="flex items-center gap-2.5 rounded-2xl p-2.5" style={{ background: "var(--surface-2)" }}>
                <Avatar name={d.title} src={d.avatarUrl} size={38} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold" style={{ color: "var(--text)" }}>{d.title}</p>
                  <p className="truncate text-xs" style={{ color: "var(--text-3)" }}>{d.type === "channel" ? "Kanal" : "Guruh"} • {formatCount(d.membersCount)} a&apos;zo</p>
                </div>
                <button onClick={() => void toggleJoin(d)} className="grad rounded-full px-3.5 py-1.5 text-xs font-bold text-white">Obuna</button>
              </div>
            ))}
            {disc.filter((d) => discJoined.has(d.id)).slice(0, 5).map((d) => (
              <div key={d.id} className="flex items-center gap-2.5 rounded-2xl p-2.5 opacity-80" style={{ background: "var(--surface-2)" }}>
                <Avatar name={d.title} src={d.avatarUrl} size={38} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold" style={{ color: "var(--text)" }}>{d.title}</p>
                  <p className="text-xs" style={{ color: "var(--text-3)" }}>{formatCount(d.membersCount)} a&apos;zo</p>
                </div>
                <Check size={18} className="text-emerald-500" />
              </div>
            ))}
            {disc.length === 0 && <p className="px-1 py-2 text-sm" style={{ color: "var(--text-3)" }}>Ochiq kanallar topilmadi</p>}
          </div>
        </div>

        {/* O'ng: tanlangan kanal */}
        {current ? (
          <div className="min-w-0 rounded-[28px] bg-surface p-5 shadow-sm" style={{ border: "1px solid var(--border)" }}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex gap-4">
                <span className="grid h-16 w-16 place-items-center rounded-3xl text-white" style={{ background: "var(--grad)" }}><Hash size={32} /></span>
                <div>
                  <h2 className="text-2xl font-extrabold" style={{ color: "var(--text)" }}>{current.title}</h2>
                  <p className="mt-1 text-sm" style={{ color: "var(--text-3)" }}>{formatCount(current.membersCount)} a&apos;zo • {current.isPublic ? "Ommaviy" : "Maxfiy"}</p>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed" style={{ color: "var(--text-2)" }}>{current.about ?? "Tavsif yo'q"}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    try {
                      await api(`/api/chats/${current.id}`, { method: "PUT", body: { action: "leave" } });
                      toast("Kanaldan chiqdingiz", "ok");
                      setSelected(null);
                      await loadChats();
                    } catch (e) { toast((e as Error).message || "Bajarilmadi", "err"); }
                  }}
                  className="rounded-full px-4 py-2.5 text-sm font-bold transition-colors hover:bg-surface-2"
                  style={{ background: "var(--surface-2)", color: "var(--text)" }}
                >
                  Obunani bekor qilish
                </button>
                <button onClick={() => setShowLive((v) => !v)} className="flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold text-white" style={{ background: "var(--live-red)" }}>
                  <Radio size={16} />{showLive ? "Efir panelini yopish" : "Jonli efir"}
                </button>
              </div>
            </div>

            {showLive && (
              <div className="mt-4 rounded-3xl p-4" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                <LivePanel chatId={current.id} onClosed={() => setShowLive(false)} />
              </div>
            )}

            <div className="mt-6 space-y-3">
              {/* Kanal posti (welcome) — faqat bo'sh kanal uchun */}
              {messages.length === 0 && (
                <div className="rounded-2xl p-4" style={{ background: "var(--grad-soft)" }}>
                  <div className="flex items-center gap-2 text-sm font-bold" style={{ color: "var(--text)" }}><Hash size={16} style={{ color: "var(--brand)" }} />Xush kelibsiz!</div>
                  <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-2)" }}>Bu kanalda eng muhim yangiliklar va e&apos;lonlar chiqadi. A&apos;zolarga xabar yuboring.</p>
                </div>
              )}

              {/* Kanal xabarlari (real) */}
              {messages.map((m) => {
                const mine = m.senderId === user?.id;
                return (
                  <div key={m.id} className="rounded-2xl p-4" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                    <div className="flex items-center gap-2 text-xs">
                      <Avatar name={m.sender?.name ?? "?"} src={m.sender?.avatarUrl} size={26} />
                      <b style={{ color: "var(--text)" }}>{m.sender?.name}</b>
                      <span style={{ color: "var(--text-3)" }}>• {new Date(m.createdAt).toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" })}</span>
                      {m.blockHash && <span className="ml-auto text-[10px] font-bold" style={{ color: "var(--brand)" }}>🔒 muhrlangan</span>}
                    </div>
                    {m.kind === "image" && m.mediaUrl && <img src={m.mediaUrl} alt="" className="mt-2 max-h-72 rounded-xl object-cover" />}
                    {m.kind === "video" && m.mediaUrl && <video src={m.mediaUrl} controls className="mt-2 max-h-72 w-full rounded-xl" />}
                    {m.body && <p className="mt-2 text-sm leading-relaxed [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>{m.body}</p>}
                    <div className="mt-2 flex items-center gap-2">
                      {["❤️", "🔥", "👍"].map((e) => (
                        <button key={e} onClick={() => void reactMsg(m, e)} className={`rounded-full px-2.5 py-1 text-sm transition-colors ${m.reactions.find((r) => r.mine && r.emoji === e) ? "grad text-white" : "hover:bg-surface"}`} style={m.reactions.find((r) => r.mine && r.emoji === e) ? undefined : { background: "var(--surface)", color: "var(--text)" }}>{e}{m.reactions.find((r) => r.emoji === e) ? ` ${m.reactions.find((r) => r.emoji === e)!.count}` : ""}</button>
                      ))}
                      <span className="ml-auto flex items-center gap-1 text-xs" style={{ color: "var(--text-3)" }}>👁 {m.views}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Post yozish (a'zo) */}
            {canPost && (
              <div className="mt-5 flex gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void post(); }}
                  placeholder="Kanalga post yozing…"
                  className="flex-1 rounded-2xl px-4 py-3 text-sm outline-none"
                  style={{ background: "var(--surface-2)", color: "var(--text)" }}
                />
                <button onClick={() => void post()} className="grad grid h-11 w-11 place-items-center rounded-full text-white" aria-label="Yuborish"><Send size={17} /></button>
              </div>
            )}
          </div>
        ) : (
          <div className="hidden min-h-[500px] flex-col items-center justify-center gap-3 rounded-[28px] bg-surface p-8 text-center shadow-sm lg:flex" style={{ border: "1px solid var(--border)" }}>
            <span className="grad grid h-16 w-16 place-items-center rounded-3xl text-white"><Hash size={30} /></span>
            <p className="text-lg font-extrabold" style={{ color: "var(--text)" }}>Kanal yoki guruh tanlang</p>
            <p className="max-w-sm text-sm" style={{ color: "var(--text-3)" }}>Chapdagi ro&apos;yxatdan tanlang, yangisini oching yoki ochiq kanallarga obuna bo&apos;ling. Kanallarda jonli efir boshlash mumkin.</p>
          </div>
        )}
      </div>

      {/* Yaratish modali (maket) */}
      {modal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 pb-6 pt-4 backdrop-blur-sm">
          <div className="mx-auto flex min-h-full w-full max-w-md items-center justify-center px-4">
            <div className="w-full rounded-[28px] bg-surface p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-extrabold" style={{ color: "var(--text)" }}>{modal} ochish</h2>
                <button aria-label="Yopish" onClick={() => setModal(null)} style={{ color: "var(--text-2)" }}><X /></button>
              </div>
              <label className="mt-4 block text-sm font-bold" style={{ color: "var(--text)" }}>Nom</label>
              <input value={chName} onChange={(e) => setChName(e.target.value)} placeholder={modal === "Kanal" ? "Masalan, 50 gram yangiliklari" : "Masalan, Dizayn guruhi"} className="mt-1 w-full rounded-2xl px-4 py-3 outline-none" style={{ background: "var(--surface-2)", color: "var(--text)" }} />
              <label className="mt-3 block text-sm font-bold" style={{ color: "var(--text)" }}>Tavsif</label>
              <textarea value={chDesc} onChange={(e) => setChDesc(e.target.value)} placeholder="Jamoa haqida qisqacha yozing…" rows={3} className="mt-1 w-full resize-none rounded-2xl px-4 py-3 outline-none" style={{ background: "var(--surface-2)", color: "var(--text)" }} />
              <label className="mt-3 block text-sm font-bold" style={{ color: "var(--text)" }}>Maxfiylik</label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {["Ommaviy", "Maxfiy"].map((p) => (
                  <button key={p} onClick={() => setChPrivacy(p)} className={`flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold transition-colors ${chPrivacy === p ? "grad text-white" : ""}`} style={chPrivacy === p ? undefined : { background: "var(--surface-2)", color: "var(--text)" }}>
                    {p === "Ommaviy" ? <Globe size={16} /> : <Lock size={16} />}{p}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-xs" style={{ color: "var(--text-3)" }}>{modal === "Kanal" ? "Kanal — faqat adminlar post yozadi, hammasi o'qiydi." : "Guruh — hammam yozadi, suhbat bo'ladi."}</p>
              <button onClick={() => void create()} disabled={busy} className="grad mt-4 w-full rounded-2xl py-3.5 font-bold text-white disabled:opacity-60">Yaratish</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

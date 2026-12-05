"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { api, timeAgo } from "@/lib/client";
import { useCall } from "@/components/CallEngine";
import type { UserLite } from "@/lib/types";

export type ContactRow = {
  id: string;
  phone: string;
  phonePretty: string;
  name: string | null;
  source: string;
  createdAt: string;
  user: (UserLite & { isFollowing?: boolean }) | null;
};

type NavContacts = Navigator & { contacts?: { select: (opts: unknown) => Promise<{ tel?: string[]; name?: string }[]> } };

export function ContactsClient({ initial }: { initial: { contacts: ContactRow[]; total: number; matched: number; invited: number } }) {
  const router = useRouter();
  const { user, toast } = useApp();
  const callEngine = useCall();
  const [rows, setRows] = useState<ContactRow[]>(initial.contacts);
  const [counts, setCounts] = useState({ total: initial.total, matched: initial.matched, invited: initial.invited });
  const [tab, setTab] = useState<"matched" | "all" | "invited">("matched");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [inviteFor, setInviteFor] = useState<ContactRow | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api<{ contacts: ContactRow[]; total: number; matched: number; invited: number }>("/api/contacts");
      setRows(res.contacts);
      setCounts({ total: res.total, matched: res.matched, invited: res.invited });
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function upload(source: string) {
    if (!text.trim()) return toast("Raqamlarni kiriting yoki fayl tanlang", "err");
    setBusy(true);
    try {
      const res = await api<{ submitted: number; added: number; matched: number }>("/api/contacts", {
        method: "POST",
        body: { text, source },
      });
      toast(`${res.submitted} ta kontakt yuborildi · ${res.added} qo'shildi · ${res.matched} ta dasturda bor`, "ok");
      setText("");
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Yuklanmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function pickFromDevice() {
    const nav = navigator as NavContacts;
    if (!nav.contacts) {
      toast("Bu brauzer kontaktlarni o'qiy olmaydi — ro'yxatni qo'lda kiriting yoki fayl yuklang", "err");
      return;
    }
    try {
      const picked = await nav.contacts.select({ multiple: true, properties: ["tel", "name"] });
      const lines = picked
        .filter((p) => p.tel && p.tel.length)
        .map((p) => `${p.name ?? ""},${(p.tel ?? []).join(" ")}`)
        .join("\n");
      if (!lines) return toast("Kontakt tanlanmadi", "err");
      setText(lines);
      setBusy(true);
      const res = await api<{ submitted: number; added: number; matched: number }>("/api/contacts", {
        method: "POST",
        body: { text: lines, source: "device" },
      });
      toast(`Qurilmadan ${res.submitted} ta kontakt · ${res.matched} ta dasturda bor`, "ok");
      setText("");
      await load();
    } catch {
      toast("Kontaktlarga ruxsat berilmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setText(content);
    const source = file.name.toLowerCase().endsWith(".vcf") ? "vcard" : "csv";
    setBusy(true);
    try {
      const res = await api<{ submitted: number; added: number; matched: number }>("/api/contacts", {
        method: "POST",
        body: { text: content, source },
      });
      toast(`${file.name}: ${res.submitted} ta kontakt · ${res.matched} ta dasturda bor`, "ok");
      setText("");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Fayl o'qilmadi", "err");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  async function openChat(c: ContactRow) {
    if (!c.user) return;
    try {
      const res = await api<{ id: string }>("/api/chats", { method: "POST", body: { type: "direct", peerId: c.user.id } });
      router.push(`/app/chats?c=${res.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Chat ochilmadi", "err");
    }
  }

  function call(c: ContactRow, kind: "audio" | "video") {
    if (!c.user) return;
    void callEngine.start({ id: c.user.id, name: c.user.name, avatarUrl: c.user.avatarUrl, username: c.user.username }, kind);
  }

  async function remove(c: ContactRow) {
    await api("/api/contacts", { method: "DELETE", body: { id: c.id } }).catch(() => undefined);
    setRows((r) => r.filter((x) => x.id !== c.id));
    toast("Kontakt o'chirildi", "ok");
  }

  const list = useMemo(() => {
    let l = rows;
    if (tab === "matched") l = rows.filter((r) => r.user);
    if (tab === "invited") l = rows.filter((r) => !r.user);
    const q = search.trim().toLowerCase();
    if (q) l = l.filter((r) => (r.name ?? "").toLowerCase().includes(q) || r.phone.includes(q.replace(/\s/g, "")));
    return l;
  }, [rows, tab, search]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 lg:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Kontaktlar</h1>
          <p className="mt-1 text-[13px]" style={{ color: "var(--text-dim)" }}>
            Telefon kitobingizni yuklang — dasturda ro'yxatdan o'tganlar avtomatik topiladi, darhol yozish va qo'ng'iroq qilish mumkin.
          </p>
        </div>
        <Link href="/app/people" className="btn !py-2 text-[12px]">
          <Icon name="search" size={15} /> Telefon bo'yicha qidirish
        </Link>
      </header>

      <div className="mb-4 grid grid-cols-3 gap-3">
        {[
          ["Jami kontakt", counts.total],
          ["Dasturda bor", counts.matched],
          ["Taklif qilish", counts.invited],
        ].map(([k, v]) => (
          <div key={String(k)} className="card px-4 py-3">
            <p className="text-[10px] uppercase tracking-[0.09em]" style={{ color: "var(--text-mute)" }}>{k}</p>
            <p className="font-display text-xl font-bold tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      <div className="card mb-5 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p className="text-[13px] font-bold">Kontaktlarni yuklash</p>
          <button onClick={pickFromDevice} className="btn btn-primary ml-auto !py-1.5 text-[12px]">
            <Icon name="phone" size={14} /> Qurilmadan olish
          </button>
          <label className="btn !py-1.5 text-[12px]">
            <Icon name="clip" size={14} /> Fayl (CSV / VCF / TXT)
            <input type="file" accept=".csv,.vcf,.txt,text/csv,text/vcard,text/plain" className="hidden" onChange={onFile} />
          </label>
        </div>
        <textarea
          className="input min-h-[92px] resize-y font-mono text-[12px]"
          placeholder={"Har qatorda bitta kontakt:\nAziza Karimova, +998901234567\n+998 91 765 43 21\nBEGIN:VCARD\nFN:Jasur Yo'ldoshev\nTEL:+998931112233\nEND:VCARD"}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-[11px]" style={{ color: "var(--text-mute)" }}>
            Raqamlar avtomatik +998 formatiga keltiriladi. Faqat raqam va ism saqlanadi.
          </p>
          <button onClick={() => upload("manual")} disabled={busy || !text.trim()} className="btn btn-primary ml-auto !py-1.5 text-[12px]">
            <Icon name="plus" size={14} /> Yuklash va solishtirish
          </button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {([["matched", "Dasturda bor"], ["all", "Barchasi"], ["invited", "Dasturda yo'q"]] as const).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className="rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition-colors"
            style={tab === k ? { background: "var(--accent)", color: "var(--accent-ink)" } : { background: "var(--surface-2)", color: "var(--text-dim)" }}
          >
            {label}
            <span className="ml-1.5 text-[10px] opacity-75">
              {k === "matched" ? counts.matched : k === "all" ? counts.total : counts.invited}
            </span>
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-mute)" }} />
          <input className="input !pl-9 !py-2 text-[12.5px]" placeholder="Ism yoki raqam bo'yicha" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="space-y-2">
        {list.map((c) => (
          <article key={c.id} className="card flex flex-wrap items-center gap-3 p-3">
            {c.user ? (
              <Avatar name={c.user.name} src={c.user.avatarUrl} size={46} status={c.user.status} verified={c.user.verified} onClick={() => router.push(`/app/u/${c.user!.username}`)} />
            ) : (
              <span className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-mute)" }}>
                <Icon name="phone" size={18} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 truncate text-[14px] font-bold">
                {c.user ? c.user.name : c.name ?? "Noma'lum kontakt"}
                {c.user?.premium && <Icon name="sparkle" size={12} style={{ color: "#ffb020" }} />}
              </p>
              <p className="truncate text-[11.5px] font-mono" style={{ color: "var(--text-mute)" }}>
                {c.phonePretty}
                {c.user ? ` · @${c.user.username}` : ` · ${c.source}`}
              </p>
              {c.name && c.user && c.name !== c.user.name && (
                <p className="truncate text-[10.5px]" style={{ color: "var(--text-dim)" }}>kontaktda: {c.name}</p>
              )}
            </div>

            {c.user ? (
              <div className="flex gap-1.5">
                <button onClick={() => openChat(c)} className="btn btn-primary !px-3 !py-2 text-[12px]" title="Xabar yozish">
                  <Icon name="chat" size={15} />
                </button>
                <button onClick={() => call(c, "audio")} className="btn !px-3 !py-2" title="Ovozli qo'ng'iroq">
                  <Icon name="phone" size={15} />
                </button>
                <button onClick={() => call(c, "video")} className="btn !px-3 !py-2" title="Video qo'ng'iroq">
                  <Icon name="video" size={15} />
                </button>
              </div>
            ) : (
              <button onClick={() => setInviteFor(c)} className="btn !px-3 !py-2 text-[12px]">
                <Icon name="send" size={14} /> Taklif qilish
              </button>
            )}
            <button onClick={() => remove(c)} className="btn btn-ghost !px-2" title="O'chirish">
              <Icon name="trash" size={15} style={{ color: "var(--text-mute)" }} />
            </button>
          </article>
        ))}

        {list.length === 0 && (
          <div className="card p-12 text-center">
            <p className="text-sm font-bold">
              {tab === "matched" ? "Hozircha kontaktlaringizdan hech kim dasturda yo'q" : tab === "invited" ? "Barcha kontaktlaringiz dasturda bor 🎉" : "Kontaktlar bo'sh"}
            </p>
            <p className="mt-1 text-[12px]" style={{ color: "var(--text-dim)" }}>
              Yuqoridan telefon kitobingizni yuklang yoki <Link href="/app/people" className="font-semibold" style={{ color: "var(--accent)" }}>qidiruvdan</Link> raqam bo'yicha toping.
            </p>
          </div>
        )}
      </div>

      <Modal open={Boolean(inviteFor)} onClose={() => setInviteFor(null)} title="Taklif yuborish">
        {inviteFor && (
          <div className="space-y-3">
            <p className="text-[13px]" style={{ color: "var(--text-dim)" }}>
              <b style={{ color: "var(--text)" }}>{inviteFor.name ?? inviteFor.phonePretty}</b> hali 50gram'da yo'q. Quyidagi xabarni SMS yoki boshqa messenger orqali yuboring:
            </p>
            <textarea
              readOnly
              className="input min-h-[110px] resize-none text-[12.5px]"
              defaultValue={`Salom! 50gram messenjerini o'rnat — chat, feed, shorts va barqaror video qo'ng'iroqlar bitta ilovada. Men seni ${inviteFor.phonePretty} raqami bilan qidirdim. ${typeof window !== "undefined" ? window.location.origin : ""}`}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setInviteFor(null)} className="btn">Yopish</button>
              <button
                onClick={async () => {
                  const msg = `Salom! 50gram messenjerini o'rnat — chat, feed, shorts va barqaror video qo'ng'iroqlar bitta ilovada.`;
                  try {
                    await navigator.clipboard.writeText(msg);
                    toast("Taklif matni nusxalandi", "ok");
                  } catch {
                    toast("Nusxalash imkoni yo'q — matnni qo'lda belgilang", "err");
                  }
                  setInviteFor(null);
                }}
                className="btn btn-primary"
              >
                <Icon name="clip" size={15} /> Nusxalash
              </button>
            </div>
            <p className="text-[11px]" style={{ color: "var(--text-mute)" }}>Kontakt {timeAgo(inviteFor.createdAt)} qo'shilgan · manba: {inviteFor.source}</p>
          </div>
        )}
      </Modal>

      <p className="mt-5 text-center text-[11px]" style={{ color: "var(--text-mute)" }}>
        {user?.name ? `${user.name}, ` : ""}kontaktlar faqat sizga ko'rinadi va istalgan vaqtda o'chiriladi.
      </p>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal, useApp } from "@/components/providers";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ListItem } from "@/components/ui/ListItem";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { QrModal } from "@/components/ui/QrModal";
import { Icon, type IconName } from "@/components/icons";
import { api } from "@/lib/client";
import { makeT } from "@/i18n";

type Member = { userId: string; role: string; joinedAt: string | null; name: string | null; username: string | null; avatarUrl: string | null };
type ChatInfo = { id: string; type: string; title: string; avatarUrl: string | null; about: string | null; membersCount: number; isPublic?: boolean };

/*
 * TASK 13 — Boshqaruv: chat info → "Boshqaruv".
 * Asosiy (nom/rasm/tavsif/havola/QR) · A'zolar (qidiruv, rol, chiqarish) ·
 * Jonli efir (LivePanel) · Xavfli zona (o'chirish, tasdiq bilan).
 * Ruxsatlar/Taklif havolalari/Banlanganlar/Faollik jurnali — API yo'q (docs/ux/found-bugs.md).
 */
export function ManageClient({ chatId }: { chatId: string }) {
  const router = useRouter();
  const { user, toast, settings } = useApp();
  const T = useMemo(() => makeT(settings.language), [settings.language]);
  const [chat, setChat] = useState<ChatInfo | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({ title: "", about: "", avatarUrl: "" });
  const [dirty, setDirty] = useState(false);
  const [memberSheet, setMemberSheet] = useState<Member | null>(null);
  const [destroyOpen, setDestroyOpen] = useState(false);
  const [destroyWord, setDestroyWord] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, info] = await Promise.all([
        api<{ members: Member[]; isAdmin: boolean; isOwner: boolean }>(`/api/chats/${chatId}`, { method: "POST", body: { action: "members" } }),
        api<{ chats: ChatDTOLike[] }>("/api/chats"),
      ]);
      setMembers(list.members ?? []);
      setIsAdmin(list.isAdmin || list.isOwner);
      const c = (info.chats ?? []).find((x) => x.id === chatId);
      setChat(c ? { id: c.id, type: c.type, title: c.title, avatarUrl: c.avatarUrl, about: c.about, membersCount: c.membersCount, isPublic: c.isPublic } : null);
      setForm({ title: c?.title ?? "", about: c?.about ?? "", avatarUrl: c?.avatarUrl ?? "" });
    } catch {
      toast("Ma'lumot yuklanmadi", "err");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveBasics() {
    setBusy(true);
    try {
      await api(`/api/chats/${chatId}`, { method: "POST", body: { action: "update", title: form.title, about: form.about, avatarUrl: form.avatarUrl } });
      toast("Saqlandi", "ok");
      setDirty(false);
      void load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Saqlanmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function memberAction(userId: string, action: string) {
    setBusy(true);
    try {
      await api(`/api/chats/${chatId}`, { method: "POST", body: { action, userId } });
      toast(action === "kick" ? "Chiqarildi" : action === "promote" ? "Admin qilindi" : "Adminlik olindi", "ok");
      setMemberSheet(null);
      void load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Bajarilmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function destroy() {
    setBusy(true);
    try {
      await api(`/api/chats/${chatId}`, { method: "POST", body: { action: "destroy" } });
      toast("O'chirildi", "ok");
      router.push("/app/chats");
    } catch (e) {
      toast(e instanceof Error ? e.message : "O'chirilmadi", "err");
      setBusy(false);
    }
  }

  const visibleMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => (m.name ?? "").toLowerCase().includes(q) || (m.username ?? "").toLowerCase().includes(q));
  }, [members, search]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl px-3 py-6">
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-11 shimmer rounded-md bg-surface-2" aria-hidden="true" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl overflow-x-clip px-3 py-4 sm:px-4 sm:py-6">
      <div className="mb-4 flex items-center gap-2">
        <button onClick={() => router.push(`/app/chats?c=${chatId}`)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-2 hover:bg-bg-subtle" aria-label={T("chat.back")}>
          <Icon name="arrowLeft" size={22} />
        </button>
        <div className="min-w-0">
          <h1 className="truncate t-title">Boshqaruv</h1>
          {chat && <p className="truncate t-label text-text-2">{chat.title}</p>}
        </div>
      </div>

      {/* Asosiy */}
      <SectionHeader>Asosiy</SectionHeader>
      <div className="rounded-md border border-border bg-surface p-4">
        <div className="mb-3 flex items-center gap-4">
          <Avatar name={form.title || "?"} src={form.avatarUrl} size={56} />
          <Input
            containerClassName="min-w-0 flex-1"
            label="Nomi"
            value={form.title}
            onChange={(e) => { setForm({ ...form, title: e.target.value }); setDirty(true); }}
          />
        </div>
        <Input label="Rasm havolasi" value={form.avatarUrl} onChange={(e) => { setForm({ ...form, avatarUrl: e.target.value }); setDirty(true); }} placeholder="https://…" />
        <div className="mt-3">
          <label className="block">
            <span className="mb-1.5 block t-label font-medium text-text-2">Tavsif</span>
            <textarea
              className="min-h-[64px] w-full resize-none rounded-md border border-border bg-bg-subtle px-3 py-2 text-sm text-text outline-none focus:border-brand"
              value={form.about}
              onChange={(e) => { setForm({ ...form, about: e.target.value }); setDirty(true); }}
              maxLength={300}
            />
          </label>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const link = `https://50gram.uz/c/${chatId}`;
              navigator.clipboard?.writeText(link).then(() => toast(T("share.copied"), "ok"), () => undefined);
            }}
          >
            <Icon name="share" size={14} /> Umumiy havola
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setQrOpen(true)}>
            <Icon name="sparkle" size={14} /> QR kod
          </Button>
          {dirty && (
            <Button variant="primary" size="sm" className="ml-auto" onClick={saveBasics} disabled={busy || !isAdmin}>
              Saqlash
            </Button>
          )}
        </div>
        {!isAdmin && <p className="mt-2 t-micro text-text-3">Boshqarish uchun admin bo&apos;lish kerak.</p>}
      </div>

      {/* A'zolar */}
      <SectionHeader action={<span className="t-micro text-text-3">{members.length}</span>}>A&apos;zolar</SectionHeader>
      <div className="rounded-md border border-border bg-surface">
        <div className="p-2">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="A'zolarni qidirish" leading={<Icon name="search" size={15} />} />
        </div>
        {visibleMembers.map((m, i) => (
          <ListItem
            key={m.userId}
            className={i > 0 ? "border-t border-border" : ""}
            avatar={<Avatar name={m.name ?? "?"} src={m.avatarUrl} size={36} />}
            title={m.name ?? "Foydalanuvchi"}
            subtitle={`${m.role === "owner" ? "Egasi" : m.role === "admin" ? "Admin" : "A'zo"}${m.username ? ` · @${m.username}` : ""}`}
            trailing={m.role === "admin" || m.role === "owner" ? <Icon name="shield" size={14} className="text-brand" /> : undefined}
            onClick={() => setMemberSheet(m)}
          />
        ))}
        {visibleMembers.length === 0 && <p className="px-4 py-6 text-center t-label text-text-3">Topilmadi</p>}
      </div>

      {/* Ruxsatlar / Taklif havolalari / Banlanganlar / Faollik jurnali — API yo'q */}
      <SectionHeader>Ruxsatlar va havolalar</SectionHeader>
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        {(
          [
            { icon: "lock" as IconName, label: "Kim yoza oladi, sekin rejim, qo'shilishni tasdiqlash" },
            { icon: "share" as IconName, label: "Taklif havolalari (yaratish, muddat, limit)" },
            { icon: "shield" as IconName, label: "Banlanganlar" },
            { icon: "clock" as IconName, label: "Faollik jurnali" },
          ] as const
        ).map((r, i) => (
          <div key={r.label} className={`flex min-h-11 items-center gap-3 px-4 ${i > 0 ? "border-t border-border" : ""}`}>
            <Icon name={r.icon} size={16} className="shrink-0 text-text-3" />
            <span className="min-w-0 flex-1 t-label text-text-2">{r.label}</span>
            <span className="shrink-0 t-micro text-text-3">API yo&apos;q</span>
          </div>
        ))}
      </div>

      {/* Jonli efir */}
      <SectionHeader>Jonli efir</SectionHeader>
      <div className="rounded-md border border-border bg-surface p-4">
        <p className="t-label text-text-2">Efir boshlash va sozlamalar chat ma&apos;lumotlaridagi &laquo;Jonli efir&gt; panelida. Ishtirokchilar ro&apos;yxati uchun alohida API kerak (docs/ux/found-bugs.md).</p>
      </div>

      {/* Xavfli zona */}
      <div className="mt-6 rounded-md border p-4" style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "var(--danger-soft)" }}>
        <h2 className="t-title" style={{ color: "var(--danger)" }}>Xavfli zona</h2>
        <p className="mt-1 t-label text-text-2">Kanalni/guruhni butunlay o&apos;chirish — barcha xabarlar o&apos;chadi.</p>
        <Button variant="danger" size="sm" className="mt-3" onClick={() => setDestroyOpen(true)} disabled={!isAdmin}>
          <Icon name="trash" size={14} /> O&apos;chirish
        </Button>
      </div>

      {/* Member sheet */}
      <Modal open={Boolean(memberSheet)} onClose={() => setMemberSheet(null)} title={memberSheet?.name ?? ""}>
        {memberSheet && (
          <div className="flex flex-col gap-1">
            <ListItem
              leadingIcon="people"
              title="Profilni ko'rish"
              onClick={() => { router.push(`/app/u/${memberSheet.username}`); setMemberSheet(null); }}
            />
            <ListItem
              leadingIcon="chat"
              title="Xabar yozish"
              onClick={() => { router.push(`/app/chats`); setMemberSheet(null); }}
            />
            {isAdmin && memberSheet.role === "member" && (
              <ListItem leadingIcon="shield" title="Admin qilish" onClick={() => void memberAction(memberSheet.userId, "promote")} />
            )}
            {isAdmin && (memberSheet.role === "admin" || memberSheet.role === "owner") && memberSheet.role !== "owner" && (
              <ListItem leadingIcon="shield" title="Adminlikni olish" onClick={() => void memberAction(memberSheet.userId, "demote")} />
            )}
            {isAdmin && memberSheet.userId !== user?.id && (
              <ListItem leadingIcon="trash" title="Chiqarish" danger onClick={() => void memberAction(memberSheet.userId, "kick")} />
            )}
          </div>
        )}
      </Modal>

      {/* destroy tasdiq */}
      <Modal
        open={destroyOpen}
        onClose={() => setDestroyOpen(false)}
        title="O'chirishni tasdiqlash"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDestroyOpen(false)}>Bekor qilish</Button>
            <Button variant="danger" onClick={destroy} disabled={destroyWord !== "O'CHIRISH" || busy}>
              Butunlay o'chirish
            </Button>
          </>
        }
      >
        <p className="t-label text-text-2">Kanal/guruh va barcha xabarlar butunlay o&apos;chiriladi. Tasdiqlash uchun <b style={{ color: "var(--danger)" }}>O&apos;CHIRISH</b> deb yozing.</p>
        <div className="mt-3">
          <Input value={destroyWord} onChange={(e) => setDestroyWord(e.target.value)} placeholder="O'CHIRISH" aria-label="Tasdiqlash so'zi" />
        </div>
      </Modal>

      <QrModal open={qrOpen} onClose={() => setQrOpen(false)} data={`https://50gram.uz/c/${chatId}`} label={chat?.title ?? undefined} />
    </div>
  );
}

type ChatDTOLike = { id: string; type: string; title: string; avatarUrl: string | null; about: string | null; membersCount: number; isPublic?: boolean };

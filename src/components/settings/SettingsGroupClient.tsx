"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal, Row, Segmented, useApp } from "@/components/providers";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { Icon } from "@/components/icons";
import { api } from "@/lib/client";
import { ACCENTS, WALLPAPERS, type Settings } from "@/lib/types";
import { LANGS, translate, type DictKey } from "@/lib/i18n";
import { makeT } from "@/i18n";
import { BlockedList, Field, GroupHeader, Panel, SegRow, SettingsToggle, SpiderMeshPanel, useApply } from "@/components/settings/parts";

type SessionRow = { id: string; device: string | null; region: string | null; createdAt: string; expiresAt: string };

const THEMES: { id: Settings["theme"]; label: string; bg: string; fg: string; hint: string }[] = [
  { id: "midnight", label: "Yarim tun", bg: "var(--overlay-bg-2)", fg: "var(--accent)", hint: "Standart qora-ko'k" },
  { id: "carbon", label: "Karbon", bg: "rgb(18, 21, 26)", fg: "rgb(242, 237, 228)", hint: "Iliq kulrang" },
  { id: "daylight", label: "Kunduz", bg: "rgb(244, 246, 248)", fg: "rgb(16, 23, 32)", hint: "Yorug' rejim" },
  { id: "aurora", label: "Aurora", bg: "rgb(10, 15, 34)", fg: "var(--brand-github)", hint: "Chuqur binafsha" },
];

export function SettingsGroupClient({ group, sessions }: { group: string; sessions: SessionRow[] }) {
  const router = useRouter();
  const { user, settings, saveProfile, toast } = useApp();
  const apply = useApply();
  const t = useMemo(() => (k: DictKey) => translate(k, settings.language), [settings.language]);
  const T = useMemo(() => makeT(settings.language), [settings.language]);

  const [form, setForm] = useState({
    name: user?.name ?? "",
    username: user?.username ?? "",
    bio: user?.bio ?? "",
    city: user?.city ?? "",
    phone: "",
    email: "",
    avatarUrl: user?.avatarUrl ?? "",
    coverUrl: user?.coverUrl ?? "",
  });
  const initialForm = useMemo(
    () => ({
      name: user?.name ?? "",
      username: user?.username ?? "",
      bio: user?.bio ?? "",
      city: user?.city ?? "",
      phone: "",
      email: "",
      avatarUrl: user?.avatarUrl ?? "",
      coverUrl: user?.coverUrl ?? "",
    }),
    [user],
  );
  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);

  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteWord, setDeleteWord] = useState("");
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cacheUsage, setCacheUsage] = useState<number | null>(null);

  const t2 = (k: DictKey) => translate(k, settings.language);

  async function save() {
    setBusy(true);
    try {
      await saveProfile(form);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Saqlanmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function changePassword() {
    if (pw.newPassword.length < 6) return toast("Yangi parol kamida 6 belgi", "err");
    setBusy(true);
    try {
      await saveProfile({ currentPassword: pw.currentPassword, newPassword: pw.newPassword });
      setPw({ currentPassword: "", newPassword: "" });
      toast("Parol yangilandi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Parol o'zgarmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    setBusy(true);
    try {
      await api("/api/settings", { method: "DELETE" });
      router.push("/");
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "O'chirilmadi", "err");
      setBusy(false);
    }
  }

  async function logout() {
    await api("/api/auth", { method: "POST", body: { action: "logout" } }).catch(() => undefined);
    router.push("/login");
    router.refresh();
  }

  async function measureCache() {
    try {
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        setCacheUsage(est.usage ?? 0);
      } else {
        setCacheUsage(null);
        toast("Brauzer kesh hajmini hisoblamaydi", "info");
      }
    } catch {
      setCacheUsage(null);
    }
  }

  async function clearCache() {
    try {
      if (typeof caches !== "undefined") {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      try {
        const keep = localStorage.getItem("g50-settings");
        localStorage.clear();
        if (keep) localStorage.setItem("g50-settings", keep);
      } catch {
        /* ignore */
      }
      setCacheUsage(null);
      toast("Kesh tozalandi", "ok");
    } catch {
      toast("Kesh tozalanmadi", "err");
    }
  }

  const fmt = (n: number) => {
    if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
    if (n >= 1048576) return `${Math.round(n / 1048576)} MB`;
    if (n >= 1024) return `${Math.round(n / 1024)} KB`;
    return `${n} B`;
  };

  return (
    <div className="mx-auto w-full max-w-2xl overflow-x-clip px-3 py-4 sm:px-4 sm:py-6">
      {group === "hisob" && (
        <>
          <GroupHeader title={T("settings.account")} hint="Profil, username, telefon, parol, sessiyalar" />
          <div className="flex flex-col gap-4">
            <Panel title={t("s.profile")} hint="Bu ma'lumotlar boshqa foydalanuvchilarga ko'rinadi.">
              <div className="mb-5 flex flex-wrap items-center gap-4">
                <Avatar name={form.name} src={form.avatarUrl} size={56} verified={user?.verified} />
                <div className="min-w-0 flex-1 space-y-2">
                  <Input label="Avatar havolasi" value={form.avatarUrl} onChange={(e) => setForm({ ...form, avatarUrl: e.target.value })} placeholder="https://…" />
                  <Input label="Muqova havolasi" value={form.coverUrl} onChange={(e) => setForm({ ...form, coverUrl: e.target.value })} placeholder="https://…" />
                </div>
              </div>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <Input label="Ism" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <Input label="Login" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })} />
                <Input label="Telefon" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+998 90 000 50 50" />
                <Input label="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="siz@50gram.uz" />
                <Input label="Shahar" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                <div className="sm:col-span-2">
                  <Field label="Bio">
                    <textarea className="min-h-19 w-full resize-none rounded-md border border-border bg-bg-subtle px-3 py-2 text-sm text-text outline-none transition-colors placeholder:text-text-3 focus:border-brand" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} maxLength={160} />
                  </Field>
                  <p className="mt-1 text-right text-xs text-text-3">{form.bio.length}/160</p>
                </div>
              </div>
              <div className="mt-4">
                <Link href={`/app/u/${user?.username}`} className="btn">Profilni ko'rish</Link>
              </div>
            </Panel>

            {/* Sticky saqlash paneli — faqat o'zgarish bo'lganda ko'rinadi */}
            {dirty && (
              <div
                className="sticky bottom-0 z-30 -mx-3 border-t border-border bg-surface px-3 py-3 sm:-mx-4 sm:px-4"
                style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}
                role="status"
              >
                <div className="mx-auto flex max-w-2xl items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm text-text-2">O'zgarishlar saqlanmagan</span>
                  <Button variant="ghost" onClick={() => setForm(initialForm)}>Bekor qilish</Button>
                  <Button variant="primary" onClick={save} disabled={busy}>
                    <Icon name="check" size={15} />
                    {t2("a.save")}
                  </Button>
                </div>
              </div>
            )}

            <Panel title="Parolni almashtirish" hint="Parol xavfsiz shifrlangan holda saqlanadi — ochiq matn hech qayerda ko'rinmaydi.">
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <Input label="Joriy parol" type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
                <Input label="Yangi parol" type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
              </div>
              <div className="mt-3 flex justify-end">
                <Button variant="primary" size="sm" onClick={changePassword} disabled={busy}>
                  <Icon name="lock" size={14} />
                  Yangilash
                </Button>
              </div>
            </Panel>

            <Panel title="Xavfsizlik">
              <SettingsToggle title={t2("c.2fa")} hint="Kirishda qo'shimcha kod so'raladi" checked={settings.twoFactor} onChange={(v) => apply({ twoFactor: v })} />
            </Panel>

            <Panel title="Faol sessiyalar" hint={`${sessions.length} ta qurilma`}>
              <div className="space-y-2">
                {sessions.map((s) => (
                  <div key={s.id} className="flex items-center gap-3 rounded-md px-3 py-2" style={{ background: "var(--surface-2)" }}>
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-brand">
                      <Icon name="globe" size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{s.region ?? "noma'lum region"}</p>
                      <p className="truncate text-xs text-text-3">{(s.device ?? "web").slice(0, 60)} · kirish: {s.createdAt.slice(0, 10)}</p>
                    </div>
                    <span className="chip !text-xs">faol</span>
                    <IconButton
                      icon="logout"
                      label="Bu qurilmani chiqarish"
                      className="!h-9 !w-9"
                      onClick={async () => {
                        try {
                          await fetch("/api/settings", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: s.id }) });
                          toast("Sessiya yopildi", "ok");
                          setTimeout(() => window.location.reload(), 600);
                        } catch {
                          toast("Sessiya yopilmadi", "err");
                        }
                      }}
                    />
                  </div>
                ))}
                {sessions.length === 0 && <p className="py-4 text-center text-sm text-text-3">Sessiya yo'q</p>}
              </div>
            </Panel>

          </div>
        </>
      )}

      {group === "maxfiylik" && (
        <>
          <GroupHeader title={T("settings.privacy")} hint="Kim ko'radi, kim yozadi, bloklanganlar, oxirgi faollik" />
          <div className="flex flex-col gap-4">
            <Panel title={t("s.privacy")} hint="Kim sizni ko'rishi va yozishi mumkinligini boshqaring.">
              <SettingsToggle title={t("c.private")} hint="Faqat kuzatuvchilaringiz postlaringizni ko'radi" checked={settings.privateAccount} onChange={(v) => apply({ privateAccount: v })} />
              <SettingsToggle title={t("c.lastseen")} hint="Oxirgi faollik vaqti ko'rinadi" checked={settings.lastSeenVisible} onChange={(v) => apply({ lastSeenVisible: v })} />
              <SegRow title={t("c.who")} value={settings.whoCanMessage} onChange={(v) => apply({ whoCanMessage: v })} options={[{ value: "everyone" as const, label: "Hammasi" }, { value: "contacts" as const, label: "Kontaktlar" }, { value: "nobody" as const, label: "Hech kim" }]} />
            </Panel>
            <Panel title="Bloklangan foydalanuvchilar" hint="Ular sizga yozа olmaydi, profilingizni ko'rmaydi va qo'ng'iroq qila olmaydi.">
              <BlockedList />
            </Panel>
            <Panel title="Maxfiy bo'lim" hint="Faqat loyiha egasi maxfiy kalit bilan kira oladi.">
              <Link href="/app/vault" className="btn !py-2 text-sm">
                <Icon name="lock" size={14} /> Vault'ni ochish
              </Link>
            </Panel>
          </div>
        </>
      )}

      {group === "bildirishnomalar" && (
        <>
          <GroupHeader title={T("settings.notifications")} hint="Ovoz, oldindan ko'rish, guruh, kanal" />
          <Panel title={t("s.notifications")}>
            <SettingsToggle title={t("c.notify")} hint="Xabar, layk, izoh va kuzatuv" checked={settings.notifications} onChange={(v) => apply({ notifications: v })} />
            <SettingsToggle title={t("c.sound")} hint="Qisqa sinyal ovozi" checked={settings.sound} onChange={(v) => apply({ sound: v })} />
            <SettingsToggle title={t("c.preview")} hint="Bildirishnomada xabar matnini ko'rsatish" checked={settings.previewMessages} onChange={(v) => apply({ previewMessages: v })} />
            <SectionHeader>Kanal bo'yicha</SectionHeader>
            <div className="space-y-2">
              {[["Shaxsiy chat", true], ["Guruhlar", true], ["Kanallar", false], ["Feed faolligi", true]].map(([k, on]) => (
                <div key={String(k)} className="flex min-h-11 items-center justify-between rounded-md px-3" style={{ background: "var(--surface-2)" }}>
                  <span className="text-sm">{String(k)}</span>
                  <span className="chip !text-xs" style={{ color: on ? "var(--brand)" : "var(--text-3)" }}>{on ? "yoqilgan" : "o'chirilgan"}</span>
                </div>
              ))}
            </div>
          </Panel>
        </>
      )}

      {group === "chatlar" && (
        <>
          <GroupHeader title={T("settings.chats")} hint="Mavzu, shrift o'lchami, media avtoyuklash, fon, til" />
          <div className="flex flex-col gap-4">
            <Panel title={t("c.theme")} hint="To'rt xil palitra — barcha komponentlar bir zumda o'zgaradi.">
              <div className="grid min-w-0 grid-cols-2 gap-2.5 xl:grid-cols-4">
                {THEMES.map((th) => (
                  <button
                    key={th.id}
                    onClick={() => apply({ theme: th.id })}
                    className="overflow-hidden rounded-md border text-left transition-transform hover:-translate-y-0.5"
                    style={{ borderColor: settings.theme === th.id ? "var(--brand)" : "var(--border)" }}
                    aria-pressed={settings.theme === th.id}
                  >
                    <span className="flex h-16 items-end gap-1.5 p-2.5" style={{ background: th.bg }}>
                      <span className="h-6 w-10 rounded-sm" style={{ background: th.fg }} />
                      <span className="h-6 w-6 rounded-sm" style={{ background: "rgba(255,255,255,.14)" }} />
                      <span className="h-6 w-14 rounded-sm" style={{ background: "rgba(255,255,255,.08)" }} />
                    </span>
                    <span className="block px-3 py-2">
                      <span className="block text-sm font-medium">{th.label}</span>
                      <span className="block text-xs text-text-3">{th.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </Panel>

            <Panel title={t("c.accent")}>
              <div className="flex flex-wrap gap-2.5">
                {ACCENTS.map((a) => (
                  <button key={a.id} onClick={() => apply({ accent: a.value })} className="group flex min-h-11 flex-col items-center justify-end gap-1.5" title={a.label} aria-pressed={settings.accent === a.value}>
                    <span
                      className="grid h-11 w-11 place-items-center rounded-md transition-transform group-hover:scale-110"
                      style={{ background: a.value, boxShadow: settings.accent === a.value ? `0 0 0 3px var(--surface), 0 0 0 5px ${a.value}` : "none" }}
                    >
                      {settings.accent === a.value && <Icon name="check" size={16} style={{ color: "var(--accent-ink)" }} />}
                    </span>
                    <span className="text-xs text-text-3">{a.label}</span>
                  </button>
                ))}
              </div>
            </Panel>

            <Panel title={t("c.wallpaper")}>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {WALLPAPERS.map((w) => (
                  <button
                    key={w.id}
                    onClick={() => apply({ wallpaper: w.id })}
                    className="overflow-hidden rounded-md border transition-transform hover:-translate-y-0.5"
                    style={{ borderColor: settings.wallpaper === w.id ? "var(--brand)" : "var(--border)" }}
                    aria-pressed={settings.wallpaper === w.id}
                  >
                    <span className="block h-16 w-full" style={{ backgroundImage: w.css }} />
                    <span className="block px-2 py-1.5 text-xs font-medium">{w.label}</span>
                  </button>
                ))}
              </div>
            </Panel>

            <Panel title="Matn va zichlik">
              <div className="space-y-4">
                <Row title={t("c.font")} hint="Interfeys matni masshtabi">
                  <Segmented
                    size="sm"
                    value={String(settings.fontScale)}
                    onChange={(v) => apply({ fontScale: Number(v) })}
                    options={[{ value: "85", label: "85%" }, { value: "100", label: "100%" }, { value: "115", label: "115%" }, { value: "125", label: "125%" }]}
                  />
                </Row>
                <SegRow title={t("c.density")} value={settings.density} onChange={(v) => apply({ density: v })} options={[{ value: "cozy" as const, label: "Keng" }, { value: "compact" as const, label: "Zich" }]} />
                <SegRow title={t("c.bubble")} value={settings.bubbleStyle} onChange={(v) => apply({ bubbleStyle: v })} options={[{ value: "rounded" as const, label: "Yumaloq" }, { value: "soft" as const, label: "Yumshoq" }, { value: "sharp" as const, label: "Keskin" }]} />
                <SettingsToggle title={t("c.glass")} hint="Panel va kartalarda blur effekti" checked={settings.glass} onChange={(v) => apply({ glass: v })} />
                <SettingsToggle title={t("c.motion")} hint="O'tishlar, animatsiya va silliq scroll" checked={settings.motion} onChange={(v) => apply({ motion: v })} />
              </div>
            </Panel>

            <Panel title={t("s.chat")} hint="Yozishma tajribasini o'zingizga moslang.">
              <SettingsToggle title={t("c.enter")} hint="O'chirilgan bo'lsa — Ctrl/Cmd + Enter" checked={settings.enterToSend} onChange={(v) => apply({ enterToSend: v })} />
              <SettingsToggle title={t("c.receipts")} hint="✓✓ belgilarini yuborish va qabul qilish" checked={settings.readReceipts} onChange={(v) => apply({ readReceipts: v })} />
              <SettingsToggle title={t("c.typing")} hint="Siz yozayotganda boshqalarga ko'rinadi" checked={settings.typingIndicator} onChange={(v) => apply({ typingIndicator: v })} />
            </Panel>
            <Panel title={t2("s.language")} hint="Interfeys tili — navigatsiya va sozlamalar bo'limlari darhol tarjima qilinadi.">
              <div className="grid min-w-0 gap-3 sm:grid-cols-3">
                {LANGS.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => apply({ language: l.id })}
                    className="min-h-11 rounded-md border px-4 py-4 text-left transition-transform hover:-translate-y-0.5"
                    style={{
                      borderColor: settings.language === l.id ? "var(--brand)" : "var(--border)",
                      background: settings.language === l.id ? "var(--brand-soft)" : "var(--surface-2)",
                    }}
                  >
                    <span className="text-xl">{l.flag}</span>
                    <p className="mt-1.5 text-base font-medium">{l.label}</p>
                    <p className="text-xs text-text-3">
                      {l.id === "uz" ? "Lotin yozuvi" : l.id === "uzc" ? "Кирилл ёзуви" : l.id === "ru" ? "Кириллица/латиница" : "Latin script"}
                    </p>
                  </button>
                ))}
              </div>
            </Panel>

          </div>
        </>
      )}

      {group === "xotira" && (
        <>
          <GroupHeader title={T("settings.storage")} hint="Kesh hajmi, keshni tozalash, avtoyuklash chegaralari" />
          <div className="flex flex-col gap-4">
            <Panel title="Kesh" hint="Brauzer xotirasida saqlanadigan vaqtincha fayllar.">
              <div className="flex flex-wrap items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-brand-soft text-brand">
                  <Icon name="database" size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Kesh hajmi: {cacheUsage !== null ? fmt(cacheUsage) : "o'lchanmagan"}</p>
                  <p className="text-xs text-text-3">Keshni tozalash sozlamalaringizni o'chirmaydi.</p>
                </div>
                <Button variant="secondary" size="sm" onClick={measureCache}>O'lchash</Button>
                <Button variant="danger" size="sm" onClick={clearCache}>
                  <Icon name="trash" size={14} />
                  Tozalash
                </Button>
              </div>
            </Panel>
            <Panel title="Trafik va media" hint="Ulanish va media parametrlari.">
              <SettingsToggle title={t("c.saver")} hint="Media sifatini pasaytirish, prefetch'ni o'chirish" checked={settings.dataSaver} onChange={(v) => apply({ dataSaver: v })} />
              <SettingsToggle title={t("c.autoplay")} hint="Shorts va feed'dagi videolarni avtomatik ijro" checked={settings.autoplayVideo} onChange={(v) => apply({ autoplayVideo: v })} />
              <SettingsToggle title={t("c.meshsync")} hint="Ma'lumotlarni xavfsiz sinxronlash" checked={settings.meshSync} onChange={(v) => apply({ meshSync: v })} />
              <SettingsToggle title={t("c.sealing")} hint="Har bir xabar shifrlangan holda saqlanadi" checked={settings.chainSealing} onChange={(v) => apply({ chainSealing: v })} />
            </Panel>
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface p-4">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-brand-soft text-brand">
                <Icon name="mesh" size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">Tizim holati</p>
                <p className="text-xs text-text-2">Xizmatlar holati, javob tezligi va qo'ng'iroq sifati</p>
              </div>
              <Link href="/app/mesh" className="btn btn-primary !py-2 text-sm">
                Ochish <Icon name="chevron" size={14} />
              </Link>
            </div>
            <SpiderMeshPanel settings={settings} update={apply} />
          </div>
        </>
      )}

      {group === "yordam" && (
        <>
          <GroupHeader title={T("settings.help")} hint="Versiya, shartlar, qo'llab-quvvatlash, chiqish" />
          <div className="flex flex-col gap-4">
            <Panel title={t("s.about")}>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                {[
                  ["Versiya", "50gram 1.0.0"],
                  ["Himoya", "Ucdan-ucgacha shifrlash"],
                  ["Saqlash", "Shifrlangan holda, sizning nazoratingizda"],
                  ["Qo'ng'iroq", "Aqlli tiklash · audio-first"],
                  ["Yangilanish kanali", "Barqaror (stable)"],
                  ["Litsenziya", "50gram Commercial"],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-md px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
                    <p className="text-xs uppercase tracking-[0.08em] text-text-3">{k}</p>
                    <p className="text-sm font-medium">{v}</p>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Foydalanish shartlari va qo'llab-quvvatlash">
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => setTerms(true)}>Shartlar</Button>
                <Link href="/app/mesh" className="btn !py-1.5 text-xs">Qo'llab-quvvatlash (tizim holati)</Link>
                <Link href="/" className="btn !py-1.5 text-xs">Bosh sahifa</Link>
              </div>
              <p className="mt-3 text-xs text-text-3">
                Muammolar bo'lsa — tizim holati panelida xizmatlar holatini tekshiring yoki{" "}
                <Link href="/app/people" className="text-brand underline-offset-2 hover:underline">odamlar bo'limidan</Link> adminlarga murojaat qiling.
              </p>
            </Panel>

            {/* Xavfli amallar — alohida guruh, pastda, --danger */}
            <section className="rounded-md border p-4" style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "var(--danger-soft)" }}>
              <h2 className="text-lg font-medium" style={{ color: "var(--danger)" }}>{t("s.danger")}</h2>
              <p className="mt-1 text-sm text-text-2">Bu amallar qaytarilmaydi.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={logout}>
                  <Icon name="logout" size={15} />
                  {t("a.logout")}
                </Button>
                <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>
                  <Icon name="trash" size={15} />
                  {t("a.delete")}
                </Button>
              </div>
              <p className="mt-3 text-xs text-text-3">
                Hisob o'chirilganda barcha xabarlar, postlar, qo'ng'iroqlar tarixi va kuzatuvlar butunlay o'chiriladi.
              </p>
            </section>
          </div>
        </>
      )}

      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Hisobni o'chirish" footer={
        <>
          <Button variant="secondary" onClick={() => setConfirmDelete(false)}>{t("a.cancel")}</Button>
          <Button
            variant="danger"
            onClick={deleteAccount}
            disabled={deleteWord !== "O'CHIRISH" || busy}
            style={{ opacity: deleteWord === "O'CHIRISH" ? 1 : 0.5 }}
          >
            <Icon name="trash" size={15} /> Butunlay o'chirish
          </Button>
        </>
      }>
        <p className="text-sm text-text-2">
          Barcha chatlaringiz, postlaringiz va kuzatuvlaringiz o'chiriladi. Tasdiqlash uchun quyidagi maydonga{" "}
          <b style={{ color: "var(--danger)" }}>O'CHIRISH</b> deb yozing.
        </p>
        <div className="mt-3">
          <Input value={deleteWord} onChange={(e) => setDeleteWord(e.target.value)} placeholder="O'CHIRISH" aria-label="Tasdiqlash so'zi" />
        </div>
      </Modal>

      <Modal open={terms} onClose={() => setTerms(false)} title="Foydalanish shartlari">
        <div className="space-y-3 text-sm text-text-2">
          <p>50gram — O'zbekiston uchun qurilgan messenger. Xabarlar shifrlangan holda saqlanadi.</p>
          <p>Foydalanuvchi javobgarlikda: qonunga xilof kontent yubormang, boshqa foydalanuvchilarning huquqlarini buzmande.</p>
          <p>Maxfiylik: profilingiz va xabarlariniz nazoratingiz ostida — barcha maxfiylik parametrlari sozlamalarda.</p>
          <p>Litsenziya: 50gram Commercial. Muallif huquqi himoyalangan.</p>
        </div>
      </Modal>
    </div>
  );
}

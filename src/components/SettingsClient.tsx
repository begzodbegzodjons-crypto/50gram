"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar, Modal, Row, Segmented, Slider, Toggle, useApp } from "@/components/providers";
import { Icon, type IconName } from "@/components/icons";
import { api, timeAgo } from "@/lib/client";
import { ACCENTS, WALLPAPERS, type Settings } from "@/lib/types";
import { LANGS, translate, type DictKey } from "@/lib/i18n";

type SessionRow = { id: string; device: string | null; region: string | null; createdAt: string; expiresAt: string };

const THEMES: { id: Settings["theme"]; label: string; bg: string; fg: string; hint: string }[] = [
  { id: "midnight", label: "Yarim tun", bg: "#0b1015", fg: "#14c8a0", hint: "Standart qora-ko'k" },
  { id: "carbon", label: "Karbon", bg: "#12151a", fg: "#f2ede4", hint: "Iliq kulrang" },
  { id: "daylight", label: "Kunduz", bg: "#f4f6f8", fg: "#101720", hint: "Yorug' rejim" },
  { id: "aurora", label: "Aurora", bg: "#0a0f22", fg: "#a06bff", hint: "Chuqur binafsha" },
];

const SECTIONS: { key: string; label: DictKey; icon: IconName }[] = [
  { key: "profile", label: "s.profile", icon: "users" },
  { key: "appearance", label: "s.appearance", icon: "palette" },
  { key: "chat", label: "s.chat", icon: "chat" },
  { key: "privacy", label: "s.privacy", icon: "lock" },
  { key: "notifications", label: "s.notifications", icon: "bell" },
  { key: "network", label: "s.network", icon: "mesh" },
  { key: "security", label: "s.security", icon: "shield" },
  { key: "language", label: "s.language", icon: "globe" },
  { key: "about", label: "s.about", icon: "sparkle" },
];

export function SettingsClient({ sessions }: { sessions: SessionRow[] }) {
  const router = useRouter();
  const { user, settings, update, saveProfile, toast } = useApp();
  const [section, setSection] = useState("profile");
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
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteWord, setDeleteWord] = useState("");
  const [busy, setBusy] = useState(false);

  const t = useMemo(() => (k: DictKey) => translate(k, settings.language), [settings.language]);

  async function save() {
    setBusy(true);
    try {
      await saveProfile({
        name: form.name,
        username: form.username,
        bio: form.bio,
        city: form.city,
        phone: form.phone,
        email: form.email,
        avatarUrl: form.avatarUrl,
        coverUrl: form.coverUrl,
      });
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

  return (
    <div className="mx-auto w-full max-w-6xl overflow-x-clip px-3 py-4 sm:px-4 sm:py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-2xl font-bold">{t("nav.settings")}</h1>
        <p className="mt-1 text-[13px]" style={{ color: "var(--text-dim)" }}>
          30+ parametr — hammasi bir zumda qo'llanadi va profilingizga yoziladi.
        </p>
      </header>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[236px_minmax(0,1fr)] lg:gap-5">
        <nav className="card h-fit p-2 lg:sticky lg:top-4">
          <div className="no-bar flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
            {SECTIONS.map((s) => (
              <button
                key={s.key}
                onClick={() => setSection(s.key)}
                className="flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold transition-colors"
                style={section === s.key ? { background: "color-mix(in srgb,var(--accent) 14%, transparent)", color: "var(--accent)" } : { color: "var(--text-dim)" }}
              >
                <Icon name={s.icon} size={17} />
                <span className="whitespace-nowrap">{t(s.label)}</span>
              </button>
            ))}
          </div>
        </nav>

        <div className="min-w-0 max-w-full space-y-4">
          {section === "profile" && (
            <Panel title={t("s.profile")} hint="Bu ma'lumotlar boshqa foydalanuvchilarga ko'rinadi.">
              <div className="mb-5 flex flex-wrap items-center gap-4">
                <Avatar name={form.name} src={form.avatarUrl} size={72} status="online" verified={user?.verified} />
                <div className="min-w-[220px] flex-1 space-y-2">
                  <Field label="Avatar havolasi">
                    <input className="input" value={form.avatarUrl} onChange={(e) => setForm({ ...form, avatarUrl: e.target.value })} placeholder="https://…" />
                  </Field>
                  <Field label="Muqova havolasi">
                    <input className="input" value={form.coverUrl} onChange={(e) => setForm({ ...form, coverUrl: e.target.value })} placeholder="https://…" />
                  </Field>
                </div>
              </div>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <Field label="Ism"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                <Field label="Login"><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })} /></Field>
                <Field label="Telefon"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+998 90 000 50 50" /></Field>
                <Field label="Email"><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="siz@50gram.uz" /></Field>
                <Field label="Shahar"><input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
                <div className="sm:col-span-2">
                  <Field label="Bio">
                    <textarea className="input min-h-[76px] resize-none" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} maxLength={160} />
                  </Field>
                  <p className="mt-1 text-right text-[10px]" style={{ color: "var(--text-mute)" }}>{form.bio.length}/160</p>
                </div>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <Link href={`/app/u/${user?.username}`} className="btn">Profilni ko'rish</Link>
                <button onClick={save} disabled={busy} className="btn btn-primary"><Icon name="check" size={15} />{t("a.save")}</button>
              </div>
            </Panel>
          )}

          {section === "appearance" && (
            <>
              <Panel title={t("c.theme")} hint="To'rt xil palitra — barcha komponentlar bir zumda o'zgaradi.">
                <div className="grid min-w-0 grid-cols-2 gap-2.5 xl:grid-cols-4">
                  {THEMES.map((th) => (
                    <button key={th.id} onClick={() => update({ theme: th.id })} className="overflow-hidden rounded-2xl border text-left transition-transform hover:-translate-y-0.5" style={{ borderColor: settings.theme === th.id ? "var(--accent)" : "var(--border)" }}>
                      <span className="flex h-16 items-end gap-1.5 p-2.5" style={{ background: th.bg }}>
                        <span className="h-6 w-10 rounded-md" style={{ background: th.fg }} />
                        <span className="h-6 w-6 rounded-md" style={{ background: "rgba(255,255,255,.14)" }} />
                        <span className="h-6 w-14 rounded-md" style={{ background: "rgba(255,255,255,.08)" }} />
                      </span>
                      <span className="block px-3 py-2">
                        <span className="block text-[13px] font-bold">{th.label}</span>
                        <span className="block text-[10.5px]" style={{ color: "var(--text-mute)" }}>{th.hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </Panel>

              <Panel title={t("c.accent")}>
                <div className="flex flex-wrap gap-2.5">
                  {ACCENTS.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => update({ accent: a.value })}
                      className="group flex flex-col items-center gap-1.5"
                      title={a.label}
                    >
                      <span
                        className="grid h-11 w-11 place-items-center rounded-2xl transition-transform group-hover:scale-110"
                        style={{ background: a.value, boxShadow: settings.accent === a.value ? `0 0 0 3px var(--surface), 0 0 0 5px ${a.value}` : "none" }}
                      >
                        {settings.accent === a.value && <Icon name="check" size={16} style={{ color: "#08120f" }} />}
                      </span>
                      <span className="text-[10px]" style={{ color: "var(--text-mute)" }}>{a.label}</span>
                    </button>
                  ))}
                </div>
              </Panel>

              <Panel title={t("c.wallpaper")}>
                <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {WALLPAPERS.map((w) => (
                    <button key={w.id} onClick={() => update({ wallpaper: w.id })} className="overflow-hidden rounded-xl border transition-transform hover:-translate-y-0.5" style={{ borderColor: settings.wallpaper === w.id ? "var(--accent)" : "var(--border)" }}>
                      <span className="block h-16 w-full" style={{ backgroundImage: w.css }} />
                      <span className="block px-2 py-1.5 text-[11px] font-semibold">{w.label}</span>
                    </button>
                  ))}
                </div>
              </Panel>

              <Panel title="Matn va zichlik">
                <div className="space-y-4">
                  <div>
                    <p className="mb-2 text-[13px] font-semibold">{t("c.font")}</p>
                    <Slider value={settings.fontScale} min={85} max={125} step={5} onChange={(v) => update({ fontScale: v })} suffix="%" />
                  </div>
                  <div>
                    <p className="mb-2 text-[13px] font-semibold">{t("c.density")}</p>
                    <Segmented value={settings.density} onChange={(v) => update({ density: v })} options={[{ value: "cozy" as const, label: "Keng" }, { value: "compact" as const, label: "Zich" }]} />
                  </div>
                  <div>
                    <p className="mb-2 text-[13px] font-semibold">{t("c.bubble")}</p>
                    <Segmented
                      value={settings.bubbleStyle}
                      onChange={(v) => update({ bubbleStyle: v })}
                      options={[{ value: "rounded" as const, label: "Yumaloq" }, { value: "soft" as const, label: "Yumshoq" }, { value: "sharp" as const, label: "Keskin" }]}
                    />
                  </div>
                  <Row title={t("c.glass")} hint="Panel va kartalarda blur effekti"><Toggle checked={settings.glass} onChange={(v) => update({ glass: v })} /></Row>
                  <Row title={t("c.motion")} hint="O'tishlar, animatsiya va silliq scroll"><Toggle checked={settings.motion} onChange={(v) => update({ motion: v })} /></Row>
                </div>
              </Panel>
            </>
          )}

          {section === "chat" && (
            <Panel title={t("s.chat")} hint="Yozishma tajribasini o'zingizga moslang.">
              <Row title={t("c.enter")} hint="O'chirilgan bo'lsa — Ctrl/Cmd + Enter"><Toggle checked={settings.enterToSend} onChange={(v) => update({ enterToSend: v })} /></Row>
              <Row title={t("c.receipts")} hint="✓✓ belgilarini yuborish va qabul qilish"><Toggle checked={settings.readReceipts} onChange={(v) => update({ readReceipts: v })} /></Row>
              <Row title={t("c.typing")} hint="Siz yozayotganda boshqalarga ko'rinadi"><Toggle checked={settings.typingIndicator} onChange={(v) => update({ typingIndicator: v })} /></Row>
              <Row title={t("c.preview")} hint="Bildirishnomada xabar matnini ko'rsatish"><Toggle checked={settings.previewMessages} onChange={(v) => update({ previewMessages: v })} /></Row>
            </Panel>
          )}

          {section === "privacy" && (
            <Panel title={t("s.privacy")} hint="Kim sizni ko'rishi va yozishi mumkinligini boshqaring.">
              <Row title={t("c.private")} hint="Faqat kuzatuvchilaringiz postlaringizni ko'radi"><Toggle checked={settings.privateAccount} onChange={(v) => update({ privateAccount: v })} /></Row>
              <Row title={t("c.lastseen")} hint="Oxirgi faollik vaqti ko'rinadi"><Toggle checked={settings.lastSeenVisible} onChange={(v) => update({ lastSeenVisible: v })} /></Row>
              <div className="py-3">
                <p className="mb-2 text-sm font-semibold">{t("c.who")}</p>
                <Segmented
                  size="sm"
                  value={settings.whoCanMessage}
                  onChange={(v) => update({ whoCanMessage: v })}
                  options={[{ value: "everyone" as const, label: "Hammasi" }, { value: "contacts" as const, label: "Kontaktlar" }, { value: "nobody" as const, label: "Hech kim" }]}
                />
              </div>
            </Panel>
          )}

          {section === "notifications" && (
            <Panel title={t("s.notifications")}>
              <Row title={t("c.notify")} hint="Xabar, layk, izoh va kuzatuv"><Toggle checked={settings.notifications} onChange={(v) => update({ notifications: v })} /></Row>
              <Row title={t("c.sound")} hint="Qisqa sinyal ovozi"><Toggle checked={settings.sound} onChange={(v) => update({ sound: v })} /></Row>
              <div className="py-4 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
                <p className="mb-2 font-semibold" style={{ color: "var(--text)" }}>Kanal bo'yicha</p>
                <div className="space-y-2">
                  {[["Shaxsiy chat", true], ["Guruhlar", true], ["Kanallar", false], ["Feed faolligi", true]].map(([k, on]) => (
                    <div key={String(k)} className="flex items-center justify-between rounded-xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                      <span>{String(k)}</span>
                      <span className="chip !text-[10px]" style={{ color: on ? "var(--accent)" : "var(--text-mute)" }}>{on ? "yoqilgan" : "o'chirilgan"}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Panel>
          )}

          {section === "network" && (
            <>
              <Panel title={t("s.network")} hint="Ulanish va media parametrlari.">
                <Row title={t("c.meshsync")} hint="Ma'lumotlarni xavfsiz sinxronlash"><Toggle checked={settings.meshSync} onChange={(v) => update({ meshSync: v })} /></Row>
                <Row title={t("c.sealing")} hint="Har bir xabar shifrlangan holda saqlanadi"><Toggle checked={settings.chainSealing} onChange={(v) => update({ chainSealing: v })} /></Row>
                <Row title={t("c.saver")} hint="Media sifatini pasaytirish, prefetch'ni o'chirish"><Toggle checked={settings.dataSaver} onChange={(v) => update({ dataSaver: v })} /></Row>
                <Row title={t("c.autoplay")} hint="Shorts va feed'dagi videolarni avtomatik ijro"><Toggle checked={settings.autoplayVideo} onChange={(v) => update({ autoplayVideo: v })} /></Row>
              </Panel>
              <div className="card flex flex-wrap items-center gap-3 p-4">
                <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: "color-mix(in srgb,var(--accent) 14%, transparent)", color: "var(--accent)" }}>
                  <Icon name="mesh" size={19} />
                </span>
                <div className="min-w-[200px] flex-1">
                  <p className="text-[13px] font-bold">Tizim holati</p>
                  <p className="text-[11.5px]" style={{ color: "var(--text-dim)" }}>Xizmatlar holati, javob tezligi va qo'ng'iroq sifati</p>
                </div>
                <Link href="/app/mesh" className="btn btn-primary !py-2 text-[12.5px]">
                  Ochish <Icon name="chevron" size={14} />
                </Link>
              </div>
              <SpiderMeshPanel settings={settings} update={update} />
            </>
          )}

          {section === "security" && (
            <>
              <Panel title={t("s.security")}>
                <Row title={t("c.2fa")} hint="Kirishda qo'shimcha kod so'raladi"><Toggle checked={settings.twoFactor} onChange={(v) => update({ twoFactor: v })} /></Row>
              </Panel>

              <Panel title="Parolni almashtirish" hint="Parol xavfsiz shifrlangan holda saqlanadi — ochiq matn hech qayerda ko'rinmaydi.">
                <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                  <Field label="Joriy parol"><input type="password" className="input" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
                  <Field label="Yangi parol"><input type="password" className="input" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
                </div>
                <div className="mt-3 flex justify-end">
                  <button onClick={changePassword} disabled={busy} className="btn btn-primary !py-2 text-[12.5px]"><Icon name="lock" size={14} />Yangilash</button>
                </div>
              </Panel>

              <Panel title="Faol sessiyalar" hint={`${sessions.length} ta qurilma`}>
                <div className="space-y-2">
                  {sessions.map((s) => (
                    <div key={s.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
                      <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: "var(--surface-3)", color: "var(--accent)" }}>
                        <Icon name="globe" size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-semibold">{s.region ?? "noma'lum region"}</p>
                        <p className="truncate text-[10.5px]" style={{ color: "var(--text-mute)" }}>{(s.device ?? "web").slice(0, 60)} · {timeAgo(s.createdAt)}</p>
                      </div>
                      <span className="chip !text-[10px]" style={{ color: "var(--accent)" }}>faol</span>
                      <button
                        onClick={async () => {
                          try {
                            await fetch("/api/settings", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: s.id }) });
                            toast("Sessiya yopildi", "ok");
                            setTimeout(() => window.location.reload(), 600);
                          } catch {
                            toast("Sessiya yopilmadi", "err");
                          }
                        }}
                        className="btn !px-2 !py-1 text-[11px]"
                        title="Bu qurilmani chiqarish"
                      >
                        <Icon name="logout" size={12} />
                      </button>
                    </div>
                  ))}
                  {sessions.length === 0 && <p className="py-4 text-center text-xs" style={{ color: "var(--text-mute)" }}>Sessiya yo'q</p>}
                </div>
              </Panel>

              <Panel title="Bloklangan foydalanuvchilar" hint="Ular sizga yozа olmaydi, profilingizni ko'rmaydi va qo'ng'iroq qila olmaydi.">
                <BlockedList />
              </Panel>

              <Panel title="Maxfiy bo'lim" hint="Faqat loyiha egasi maxfiy kalit bilan kira oladi.">
                <Link href="/app/vault" className="btn !py-2 text-[12.5px]">
                  <Icon name="lock" size={14} /> Vault'ni ochish
                </Link>
              </Panel>

              <Panel title={t("s.danger")} hint="Bu amallar qaytarilmaydi.">
                <div className="flex flex-wrap gap-2">
                  <button onClick={logout} className="btn !py-2 text-[12.5px]"><Icon name="logout" size={15} />{t("a.logout")}</button>
                  <button onClick={() => setConfirmDelete(true)} className="btn !py-2 text-[12.5px]" style={{ borderColor: "color-mix(in srgb,var(--danger) 40%, transparent)", color: "var(--danger)" }}>
                    <Icon name="trash" size={15} />{t("a.delete")}
                  </button>
                </div>
                <p className="mt-3 text-[11.5px]" style={{ color: "var(--text-mute)" }}>
                  Hisob o'chirilganda barcha xabarlar, postlar, qo'ng'iroqlar tarixi va kuzatuvlar butunlay o'chiriladi.
                </p>
              </Panel>
            </>
          )}

          {section === "language" && (
            <Panel title={t("s.language")} hint="Interfeys tili — navigatsiya va sozlamalar bo'limlari darhol tarjima qilinadi.">
              <div className="grid min-w-0 gap-3 sm:grid-cols-3">
                {LANGS.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => update({ language: l.id })}
                    className="rounded-2xl border px-4 py-4 text-left transition-transform hover:-translate-y-0.5"
                    style={{ borderColor: settings.language === l.id ? "var(--accent)" : "var(--border)", background: settings.language === l.id ? "color-mix(in srgb,var(--accent) 10%, transparent)" : "var(--surface-2)" }}
                  >
                    <span className="text-2xl">{l.flag}</span>
                    <p className="mt-1.5 text-[14px] font-bold">{l.label}</p>
                    <p className="text-[11px]" style={{ color: "var(--text-mute)" }}>
                      {l.id === "uz" ? "Lotin yozuvi" : l.id === "ru" ? "Кириллица/латиница" : "Latin script"}
                    </p>
                  </button>
                ))}
              </div>
            </Panel>
          )}

          {section === "about" && (
            <>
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
                    <div key={k} className="rounded-xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
                      <p className="text-[10.5px] uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
                      <p className="text-[13px] font-semibold">{v}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href="/" className="btn !py-2 text-[12.5px]">Bosh sahifa</Link>
                  <Link href="/app/mesh" className="btn !py-2 text-[12.5px]">To'r paneli</Link>
                  <Link href="/app/people" className="btn !py-2 text-[12.5px]">Odamlar</Link>
                </div>
              </Panel>
              <div className="card p-4 text-center">
                <p className="font-display text-lg font-bold">
                  50<span style={{ color: "var(--accent)" }}>gram</span>.
                </p>
                <p className="mt-1 text-[11.5px]" style={{ color: "var(--text-dim)" }}>
                  O'zbekiston uchun qurilgan super-messenger · chat + feed + shorts + qo'ng'iroqlar
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Hisobni o'chirish"
        footer={
          <>
            <button onClick={() => setConfirmDelete(false)} className="btn">{t("a.cancel")}</button>
            <button onClick={deleteAccount} disabled={deleteWord !== "O'CHIRISH" || busy} className="btn" style={{ background: "var(--danger)", color: "#fff", borderColor: "transparent", opacity: deleteWord === "O'CHIRISH" ? 1 : 0.5 }}>
              <Icon name="trash" size={15} /> Butunlay o'chirish
            </button>
          </>
        }
      >
        <p className="text-[13px]" style={{ color: "var(--text-dim)" }}>
          Barcha chatlaringiz, postlaringiz va kuzatuvlaringiz o'chiriladi. Tasdiqlash uchun quyidagi maydonga{" "}
          <b style={{ color: "var(--danger)" }}>O'CHIRISH</b> deb yozing.
        </p>
        <input className="input mt-3" value={deleteWord} onChange={(e) => setDeleteWord(e.target.value)} placeholder="O'CHIRISH" />
      </Modal>
    </div>
  );
}

function BlockedList() {
  const [rows, setRows] = useState<{ id: string; blockedId: string; user: { id: string; name: string; username: string; avatarUrl: string | null } | null }[]>([]);
  const { toast } = useApp();

  const load = useCallback(async () => {
    try {
      const res = await api<{ blocked: typeof rows }>("/api/blocks");
      setRows(res.blocked ?? []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!rows.length) return <p className="py-2 text-[12.5px]" style={{ color: "var(--text-mute)" }}>Siz hech kimni bloklamagansiz.</p>;

  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
          <Avatar name={r.user?.name ?? "?"} src={r.user?.avatarUrl} size={34} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold">{r.user?.name ?? "Foydalanuvchi"}</p>
            <p className="truncate text-[10.5px]" style={{ color: "var(--text-mute)" }}>@{r.user?.username ?? "—"}</p>
          </div>
          <button
            onClick={async () => {
              try {
                await api("/api/blocks", { method: "DELETE", body: { userId: r.blockedId } });
                setRows((x) => x.filter((y) => y.id !== r.id));
                toast("Blok bekor qilindi", "ok");
              } catch (e) {
                toast(e instanceof Error ? e.message : "Bajarilmadi", "err");
              }
            }}
            className="btn !px-3 !py-1.5 text-[12px]"
          >
            Bekor qilish
          </button>
        </div>
      ))}
    </div>
  );
}

function Panel({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card min-w-0 p-4 sm:p-5">
      <header className="mb-3">
        <h2 className="font-display text-[15px] font-bold">{title}</h2>
        {hint && <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-dim)" }}>{hint}</p>}
      </header>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[10.5px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--text-mute)" }}>{label}</span>
      {children}
    </label>
  );
}

/* ------------------------------------------------------------------ */
/*  Spider Mesh — rozilik paneli (TASK 6, master-prompt)               */
/* ------------------------------------------------------------------ */

type MeshNodeRow = {
  id: string;
  deviceId: string;
  platform: string;
  enabled: boolean;
  wifiOnly: boolean;
  chargingOnly: boolean;
  quotaBytes: number;
  usedBytes: number;
  reliabilityScore: number;
  lastSeenAt: string | null;
};

const QUOTA_CHOICES: { bytes: number; label: string }[] = [
  { bytes: 0, label: "O'chirilgan" },
  { bytes: 536870912, label: "512 MB" },
  { bytes: 1073741824, label: "1 GB" },
  { bytes: 2147483648, label: "2 GB" },
  { bytes: 5368709120, label: "5 GB" },
];

function fmtBytes(n: number): string {
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${Math.round(n / 1048576)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function SpiderMeshPanel({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const sm = settings.spiderMesh;
  const [nodes, setNodes] = useState<MeshNodeRow[]>([]);
  const [meshSystemEnabled, setMeshSystemEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<{ nodes: MeshNodeRow[]; meshEnabled: boolean }>("/api/mesh/nodes");
      setNodes(d.nodes ?? []);
      setMeshSystemEnabled(d.meshEnabled);
    } catch {
      setNodes([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setSm = (patch: Partial<Settings["spiderMesh"]>) => update({ spiderMesh: { ...sm, ...patch } });

  const revoke = async (nodeId: string) => {
    setBusy(true);
    try {
      await api(`/api/mesh/nodes/${nodeId}`, { method: "DELETE" });
      setNodes((prev) => prev.filter((n) => n.id !== nodeId));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="Spider Mesh"
      hint="Ixtiyoriy shifrlangan kesh to'ri — standart holatda O'CHIQ. Blokcheyn emas: mining/token yo'q."
    >
      {meshSystemEnabled === false && (
        <div className="mb-3 rounded-xl px-3 py-2 text-[11.5px]" style={{ background: "var(--surface-2)", color: "var(--text-dim)" }}>
          Spider Mesh xizmatda hali umumiy o'chirilgan — sozlamalaringiz saqlanadi, tarmoq yoqilganda ishlaydi.
        </div>
      )}
      <Row title="Spider Mesh'da ishtirok etish" hint="Standart holatda O'CHIQ — faqat roziligingiz bilan">
        <Toggle checked={sm.enabled} onChange={(v) => setSm({ enabled: v })} />
      </Row>
      <Row title="Vaqtincha to'xtatish" hint="Sozlamalarni saqlab, uzatishni darhol to'xtatadi">
        <Toggle checked={sm.paused} onChange={(v) => setSm({ paused: v })} />
      </Row>
      <Row title="Faqat Wi-Fi orqali" hint="Mobil trafik sarflanmaydi"><Toggle checked={sm.wifiOnly} onChange={(v) => setSm({ wifiOnly: v })} /></Row>
      <Row title="Faqat quvvatlash paytida" hint="Batareya sarfini kamaytiradi"><Toggle checked={sm.chargingOnly} onChange={(v) => setSm({ chargingOnly: v })} /></Row>
      <div className="py-3">
        <p className="mb-2 text-[13px] font-semibold">Xotira ajratish</p>
        <div className="flex flex-wrap gap-2">
          {QUOTA_CHOICES.map((q) => (
            <button
              key={q.bytes}
              onClick={() => setSm({ quotaBytes: q.bytes })}
              className="rounded-xl border px-3 py-1.5 text-[12px] font-semibold"
              style={{ borderColor: sm.quotaBytes === q.bytes ? "var(--accent)" : "var(--border)", background: sm.quotaBytes === q.bytes ? "color-mix(in srgb,var(--accent) 12%, transparent)" : "var(--surface-2)" }}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>
      <div className="rounded-xl px-3 py-2.5 text-[11.5px] leading-relaxed" style={{ background: "var(--surface-2)", color: "var(--text-dim)" }}>
        Spider Mesh qurilmangizdagi ajratilgan joyda faqat shifrlangan media bo'laklarini saqlaydi. Qurilmangiz bu
        bo'laklarning mazmunini o'qiy olmaydi. Istalgan payt tizimni o'chirishingiz yoki keshni tozalashingiz mumkin.
      </div>
      {nodes.length > 0 && (
        <div className="space-y-2 pt-2">
          {nodes.map((n) => (
            <div key={n.id} className="flex items-center justify-between rounded-xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold">
                  {n.platform} · {n.enabled ? "faol" : "o'chiq"}
                </p>
                <p className="text-[10.5px]" style={{ color: "var(--text-mute)" }}>
                  kesh: {fmtBytes(n.usedBytes)} / {fmtBytes(n.quotaBytes)} · ishonchlilik: {n.reliabilityScore}/100
                </p>
              </div>
              <button onClick={() => void revoke(n.id)} disabled={busy} className="btn !py-1.5 text-[11.5px]" style={{ color: "var(--danger, #ff5d73)" }}>
                Tarmoqdan chiqish
              </button>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

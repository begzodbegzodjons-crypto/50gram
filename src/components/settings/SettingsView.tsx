"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useFormStatus } from "react-dom";
import {
  Bell,
  BellRing,
  Check,
  ChevronRight,
  Database,
  Eye,
  Info,
  Laptop,
  LogOut,
  MessageSquare,
  Mic,
  Moon,
  Monitor,
  Palette,
  Radio,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Type,
  UserRound,
  Video,
  Volume2,
  Wallpaper,
} from "lucide-react";
import type { UserSettings } from "@/db/schema";
import { ACCENTS, AVATAR_COLORS, DENSITIES, EMOJI_CHOICES, FONT_SIZES, WALLPAPERS } from "@/lib/constants";
import { fmtPhone } from "@/lib/format";
import { chiqishAction, profilniYangilashAction, sozlamalarniSaqlashAction } from "@/lib/actions";
import { Avatar } from "@/components/Avatar";
import { LogoMark } from "@/components/Logo";

const TABS = [
  { key: "korinish", label: "Ko'rinish", icon: Palette },
  { key: "profil", label: "Profil", icon: UserRound },
  { key: "bildirishnoma", label: "Bildirishnoma", icon: Bell },
  { key: "maxfiylik", label: "Maxfiylik", icon: ShieldCheck },
  { key: "malumot", label: "Ma'lumotlar", icon: Database },
  { key: "efir", label: "Jonli efir", icon: Radio },
  { key: "til", label: "Til", icon: Type },
  { key: "hisob", label: "Hisob", icon: Smartphone },
];

type SettingsUser = {
  id: number;
  name: string;
  username: string;
  phone: string;
  emoji: string;
  avatarColor: string;
  bio: string;
  verified: boolean;
};

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-primary" disabled={pending} style={{ height: 40 }}>
      {pending ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Check size={16} />}
      {pending ? "Saqlanmoqda…" : "O'zgarishlarni saqlash"}
    </button>
  );
}

function ToggleRow({
  name,
  title,
  text,
  icon: Icon,
  defaultChecked,
  tone,
}: {
  name: string;
  title: string;
  text: string;
  icon: typeof Bell;
  defaultChecked?: boolean;
  tone?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-[var(--hover)]">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--panel-2)", color: tone ?? "var(--accent)" }}>
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold" style={{ fontSize: 13 }}>{title}</span>
        <span className="muted block" style={{ fontSize: 11.5, lineHeight: 1.5 }}>{text}</span>
      </span>
      <input type="checkbox" name={name} className="switch" defaultChecked={defaultChecked} />
    </label>
  );
}

function SectionTitle({ title, text }: { title: string; text: string }) {
  return (
    <div className="mb-3">
      <h2 className="font-display font-bold" style={{ fontSize: 19 }}>{title}</h2>
      <p className="muted mt-1" style={{ fontSize: 12.5, lineHeight: 1.6 }}>{text}</p>
    </div>
  );
}

export function SettingsView({
  user,
  settings,
  initialTab,
  saqlandi,
}: {
  user: SettingsUser;
  settings: UserSettings;
  initialTab?: string;
  saqlandi?: boolean;
}) {
  const [tab, setTab] = useState(initialTab && TABS.some((item) => item.key === initialTab) ? initialTab : "korinish");
  const [theme, setTheme] = useState(settings.theme === "light" ? "light" : "dark");
  const [accent, setAccent] = useState(settings.accent);
  const [wallpaper, setWallpaper] = useState(settings.wallpaper);
  const [fontSize, setFontSize] = useState(settings.fontSize);
  const [bubbleRadius, setBubbleRadius] = useState(settings.bubbleRadius);
  const [animations, setAnimations] = useState(settings.animations);
  const [profileEmoji, setProfileEmoji] = useState(user.emoji);
  const [profileColor, setProfileColor] = useState(user.avatarColor);
  const [cleared, setCleared] = useState(false);
  const accentOption = ACCENTS.find((item) => item.key === accent) ?? ACCENTS[0];

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.anim = animations ? "on" : "off";
    root.style.setProperty("--accent", accentOption.color);
    root.style.setProperty("--accent-2", accentOption.color2);
    root.style.setProperty("--radius", `${bubbleRadius}px`);
    root.style.setProperty("--msg-font", `${fontSize}px`);
  }, [theme, animations, accentOption, bubbleRadius, fontSize]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center justify-between border-b line px-4 py-3" style={{ background: "var(--panel)" }}>
        <div>
          <h1 className="font-display font-bold" style={{ fontSize: 17 }}>Sozlamalar</h1>
          <p className="muted" style={{ fontSize: 11 }}>Har bir detalni o&apos;zingizga moslang</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="pill pill-accent"><Sparkles size={11} /> O&apos;zbekcha</span>
          <Link href="/profil" className="icon-btn" aria-label="Profil"><UserRound size={18} /></Link>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav className="hide-scrollbar hidden w-[214px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r line p-2.5 md:flex" style={{ background: "var(--panel)" }}>
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors"
                style={{
                  background: active ? "var(--accent-soft)" : "transparent",
                  color: active ? "var(--accent)" : "var(--text)",
                  fontSize: 13,
                  fontWeight: active ? 600 : 500,
                }}
              >
                <Icon size={16} />
                {item.label}
                <ChevronRight size={13} className="ml-auto" style={{ opacity: active ? 1 : 0.35 }} />
              </button>
            );
          })}
          <div className="mt-auto rounded-xl p-2.5" style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
            <div className="flex items-center gap-2">
              <LogoMark size={28} />
              <div>
                <div className="font-semibold" style={{ fontSize: 11.5 }}>50gram</div>
                <div className="muted" style={{ fontSize: 10 }}>v1.0 · barqaror</div>
              </div>
            </div>
          </div>
        </nav>

        <div className="min-w-0 flex-1">
          <div className="hide-scrollbar flex gap-1 overflow-x-auto border-b line p-2 md:hidden" style={{ background: "var(--panel)" }}>
            {TABS.map((item) => (
              <button key={item.key} type="button" onClick={() => setTab(item.key)} className={`tab-pill ${tab === item.key ? "active" : ""}`}>
                {item.label}
              </button>
            ))}
          </div>

          <div className="scroll-area h-[calc(100%-1px)] overflow-y-auto px-3 py-4 md:px-6">
            <div className="mx-auto w-full max-w-[720px] pb-8">
              {saqlandi ? (
                <div className="mb-3 flex items-center gap-2 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, #22c55e 14%, transparent)", color: "#61d99a", fontSize: 12.5 }}>
                  <Check size={14} /> Profil ma&apos;lumotlari saqlandi
                </div>
              ) : null}

              {tab === "hisob" ? (
                <div className="space-y-3">
                  <SectionTitle title="Hisob va qurilmalar" text="Hisobingiz xavfsizligi, faol qurilmalar va sessiyalar boshqaruvi." />
                  <div className="card p-4">
                    <div className="flex items-center gap-3">
                      <Avatar emoji={user.emoji} color={user.avatarColor} size={52} online label={user.name} />
                      <div className="min-w-0">
                        <div className="font-semibold" style={{ fontSize: 14 }}>{user.name}</div>
                        <div className="muted" style={{ fontSize: 12 }}>@{user.username} · {fmtPhone(user.phone)}</div>
                      </div>
                    </div>
                  </div>
                  <div className="card divide-y" style={{ borderColor: "var(--border)" }}>
                    <div className="flex items-center gap-3 p-3.5">
                      <Laptop size={17} style={{ color: "var(--accent)" }} />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold" style={{ fontSize: 12.5 }}>Shu brauzer · 50gram Web</div>
                        <div className="muted" style={{ fontSize: 11 }}>Faol sessiya · hozir</div>
                      </div>
                      <span className="pill pill-accent">Joriy</span>
                    </div>
                    <div className="flex items-center gap-3 p-3.5">
                      <Smartphone size={17} className="muted" />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold" style={{ fontSize: 12.5 }}>Telefon (demo)</div>
                        <div className="muted" style={{ fontSize: 11 }}>Oxirgi faollik: 2 kun oldin</div>
                      </div>
                      <span className="pill">Faol emas</span>
                    </div>
                  </div>
                  <div className="soft-card p-3.5">
                    <div className="flex items-center gap-2 font-semibold" style={{ fontSize: 12.5 }}>
                      <ShieldCheck size={15} style={{ color: "var(--accent)" }} /> Xavfsizlik
                    </div>
                    <p className="muted mt-1" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                      Sessiyalar imzolangan httpOnly cookie orqali saqlanadi. Parollar scrypt algoritmi bilan xeshlanadi va hech qachon ochiq holda saqlanmaydi.
                    </p>
                  </div>
                  <form action={chiqishAction}>
                    <button type="submit" className="btn btn-danger w-full">
                      <LogOut size={16} /> Hisobdan chiqish
                    </button>
                  </form>
                </div>
              ) : tab === "profil" ? (
                <div>
                  <SectionTitle title="Mening profilim" text="Ism, login, telefon va avatar — boshqa foydalanuvchilar ko'radigan ma'lumotlar." />
                  <form action={profilniYangilashAction} className="card space-y-3.5 p-4">
                    <div className="flex items-center gap-3">
                      <Avatar emoji={profileEmoji} color={profileColor} size={64} label={user.name} />
                      <div>
                        <div className="font-semibold" style={{ fontSize: 14 }}>{user.name}</div>
                        <div className="muted" style={{ fontSize: 12 }}>@{user.username}</div>
                        <div className="accent mt-0.5" style={{ fontSize: 11 }}>Avatar rangini va emoji tanlang</div>
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label" htmlFor="ism">Ism va familiya</label>
                        <input id="ism" name="name" className="input" defaultValue={user.name} required />
                      </div>
                      <div>
                        <label className="label" htmlFor="login">Login</label>
                        <input id="login" name="username" className="input" defaultValue={user.username} pattern="[a-zA-Z0-9_]+" required />
                      </div>
                    </div>
                    <div>
                      <label className="label" htmlFor="telefon">Telefon raqam</label>
                      <input id="telefon" name="phone" className="input" defaultValue={user.phone} />
                    </div>
                    <div>
                      <label className="label" htmlFor="bio">O&apos;zim haqimda</label>
                      <textarea id="bio" name="bio" className="textarea" rows={2} defaultValue={user.bio} maxLength={180} />
                    </div>
                    <div>
                      <span className="label">Avatar emoji</span>
                      <div className="flex flex-wrap gap-1">
                        {EMOJI_CHOICES.map((emoji) => (
                          <label key={emoji} className="relative cursor-pointer">
                            <input type="radio" name="emoji" value={emoji} checked={profileEmoji === emoji} onChange={() => setProfileEmoji(emoji)} className="peer sr-only" />
                            <span
                              className="grid h-9 w-9 place-items-center rounded-xl transition-all peer-checked:scale-105"
                              style={{
                                background: profileEmoji === emoji ? "var(--accent-soft)" : "var(--panel-2)",
                                border: `1.5px solid ${profileEmoji === emoji ? "var(--accent)" : "var(--border)"}`,
                                fontSize: 17,
                              }}
                            >
                              {emoji}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <span className="label">Avatar rangi</span>
                      <div className="flex flex-wrap gap-1.5">
                        {AVATAR_COLORS.map((color) => (
                          <label key={color} className="relative cursor-pointer">
                            <input type="radio" name="avatarColor" value={color} checked={profileColor === color} onChange={() => setProfileColor(color)} className="peer sr-only" />
                            <span
                              className="grid h-8 w-8 place-items-center rounded-full transition-transform peer-checked:scale-110"
                              style={{ background: color, outline: profileColor === color ? "2px solid var(--text)" : "none", outlineOffset: 2 }}
                            >
                              {profileColor === color ? <Check size={14} color="#fff" /> : null}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button type="submit" className="btn btn-primary"><Check size={16} /> Saqlash</button>
                      <Link href="/profil" className="btn btn-ghost">Profilni ko&apos;rish</Link>
                    </div>
                  </form>
                </div>
              ) : (
                <form action={sozlamalarniSaqlashAction}>
                  <input type="hidden" name="theme" value={theme} />
                  <input type="hidden" name="accent" value={accent} />
                  <input type="hidden" name="wallpaper" value={wallpaper} />
                  <input type="hidden" name="fontSize" value={fontSize} />
                  <input type="hidden" name="bubbleRadius" value={bubbleRadius} />
                  <input type="hidden" name="compactSidebar" value={settings.compactSidebar ? "true" : "false"} />

                  <div hidden={tab !== "korinish"}>
                    <SectionTitle title="Ko'rinish" text="Mavzu, ranglar, fon va shrift. O'zgarishlar darhol pastdagi ko'rinishda aks etadi." />
                    <div className="card p-3.5">
                      <span className="label">Mavzu</span>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { key: "dark", label: "Tungi rejim", icon: Moon, text: "Ko'zni charchatmaydi" },
                          { key: "light", label: "Kunduzgi rejim", icon: Sun, text: "Yorqin va tiniq" },
                        ].map((option) => {
                          const Icon = option.icon;
                          return (
                            <button
                              key={option.key}
                              type="button"
                              onClick={() => setTheme(option.key)}
                              className="flex items-center gap-2.5 rounded-xl p-2.5 text-left"
                              style={{
                                border: `1.5px solid ${theme === option.key ? "var(--accent)" : "var(--border)"}`,
                                background: theme === option.key ? "var(--accent-soft)" : "var(--panel-2)",
                              }}
                            >
                              <Icon size={18} style={{ color: theme === option.key ? "var(--accent)" : "var(--muted)" }} />
                              <span>
                                <span className="block font-semibold" style={{ fontSize: 12.5 }}>{option.label}</span>
                                <span className="muted block" style={{ fontSize: 10.5 }}>{option.text}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <span className="label mt-4">Asosiy rang</span>
                      <div className="flex flex-wrap gap-2">
                        {ACCENTS.map((option) => (
                          <button
                            key={option.key}
                            type="button"
                            onClick={() => setAccent(option.key)}
                            className="flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5"
                            style={{
                              border: `1.5px solid ${accent === option.key ? "var(--text)" : "var(--border)"}`,
                              background: accent === option.key ? "var(--panel-2)" : "transparent",
                              fontSize: 11.5,
                            }}
                            title={option.label}
                          >
                            <span className="grid h-6 w-6 place-items-center rounded-full" style={{ background: `linear-gradient(135deg, ${option.color}, ${option.color2})` }}>
                              {accent === option.key ? <Check size={12} color="#fff" /> : null}
                            </span>
                            {option.label}
                          </button>
                        ))}
                      </div>

                      <span className="label mt-4">Suhbat foni</span>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {WALLPAPERS.map((option) => (
                          <button
                            key={option.key}
                            type="button"
                            onClick={() => setWallpaper(option.key)}
                            className="overflow-hidden rounded-xl"
                            style={{ border: `1.5px solid ${wallpaper === option.key ? "var(--accent)" : "var(--border)"}` }}
                          >
                            <span className={`block h-12 w-full wp-${option.key}`} />
                            <span className="block truncate px-1 py-1" style={{ fontSize: 10, background: "var(--panel-2)" }}>{option.label}</span>
                          </button>
                        ))}
                      </div>

                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <div>
                          <span className="label flex items-center justify-between">
                            <span>Xabar shrifti</span>
                            <span className="accent" style={{ fontSize: 11 }}>{fontSize}px</span>
                          </span>
                          <input type="range" min={13} max={17} step={1} value={fontSize} onChange={(event) => setFontSize(Number(event.target.value))} className="w-full" style={{ accentColor: "var(--accent)" }} />
                          <div className="muted mt-1" style={{ fontSize: 10.5 }}>{FONT_SIZES.find((size) => size.value === fontSize)?.label ?? "Standart"}</div>
                        </div>
                        <div>
                          <span className="label flex items-center justify-between">
                            <span>Xabar burchagi</span>
                            <span className="accent" style={{ fontSize: 11 }}>{bubbleRadius}px</span>
                          </span>
                          <input type="range" min={6} max={24} step={1} value={bubbleRadius} onChange={(event) => setBubbleRadius(Number(event.target.value))} className="w-full" style={{ accentColor: "var(--accent)" }} />
                          <div className="muted mt-1" style={{ fontSize: 10.5 }}>Yumshoq yoki aniq burchaklar</div>
                        </div>
                      </div>

                      <span className="label mt-4">Xabarlar zichligi</span>
                      <div className="grid grid-cols-3 gap-2">
                        {DENSITIES.map((option) => (
                          <label key={option.key} className="option">
                            <input type="radio" name="density" value={option.key} defaultChecked={settings.density === option.key} className="peer sr-only" />
                            <span className="option-body items-center justify-center py-2 text-center" style={{ fontSize: 12 }}>{option.label}</span>
                          </label>
                        ))}
                      </div>

                      <div className="mt-3 flex items-center justify-between rounded-xl px-3 py-2.5" style={{ background: "var(--panel-2)" }}>
                        <span>
                          <span className="block font-semibold" style={{ fontSize: 12.5 }}>Animatsiyalar</span>
                          <span className="muted block" style={{ fontSize: 11 }}>Xabarlar va o&apos;tishlar jonli harakatlanadi</span>
                        </span>
                        <input type="checkbox" name="animations" value="true" checked={animations} onChange={(event) => setAnimations(event.target.checked)} className="switch" />
                      </div>

                      <div className="card mt-4 p-3" style={{ background: "var(--panel-2)" }}>
                        <div className="muted mb-2 flex items-center gap-1" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                          <Eye size={11} /> Ko&apos;rinish namunasi
                        </div>
                        <div className={`chat-bg wp-${wallpaper} rounded-xl p-3`}>
                          <div className="relative z-10 space-y-2">
                            <div className="flex justify-start">
                              <div className="bubble bubble-in px-3 py-1.5">Assalomu alaykum! Yangi ko&apos;rinish qanday? 👋</div>
                            </div>
                            <div className="flex justify-end">
                              <div className="bubble bubble-out px-3 py-1.5">Zo&apos;r ko&apos;rinadi! Tezligi ham ajoyib ⚡️</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div hidden={tab !== "bildirishnoma"}>
                    <SectionTitle title="Bildirishnomalar" text="Qaysi voqealar haqida xabar olishni o'zingiz hal qiling." />
                    <div className="card divide-y" style={{ borderColor: "var(--border)" }}>
                      <ToggleRow name="notifyMessages" title="Yangi xabarlar" text="Shaxsiy suhbat, guruh va kanallardan xabar" icon={MessageSquare} defaultChecked={settings.notifyMessages} />
                      <ToggleRow name="notifyCalls" title="Qo'ng'iroqlar" text="Kiruvchi ovozli va video qo'ng'iroqlar" icon={BellRing} defaultChecked={settings.notifyCalls} />
                      <ToggleRow name="notifyLive" title="Jonli efirlar" text="Obuna bo'lgan kanallar efirga chiqqanda" icon={Radio} defaultChecked={settings.notifyLive} />
                      <ToggleRow name="sounds" title="Ovozli signal" text="Har bir xabarda yumshoq ovoz" icon={Volume2} defaultChecked={settings.sounds} />
                      <ToggleRow name="translations" title="Avtomatik tarjima havolasi" text="Chet tilidagi xabarlarga tarjima tugmasi" icon={Type} defaultChecked={settings.translations} />
                    </div>
                  </div>

                  <div hidden={tab !== "maxfiylik"}>
                    <SectionTitle title="Maxfiylik va xavfsizlik" text="Kim sizni ko'rishi, yozishi va qo'ng'iroq qilishi mumkinligini boshqaring." />
                    <div className="card divide-y" style={{ borderColor: "var(--border)" }}>
                      <ToggleRow name="readReceipts" title="O'qilganlik belgisi" text="Xabarlaringiz o'qilganda ikki belgi ko'rsatiladi" icon={Check} defaultChecked={settings.readReceipts} />
                      <ToggleRow name="twoStep" title="Ikki bosqichli himoya" text="Qo'shimcha parol bilan hisobni himoyalash" icon={ShieldCheck} defaultChecked={settings.twoStep} />
                    </div>
                    <div className="card mt-3 space-y-3 p-3.5">
                      {[
                        { name: "showLastSeen", label: "Oxirgi faollikni ko'rish", defaultValue: settings.showLastSeen, options: [["hamma", "Hamma"], ["kontaktlar", "Faqat kontaktlar"], ["hech_kim", "Hech kim"]] },
                        { name: "whoCanCall", label: "Kim qo'ng'iroq qila oladi", defaultValue: settings.whoCanCall, options: [["hamma", "Hamma"], ["kontaktlar", "Faqat kontaktlar"], ["hech_kim", "Hech kim"]] },
                        { name: "whoCanMessage", label: "Kim xabar yubora oladi", defaultValue: settings.whoCanMessage, options: [["hamma", "Hamma"], ["kontaktlar", "Faqat kontaktlar"], ["hech_kim", "Faqat do'stlar"]] },
                      ].map((row) => (
                        <div key={row.name}>
                          <label className="label" htmlFor={row.name}>{row.label}</label>
                          <select id={row.name} name={row.name} className="select" defaultValue={row.defaultValue}>
                            {row.options.map(([value, label]) => (
                              <option key={value} value={value}>{label}</option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div hidden={tab !== "malumot"}>
                    <SectionTitle title="Ma'lumotlar va xotira" text="Media yuklab olish, xotira va keshni boshqarish." />
                    <div className="card divide-y" style={{ borderColor: "var(--border)" }}>
                      <ToggleRow name="autoDownload" title="Rasmlarni avtomatik yuklash" text="Wi-Fi tarmog'ida rasmlar darhol ko'rinadi" icon={Database} defaultChecked={settings.autoDownload} />
                      <ToggleRow name="saveToGallery" title="Galereyaga saqlash" text="Yuborilgan rasmlar qurilma galereyasiga saqlanadi" icon={Laptop} defaultChecked={settings.saveToGallery} />
                    </div>
                    <div className="card mt-3 p-3.5">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-semibold" style={{ fontSize: 12.5 }}>Kesh va vaqtinchalik fayllar</div>
                          <div className="muted" style={{ fontSize: 11 }}>Media keshi 24.6 MB · xabarlar 3.1 MB</div>
                        </div>
                        <button type="button" className="btn btn-ghost" style={{ height: 34 }} onClick={() => { setCleared(true); setTimeout(() => setCleared(false), 2600); }}>
                          <Trash2 size={14} /> Tozalash
                        </button>
                      </div>
                      {cleared ? <div className="mt-2" style={{ fontSize: 11.5, color: "#61d99a" }}>Kesh tozalandi ✓</div> : null}
                    </div>
                    <div className="soft-card mt-3 flex items-start gap-2 p-3" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                      <Info size={14} className="mt-0.5 shrink-0" style={{ color: "var(--accent)" }} />
                      50gram xabarlarni PostgreSQL/TiDB ma&apos;lumotlar bazasida saqlaydi. Rasmlar siqilgan holda yuboriladi — bu tezlikni oshiradi.
                    </div>
                    <div className="card mt-3 p-3.5">
                      <div className="font-semibold" style={{ fontSize: 12.5 }}>Platforma integratsiyasi</div>
                      <p className="muted mt-0.5" style={{ fontSize: 10.5 }}>GitHub + TiDB Cloud + Cloudflare uchun tayyor konfiguratsiya</p>
                      <div className="mt-2.5 space-y-2">
                        {[
                          { title: "GitHub", text: "CI workflow, himoyalangan main branch", value: "Tayyor" },
                          { title: "TiDB Cloud", text: "MySQL sxema · docs/tidb-schema.sql", value: "Tayyor" },
                          { title: "Cloudflare", text: "Workers + R2 + Calls/Stream namunasi", value: "Tayyor" },
                          { title: "Ma'lumotlar bazasi", text: "Drizzle ORM · indekslangan so'rovlar", value: "Faol" },
                        ].map((row) => (
                          <div key={row.title} className="flex items-center gap-2.5">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "#2ecc71" }} />
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium" style={{ fontSize: 11.5 }}>{row.title}</span>
                              <span className="muted block" style={{ fontSize: 10 }}>{row.text}</span>
                            </span>
                            <span className="pill pill-accent" style={{ height: 20, fontSize: 9.5 }}>{row.value}</span>
                          </div>
                        ))}
                      </div>
                      <p className="muted mt-2.5" style={{ fontSize: 10, lineHeight: 1.6 }}>
                        Ushbu preview PostgreSQL&apos;da ishlaydi. TiDB Cloud va Cloudflare&apos;ga chiqarish bo&apos;yicha to&apos;liq yo&apos;riqnoma README va docs/DEPLOY.md fayllarida.
                      </p>
                    </div>
                  </div>

                  <div hidden={tab !== "efir"}>
                    <SectionTitle title="Jonli efir sozlamalari" text="Efir sifati, yozib olish va bildirishnomalar." />
                    <div className="card p-3.5">
                      <label className="label" htmlFor="streamQuality">Efir sifati</label>
                      <select id="streamQuality" name="streamQuality" className="select" defaultValue={settings.streamQuality}>
                        <option value="720p">720p · tejamkor</option>
                        <option value="1080p">1080p · tavsiya etiladi</option>
                        <option value="avtomatik">Avtomatik · tarmoqqa moslashadi</option>
                      </select>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <div className="soft-card p-2.5">
                          <Video size={15} style={{ color: "var(--accent)" }} />
                          <div className="mt-1 font-semibold" style={{ fontSize: 12 }}>Kamera va mikrofon</div>
                          <div className="muted" style={{ fontSize: 10.5 }}>Efir boshlashda ruxsat so&apos;raladi</div>
                        </div>
                        <div className="soft-card p-2.5">
                          <Mic size={15} style={{ color: "var(--accent)" }} />
                          <div className="mt-1 font-semibold" style={{ fontSize: 12 }}>Ovozni boshqarish</div>
                          <div className="muted" style={{ fontSize: 10.5 }}>Efir davomida mikrofonni o&apos;chirish mumkin</div>
                        </div>
                      </div>
                    </div>
                    <div className="card mt-3 divide-y" style={{ borderColor: "var(--border)" }}>
                      <ToggleRow name="streamNotify" title="Efir bildirishnomasi" text="Obunachilarga avtomatik xabar yuborilsin" icon={Radio} defaultChecked={settings.streamNotify} />
                      <ToggleRow name="streamRecord" title="Efirni yozib olish" text="Yakunlangandan so'ng yozuv kanalda qoladi" icon={Video} defaultChecked={settings.streamRecord} />
                    </div>
                    <Link href="/jonli" className="btn btn-soft mt-3 w-full"><Radio size={15} /> Jonli efirlar bo&apos;limi</Link>
                  </div>

                  <div hidden={tab !== "til"}>
                    <SectionTitle title="Til va mintaqa" text="50gram to'liq o'zbek tilida ishlaydi. Interfeys, sanalar va bildirishnomalar o'zbek tilida." />
                    <div className="card p-3.5">
                      <div className="flex items-center gap-2.5 rounded-xl p-2.5" style={{ background: "var(--accent-soft)", border: "1px solid color-mix(in srgb, var(--accent) 40%, transparent)" }}>
                        <span className="grid h-9 w-9 place-items-center rounded-lg" style={{ background: "var(--panel)" }}>🇺🇿</span>
                        <div className="flex-1">
                          <div className="font-semibold" style={{ fontSize: 13 }}>O&apos;zbekcha (lotin)</div>
                          <div className="muted" style={{ fontSize: 11 }}>Asosiy va yagona interfeys tili</div>
                        </div>
                        <Check size={17} style={{ color: "var(--accent)" }} />
                      </div>
                      <div className="muted mt-3 space-y-1" style={{ fontSize: 11.5, lineHeight: 1.7 }}>
                        <div className="flex items-center gap-1.5"><Monitor size={12} /> Vaqt formati: 24 soat · dd.mm.yyyy</div>
                        <div className="flex items-center gap-1.5"><Type size={12} /> Alifbo: lotin · o&apos;zbek kirill matni avtomatik lotinga o&apos;giriladi</div>
                        <div className="flex items-center gap-1.5"><Wallpaper size={12} /> Valyuta: so&apos;m (UZS)</div>
                      </div>
                    </div>
                    <div className="soft-card mt-3 p-3" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                      Boshqa tillar rejasi: ruscha va inglizcha. Hozircha 50gram faqat o&apos;zbek tilida — bu tarjima xatolarini kamaytiradi va interfeysni yanada tez qiladi.
                    </div>
                  </div>

                  <div className="sticky bottom-0 mt-4 flex items-center justify-end gap-2 border-t line pt-3" style={{ background: "var(--panel)" }}>
                    <Link href="/suhbatlar" className="btn btn-ghost">Bekor qilish</Link>
                    <SaveButton />
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";
import { ensureMeshCapacity } from "@/lib/mesh";
import { ensureLegacyImport } from "@/lib/legacy";
import { publicHealth } from "@/lib/vault";
import { HeroVisual } from "@/components/HeroVisual";
import { Icon } from "@/components/icons";
import { formatCount } from "@/lib/client";
import { isolate } from "@/modules/registry";

export const dynamic = "force-dynamic";

const BENTO = [
  {
    tag: "Yozishmalar",
    title: "Chat, guruh va kanallar",
    body: "Shaxsiy suhbat, guruh, kanal — javob berish, yo'naltirish, reaksiya, tahrirlash, o'chirish, o'qilganlik belgilari va «yozmoqda…» indikatori bilan.",
    icon: "chat" as const,
    span: "lg:col-span-3 lg:row-span-2",
  },
  {
    tag: "Lenta",
    title: "Feed, Stories va izohlar",
    body: "24 soatlik stories, layk, izoh, joylashuv, hashtag va chiroyli profil sahifalari.",
    icon: "image" as const,
    span: "lg:col-span-3",
  },
  {
    tag: "Video",
    title: "Vertikal Shorts lentasi",
    body: "Silliq o'tishli video oqim, musiqa, ko'rishlar va avtomatik ijro.",
    icon: "shorts" as const,
    span: "lg:col-span-2",
  },
  {
    tag: "Maxfiylik",
    title: "Shifrlangan aloqa",
    body: "Yozishmalaringiz shifrlangan holda uzatiladi va saqlanadi.",
    icon: "lock" as const,
    span: "lg:col-span-2",
  },
  {
    tag: "Barqarorlik",
    title: "Yuklama oshsa ham tez",
    body: "Tizim quvvatni o'zi kengaytiradi — siz sezmaysiz.",
    icon: "bolt" as const,
    span: "lg:col-span-2",
  },
];

const CALL_POINTS = [
  { icon: "phone" as const, t: "Ovoz har doim ustuvor", d: "Tarmoq yomonlashsa video sifati pasayadi, lekin ovoz uzilmaydi — gapirishda davom etasiz." },
  { icon: "refresh" as const, t: "O'zini o'zi tiklaydi", d: "Uzilish aniqlansa, qo'ng'iroq siz sezmagan holda qayta ulanadi." },
  { icon: "layers" as const, t: "Ekran ulashish", d: "Qo'ng'iroq davomida ekran, kamera va mikrofonni bir bosishda almashtiring." },
  { icon: "sparkle" as const, t: "Cheksiz quvvat", d: "Qo'ng'iroqlar soni oshganda uzatish quvvati avtomatik kengayadi — limit yo'q." },
];

const SETTINGS_GROUPS = [
  { icon: "palette" as const, title: "Ko'rinish", items: ["4 ta tema", "8 aksent rangi", "5 chat foni", "Shisha (glass) effekti", "Shrift o'lchami 85–125%", "Zichlik rejimi"] },
  { icon: "lock" as const, title: "Maxfiylik", items: ["Yopiq profil", "Oxirgi faollik", "Kim yoza oladi", "O'qilganlik belgilari", "Ikki bosqichli himoya"] },
  { icon: "bell" as const, title: "Bildirishnomalar", items: ["Shaxsiy / guruh / kanal", "Ovoz va vibratsiya", "Xabar mazmunini yashirish", "Tungi rejim"] },
  { icon: "bolt" as const, title: "Ulanish", items: ["Sinxronizatsiya", "Xavfsiz saqlash", "Traffik tejash", "Video avto-ijro", "Aqlli tiklash"] },
];

export default async function LandingPage() {
  const health = await isolate("core", publicHealth, {
    status: "degraded",
    headline: "Tizim tekshirilmoqda",
    responseMs: 0,
    callResponseMs: 0,
    uptimePct: 0,
    callQuality: 98,
    protection: "Shifrlangan",
    community: 0,
    activity: 0,
    services: [],
    assurance: ["Tizim holati hozircha cheklangan — birozdan so'ng qayta urinib ko'ring."],
  });

  return (
    <div className="min-h-screen">
      {/* NAV */}
      <header className="sticky top-0 z-50 border-b backdrop-blur-xl" style={{ borderColor: "var(--border)", background: "color-mix(in srgb, var(--bg) 78%, transparent)" }}>
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-5 py-3">
          <Link href="/" className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-50gram.png" alt="50gram logotipi" width={40} height={40} className="h-10 w-10 rounded-full object-cover" style={{ boxShadow: "0 4px 18px rgba(212, 175, 55, 0.35)" }} />
            <span className="font-display text-lg font-medium tracking-tight">
              50gram<span style={{ color: "var(--accent)" }}>.</span>
            </span>
          </Link>
          <nav className="ml-6 hidden items-center gap-1 text-sm lg:flex">
            {[
              ["#imkoniyatlar", "Imkoniyatlar"],
              ["#qongiroqlar", "Qo'ng'iroqlar"],
              ["#maxfiylik", "Maxfiylik"],
              ["#sozlamalar", "Sozlamalar"],
            ].map(([href, label]) => (
              <a key={href} href={href} className="rounded-lg px-3 py-2 font-medium transition-colors hover:bg-surface-2" style={{ color: "var(--text-dim)" }}>
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <a href="/login" className="btn btn-ghost hidden sm:inline-flex">Kirish</a>
            <a href="/register" className="btn btn-primary">
              Bepul boshlash
              <Icon name="chevron" size={15} />
            </a>
          </div>
        </div>
      </header>

      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="grid-noise absolute inset-0 -z-10 opacity-40" />
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-14 lg:grid-cols-[1.05fr_0.95fr] lg:pb-24 lg:pt-20">
          <div className="rise">
            <span className="chip" style={{ borderColor: "color-mix(in srgb,var(--accent) 40%, transparent)", color: "var(--accent)" }}>
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75" style={{ background: "var(--accent)" }} />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full" style={{ background: "var(--accent)" }} />
              </span>
              {health.headline} · {health.responseMs} ms javob
            </span>
            <h1 className="mt-5 font-medium leading-none" style={{ fontSize: "clamp(2.6rem, 6.4vw, 4.6rem)" }}>
              O'zbekistonning
              <br />
              <span style={{ color: "var(--accent)" }}>№1 super</span>-messenjeri
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed" style={{ color: "var(--text-dim)" }}>
              <strong style={{ color: "var(--text)" }}>50gram</strong> — yozishma, guruh va kanallar, feed va stories, vertikal shorts
              hamda barqaror ovozli va video qo'ng'iroqlar bitta ilovada. Chiroyli, tez va maxfiy.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a href="/register" className="btn btn-primary !px-5 !py-3 !text-base">
                Hisob ochish — 30 soniya
                <Icon name="chevron" size={16} />
              </a>
              <a href="/login" className="btn !px-5 !py-3 !text-base">
                <Icon name="phone" size={15} />
                Telefon bilan kirish
              </a>
              <a href="/api/download/apk" className="btn !px-5 !py-3 !text-base" title="Android APK">
                <Icon name="cube" size={15} />
                Android APK
              </a>
            </div>

            <dl className="mt-9 grid max-w-2xl grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
              {[
                { k: "Jamoa", v: formatCount(health.community) },
                { k: "Yozishma va post", v: formatCount(health.activity) },
                { k: "Javob tezligi", v: `${health.responseMs} ms` },
                { k: "Barqarorlik", v: `${health.uptimePct}%` },
              ].map((s) => (
                <div key={s.k}>
                  <dt className="text-xs uppercase tracking-[0.09em]" style={{ color: "var(--text-mute)" }}>{s.k}</dt>
                  <dd className="font-display text-2xl font-medium tabular-nums">{s.v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative">
            <div className="absolute -inset-8 -z-10 hidden lg:block">
              <div className="absolute inset-0 rounded-full opacity-70 blur-3xl" style={{ background: "radial-gradient(50% 50% at 60% 40%, color-mix(in srgb,var(--gold) 26%, transparent), transparent 70%)" }} />
              <div className="spinslow absolute inset-6 rounded-full border" style={{ borderColor: "color-mix(in srgb,var(--gold) 22%, transparent)" }} />
            </div>
            {/* Nur yaltirab o'tadigan hero rasm */}
            <div className="shine-wrap relative mx-auto w-full max-w-110 overflow-hidden rounded-bubble border" style={{ borderColor: "rgba(212, 175, 55, 0.45)", boxShadow: "0 30px 80px rgba(0, 0, 0, 0.45)" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/hero-50gram.jpg" alt="50gram — o'zbek super-messenteri" className="block w-full object-cover" />
              <span className="shine-sweep" aria-hidden="true" />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-4 pb-3 pt-8 text-center">
                <span className="font-display text-base font-medium text-white">50gram — barcha muloqot bitta ilovada</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* BENTO */}
      <section id="imkoniyatlar" className="mx-auto max-w-7xl px-5 py-16">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em]" style={{ color: "var(--accent)" }}>Bitta ilova — uch dunyo</p>
            <h2 className="mt-2 font-medium" style={{ fontSize: "clamp(1.8rem, 3.6vw, 2.6rem)" }}>Hamma narsa joyida. Hech narsa kesilmagan.</h2>
          </div>
          <p className="max-w-md text-sm" style={{ color: "var(--text-dim)" }}>
            Yozishma, lenta va qisqa videolar bir joyda — ilova bo'ylab qidiruv, bildirishnomalar va sozlamalar ham yagona.
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-6">
          {BENTO.map((b, i) => (
            <article key={b.title} className={`card group relative overflow-hidden p-6 transition-transform duration-300 hover:-translate-y-1 ${b.span}`} style={{ animation: `rise .5s ${i * 0.06}s both` }}>
              <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100" style={{ background: "color-mix(in srgb,var(--accent) 30%, transparent)" }} />
              <span className="grid h-11 w-11 place-items-center rounded-xl" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>
                <Icon name={b.icon} size={20} />
              </span>
              <p className="mt-4 text-xs font-medium uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>{b.tag}</p>
              <h3 className="mt-1.5 text-xl font-medium">{b.title}</h3>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-dim)" }}>{b.body}</p>
              {i === 0 && (
                <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                  {["Javob berish va yo'naltirish", "Emoji reaksiyalar", "Guruh rollari: egasi/admin", "O'qildi ✓✓ belgilari", "Yozmoqda… indikatori", "Xabarni tahrirlash/o'chirish"].map((f) => (
                    <li key={f} className="flex items-center gap-2" style={{ color: "var(--text-dim)" }}>
                      <span style={{ color: "var(--accent)" }}><Icon name="check" size={14} /></span>
                      {f}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </div>
      </section>

      {/* CALLS */}
      <section id="qongiroqlar" className="border-y py-20" style={{ borderColor: "var(--border)", background: "color-mix(in srgb, var(--bg-2) 55%, transparent)" }}>
        <div className="mx-auto max-w-7xl px-5">
          <div className="grid items-center gap-10 lg:grid-cols-[1fr_0.9fr]">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.14em]" style={{ color: "var(--accent)" }}>Qo'ng'iroqlar</p>
              <h2 className="mt-2 font-medium leading-tight" style={{ fontSize: "clamp(1.9rem, 4vw, 2.8rem)" }}>Video muzlamaydi. Ovoz yo'qolmaydi.</h2>
              <p className="mt-4 text-base leading-relaxed" style={{ color: "var(--text-dim)" }}>
                Aloqa yomonlashganda 50gram sifatni o'zi moslaydi: avval ovoz kanalini saqlaydi, keyin videoni tiklaydi. Uzilish bo'lsa,
                qo'ng'iroq o'z-o'zidan qayta ulanadi — siz hech narsa qilmaysiz.
              </p>
              <div className="mt-7 space-y-3">
                {CALL_POINTS.map((f) => (
                  <div key={f.t} className="flex gap-3">
                    <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>
                      <Icon name={f.icon} size={17} />
                    </span>
                    <div>
                      <p className="text-sm font-medium">{f.t}</p>
                      <p className="text-sm" style={{ color: "var(--text-dim)" }}>{f.d}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card relative overflow-hidden p-6">
              <div className="absolute inset-0 -z-10 opacity-70" style={{ background: "radial-gradient(70% 70% at 70% 20%, color-mix(in srgb,var(--accent) 18%, transparent), transparent 70%)" }} />
              <div className="flex items-center gap-3">
                <span className="relative grid h-14 w-14 place-items-center rounded-2xl" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>
                  <span className="pulsering absolute inset-0 rounded-2xl" />
                  <Icon name="video" size={24} />
                </span>
                <div>
                  <p className="text-sm font-medium">Jonli qo'ng'iroq sifati</p>
                  <p className="text-xs" style={{ color: "var(--text-mute)" }}>o'rtacha {health.callResponseMs} ms javob</p>
                </div>
                <span className="ml-auto font-display text-3xl font-medium" style={{ color: "var(--accent)" }}>{health.callQuality}</span>
              </div>

              <div className="mt-5 space-y-3">
                {[
                  ["Ovoz kanali", 99, "ustuvor"],
                  ["Video oqimi", 92, "adaptiv"],
                  ["Ulanish barqarorligi", health.uptimePct > 99 ? 99 : health.uptimePct, "kuzatilmoqda"],
                ].map(([k, v, note]) => (
                  <div key={String(k)}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-medium">{k}</span>
                      <span style={{ color: "var(--text-mute)" }}>{note} · {v}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
                      <span className="block h-full rounded-full" style={{ width: `${v}%`, background: "linear-gradient(90deg,var(--accent),var(--accent-2))" }} />
                    </div>
                  </div>
                ))}
              </div>

              <p className="mt-5 flex items-center gap-2 text-xs" style={{ color: "var(--text-dim)" }}>
                <Icon name="shield" size={14} style={{ color: "var(--accent)" }} />
                Aqlli tiklash doim faol — uzilishlarni tizim o'zi bartaraf etadi.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* PRIVACY */}
      <section id="maxfiylik" className="mx-auto max-w-7xl px-5 py-20">
        <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em]" style={{ color: "var(--accent)" }}>Maxfiylik</p>
            <h2 className="mt-2 font-medium leading-tight" style={{ fontSize: "clamp(1.9rem, 4vw, 2.8rem)" }}>Sizning siringiz — sizniki</h2>
            <p className="mt-4 text-base leading-relaxed" style={{ color: "var(--text-dim)" }}>
              Kim sizga yoza olishini, oxirgi faollikingizni ko'rishini va profilingizni kim kuzatishini o'zingiz belgilaysiz.
              Ichki tizim tafsilotlari esa hech qachon ochiqlanmaydi.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {health.assurance.map((a, i) => (
              <div key={a} className="card flex items-start gap-3 p-4" style={{ animation: `rise .5s ${i * 0.07}s both` }}>
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl" style={{ background: "color-mix(in srgb,var(--accent) 14%, transparent)", color: "var(--accent)" }}>
                  <Icon name="lock" size={15} />
                </span>
                <p className="text-sm leading-relaxed" style={{ color: "var(--text-dim)" }}>{a}</p>
              </div>
            ))}
            <div className="card flex items-start gap-3 p-4 sm:col-span-2">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl" style={{ background: "color-mix(in srgb,var(--accent) 14%, transparent)", color: "var(--accent)" }}>
                <Icon name="users" size={15} />
              </span>
              <div>
                <p className="text-sm font-medium">Nazorat sizda</p>
                <p className="mt-0.5 text-xs" style={{ color: "var(--text-dim)" }}>
                  Yopiq profil, «faqat kuzatuvchilarim yoza oladi», o'qilganlik belgilarini o'chirish, ikki bosqichli himoya va
                  hisobni bir zumda butunlay o'chirish.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SETTINGS */}
      <section id="sozlamalar" className="border-y py-20" style={{ borderColor: "var(--border)", background: "color-mix(in srgb, var(--bg-2) 55%, transparent)" }}>
        <div className="mx-auto max-w-7xl px-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.14em]" style={{ color: "var(--accent)" }}>Sozlamalar</p>
              <h2 className="mt-2 font-medium" style={{ fontSize: "clamp(1.8rem, 3.6vw, 2.6rem)" }}>Har bir piksel sizniki</h2>
            </div>
            <p className="max-w-md text-sm" style={{ color: "var(--text-dim)" }}>
              30 dan ortiq parametr: tema, aksent, fon, shrift, maxfiylik, bildirishnoma va ulanish rejimlari — hammasi bir zumda qo'llanadi.
            </p>
          </div>

          <div className="mt-9 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {SETTINGS_GROUPS.map((g, i) => (
              <div key={g.title} className="card p-5" style={{ animation: `rise .5s ${i * 0.07}s both` }}>
                <div className="flex items-center gap-2.5">
                  <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>
                    <Icon name={g.icon} size={17} />
                  </span>
                  <h3 className="text-sm font-medium">{g.title}</h3>
                </div>
                <ul className="mt-3 space-y-1.5 text-sm" style={{ color: "var(--text-dim)" }}>
                  {g.items.map((it) => (
                    <li key={it} className="flex items-start gap-2">
                      <span className="mt-2 h-1 w-1 shrink-0 rounded-full" style={{ background: "var(--accent)" }} />
                      {it}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-7xl px-5 py-20">
        <div className="card relative overflow-hidden px-7 py-12 text-center sm:px-14">
          <div className="absolute inset-0 -z-10 opacity-60" style={{ background: "radial-gradient(70% 120% at 50% 0%, color-mix(in srgb,var(--accent) 22%, transparent), transparent 70%)" }} />
          <h2 className="mx-auto max-w-2xl font-medium leading-tight" style={{ fontSize: "clamp(1.9rem, 4.2vw, 3rem)" }}>
            Birinchi xabaringiz <span style={{ color: "var(--accent)" }}>{health.responseMs} ms</span> da yetib boradi.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-sm" style={{ color: "var(--text-dim)" }}>
            Ro'yxatdan o'tish bepul: telefon raqamingizni kiriting, tasdiqlash kodi darhol keladi va 30 soniyada tayyor.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <a href="/register" className="btn btn-primary !px-6 !py-3 !text-base">Hisob ochish</a>
            <a href="/login" className="btn !px-6 !py-3 !text-base">Telefon bilan kirish</a>
          </div>
        </div>
      </section>

      {/* ANDROID APK */}
      <section id="apk" className="mx-auto max-w-7xl px-5 pb-20">
        <div className="card grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em]" style={{ color: "var(--accent)" }}>Android uchun</p>
            <h2 className="mt-2 font-medium" style={{ fontSize: "clamp(1.6rem, 3vw, 2.2rem)" }}>50gram ilovasini telefoningizga o'rnating</h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed" style={{ color: "var(--text-dim)" }}>
              To'liq ekranli, tez va qulay Android ilovasi: kamera va mikrofon bilan video qo'ng'iroqlar, fayl yuklash,
              bildirishnomalar va oflayn kesh. APK to'g'ridan-to'g'ri yuklab olinadi — Play Market kutish shart emas.
            </p>
            <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
              {["To'liq ekran (immersive) rejim", "Kamera/mikrofon — video qo'ng'iroqlar", "Fayl va rasm yuklash", "Tashqi havolalar brauzerda", "Android 7.0+ (minSdk 24)", "Hajmi ~4 MB, reklamasiz"].map((f) => (
                <li key={f} className="flex items-center gap-2" style={{ color: "var(--text-dim)" }}>
                  <span style={{ color: "var(--accent)" }}><Icon name="check" size={14} /></span>{f}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap gap-3">
              <a href="/api/download/apk" className="btn btn-primary !px-5 !py-3 !text-base">
                <Icon name="cube" size={16} /> APK yuklab olish
              </a>
              <span className="self-center text-xs" style={{ color: "var(--text-mute)" }}>
                O'rnatishda «Noma'lum manbalar»ga ruxsat bering
              </span>
            </div>
          </div>
          <div className="relative grid place-items-center rounded-2xl p-6" style={{ background: "radial-gradient(70% 70% at 50% 30%, color-mix(in srgb,var(--accent) 16%, transparent), transparent 70%)", border: "1px solid var(--border)" }}>
            <div className="relative h-75 w-40 overflow-hidden rounded-bubble border-2" style={{ borderColor: "var(--border-strong)", background: "var(--overlay-bg)" }}>
              <span className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full" style={{ background: "var(--surface-3)" }} />
              <div className="absolute inset-x-0 top-8 flex items-center gap-2 px-3">
                <span className="grid h-7 w-7 place-items-center rounded-full font-display text-xs font-medium" style={{ background: "linear-gradient(135deg,var(--accent),var(--accent-2))", color: "var(--accent-ink)" }}>50</span>
                <span className="text-xs font-medium text-white/85">50gram</span>
              </div>
              <div className="absolute inset-x-2 top-16 space-y-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <span key={i} className="block h-8 rounded-xl" style={{ background: i % 2 ? "color-mix(in srgb,var(--accent) 22%, transparent)" : "rgba(255,255,255,.07)", width: `${70 + i * 6}%` }} />
                ))}
              </div>
              <div className="absolute inset-x-0 bottom-0 flex justify-around py-2" style={{ background: "rgba(255,255,255,.05)" }}>
                {["chat", "feed", "shorts", "phone", "settings"].map((n) => (
                  <span key={n} className="text-white/70"><Icon name={n as "chat"} size={14} /></span>
                ))}
              </div>
            </div>
            <p className="mt-4 text-xs" style={{ color: "var(--text-mute)" }}>versiya 2.0.0 · universal (arm64/armeabi/x86)</p>
          </div>
        </div>
      </section>

      <footer className="border-t" style={{ borderColor: "var(--border)" }}>
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-10 md:flex-row md:items-center">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-sm font-display text-sm font-medium" style={{ background: "linear-gradient(135deg,var(--accent),var(--accent-2))", color: "var(--accent-ink)" }}>
              50
            </span>
            <span className="font-display font-medium">gram.</span>
            <span className="text-xs" style={{ color: "var(--text-mute)" }}>© {new Date().getFullYear()} · Toshkent</span>
          </div>
          <div className="flex flex-wrap gap-5 text-xs md:ml-auto" style={{ color: "var(--text-dim)" }}>
            <a href="#imkoniyatlar" className="hover:text-accent">Imkoniyatlar</a>
            <a href="#qongiroqlar" className="hover:text-accent">Qo'ng'iroqlar</a>
            <a href="#maxfiylik" className="hover:text-accent">Maxfiylik</a>
            <a href="#apk" className="hover:text-accent">Android APK</a>
            <a href="/login" className="hover:text-accent">Kirish</a>
            <a href="/register" className="hover:text-accent">Ro'yxatdan o'tish</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

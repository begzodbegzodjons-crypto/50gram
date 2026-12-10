import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowRight,
  BadgeCheck,
  Cloud,
  Database,
  GitBranch,
  KeyRound,
  Megaphone,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { db } from "@/db";
import { users } from "@/db/schema";
import { ensureSeed } from "@/db/seed";
import { getSessionUser } from "@/lib/auth";
import { Avatar } from "@/components/Avatar";
import { DemoAccountList, DemoLoginButton, LoginForm } from "@/components/auth/LoginForm";
import { LogoMark, Wordmark } from "@/components/Logo";
import { APP } from "@/lib/constants";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kirish",
  description: "50gram messenjeriga kirish yoki yangi hisob yaratish.",
};

const FEATURES = [
  { icon: Video, title: "Video va ovozli qo'ng'iroq", text: "Kamera va mikrofon bilan to'liq ekranli qo'ng'iroqlar." },
  { icon: Radio, title: "Jonli efir", text: "Kanal va guruhlarda real vaqtda efirga chiqing." },
  { icon: Users, title: "Guruhlar va kanallar", text: "Cheksiz a'zolar, adminlar va boshqaruv vositalari." },
  { icon: Sparkles, title: "Keng sozlamalar", text: "Mavzu, rang, shrift, fon, maxfiylik — hammasi sizga mos." },
  { icon: Zap, title: "Yashin tezligida", text: "Server komponentlar va optimallashtirilgan so'rovlar." },
  { icon: ShieldCheck, title: "Xavfsiz sessiya", text: "scrypt parol xeshi va imzolangan httpOnly cookie." },
];

const DEMO_ORDER = ["ismoil", "behruz", "nodira", "sardor", "dilnoza", "jasur", "kamola"];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ xato?: string; royxat?: string; login?: string }>;
}) {
  void ensureSeed();
  const user = await getSessionUser({ allowDemo: false });
  if (user) redirect("/suhbatlar");
  const params = await searchParams;
  const isRegister = params.royxat === "1";

  let demoAccounts: Array<{ id: number; username: string; name: string; emoji: string; avatarColor: string; bio: string; verified: boolean }> = [];
  try {
    const allUsers = await db
      .select({
        id: users.id,
        username: users.username,
        name: users.name,
        emoji: users.emoji,
        avatarColor: users.avatarColor,
        bio: users.bio,
        verified: users.verified,
      })
      .from(users);
    demoAccounts = [...allUsers]
    .filter((account) => DEMO_ORDER.includes(account.username))
    .sort((a, b) => DEMO_ORDER.indexOf(a.username) - DEMO_ORDER.indexOf(b.username))
    .slice(0, 5);
  } catch {
    // TiDB throttling yoki seed jarayoni — sahifa baribir ochiladi
    demoAccounts = [];
  }

  return (
    <div className="auth-shell min-h-dvh w-full px-4 py-6 md:px-8 md:py-10">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-8 lg:grid-cols-[1.05fr_0.95fr]">
        <section className="fade-in">
          <div className="flex items-center gap-3">
            <LogoMark size={52} />
            <div>
              <Wordmark size={30} className="block" />
              <span className="muted" style={{ fontSize: 11.5, letterSpacing: "0.08em", textTransform: "uppercase" }}>
                O&apos;zbek tilidagi messenjer
              </span>
            </div>
          </div>

          <h1 className="mt-7 font-display font-extrabold leading-[1.05]" style={{ fontSize: "clamp(34px, 5vw, 54px)" }}>
            Muloqot. Tezlik.
            <br />
            <span style={{ background: "linear-gradient(100deg, var(--accent), #a78bfa)", WebkitBackgroundClip: "text", color: "transparent" }}>
              50 gramm ortiqcha narsa yo&apos;q.
            </span>
          </h1>
          <p className="muted mt-4 max-w-xl" style={{ fontSize: 14.5, lineHeight: 1.7 }}>
            50gram — guruhlar, kanallar, video qo&apos;ng&apos;iroqlar va jonli efirlar uchun yagona professional messenjer.
            Har bir detal o&apos;zbek tilida, har bir sozlama sizga moslashadi.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div key={feature.title} className="soft-card flex items-start gap-2.5 p-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                    <Icon size={15} />
                  </span>
                  <div>
                    <div className="font-semibold" style={{ fontSize: 12.5 }}>{feature.title}</div>
                    <div className="muted mt-0.5" style={{ fontSize: 11.5, lineHeight: 1.5 }}>{feature.text}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            <span className="pill"><GitBranch size={12} /> GitHub</span>
            <span className="pill"><Database size={12} /> TiDB Cloud</span>
            <span className="pill"><Cloud size={12} /> Cloudflare</span>
            <span className="pill pill-accent"><Zap size={12} /> 24 ms javob</span>
            <span className="pill"><BadgeCheck size={12} /> v{APP.version}</span>
          </div>
        </section>

        <section className="auth-card rounded-3xl p-5 md:p-6 fade-in">
          <DemoLoginButton />

          <div className="mt-4 flex rounded-xl p-1" style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
            <Link href="/kirish" className={`flex-1 rounded-lg py-2 text-center ${!isRegister ? "font-semibold" : "muted"}`} style={{ fontSize: 13, background: !isRegister ? "var(--panel)" : "transparent", boxShadow: !isRegister ? "var(--shadow)" : "none" }}>
              Kirish
            </Link>
            <Link href="/kirish?royxat=1" className={`flex-1 rounded-lg py-2 text-center ${isRegister ? "font-semibold" : "muted"}`} style={{ fontSize: 13, background: isRegister ? "var(--panel)" : "transparent", boxShadow: isRegister ? "var(--shadow)" : "none" }}>
              Ro&apos;yxatdan o&apos;tish
            </Link>
          </div>

          {params.xato ? (
            <div className="mt-3 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, #ef4444 16%, transparent)", color: "#ff9b9b", fontSize: 12.5, lineHeight: 1.5 }}>
              {params.xato}
            </div>
          ) : null}

          {!isRegister ? (
            <>
              <h2 className="mt-4 font-display font-bold" style={{ fontSize: 20 }}>Hisobingizga kiring</h2>
              <p className="muted mt-1" style={{ fontSize: 12.5 }}>Login (yoki telefon) va parolni kiriting.</p>

              <LoginForm />

              <div className="my-4 flex items-center gap-3">
                <span className="h-px flex-1" style={{ background: "var(--border)" }} />
                <span className="muted" style={{ fontSize: 11 }}>Demo hisoblar · parol: {APP.demoPassword}</span>
                <span className="h-px flex-1" style={{ background: "var(--border)" }} />
              </div>

              {demoAccounts.length === 0 ? (
                <div className="rounded-xl px-3 py-2.5" style={{ background: "var(--panel-2)", border: "1px solid var(--border)", fontSize: 12 }}>
                  Demo hisoblar hali tayyorlanmoqda. Yuqoridagi <b>«Demo hisobga bir bosishda kirish»</b> tugmasidan foydalaning.
                </div>
              ) : (
                <DemoAccountList accounts={demoAccounts} />
              )}

              <div className="mt-3 rounded-xl px-3 py-2" style={{ background: "var(--panel-2)", border: "1px solid var(--border)", fontSize: 10.8, lineHeight: 1.6 }}>
                Kirish ishlamayaptimi? Yuqoridagi yashil <b>«Demo hisobga bir bosishda kirish»</b> tugmasini bosing — u cookie sozlamalaridan qat&apos;i nazar ishlaydi. So&apos;ngra <Link href="/suhbatlar" className="accent font-semibold">to&apos;g&apos;ridan-to&apos;g&apos;ri suhbatlarga o&apos;tish</Link> ham mumkin.
              </div>
            </>
          ) : (
            <>
              <h2 className="mt-4 font-display font-bold" style={{ fontSize: 20 }}>Yangi hisob yaratish</h2>
              <p className="muted mt-1" style={{ fontSize: 12.5 }}>Ismingiz, loginingiz va telefon raqamingizni kiriting.</p>
              <form method="post" action="/api/royxat" className="mt-4 space-y-3">
                <div>
                  <label className="label" htmlFor="ism">Ism va familiya</label>
                  <input id="ism" name="ism" className="input" placeholder="Aziza Rahimova" required />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="label" htmlFor="yangi-login">Login</label>
                    <input id="yangi-login" name="login" className="input" placeholder="aziza" pattern="[a-zA-Z0-9_]+" required />
                  </div>
                  <div>
                    <label className="label" htmlFor="telefon">Telefon</label>
                    <input id="telefon" name="telefon" className="input" placeholder="901234567" required />
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="yangi-parol">Parol</label>
                  <input id="yangi-parol" name="parol" type="password" className="input" placeholder="Kamida 4 belgi" minLength={4} required />
                </div>
                <button type="submit" className="btn btn-primary w-full" style={{ height: 44 }}>
                  Hisob yaratish <ArrowRight size={16} />
                </button>
                <p className="muted" style={{ fontSize: 10.5, lineHeight: 1.6 }}>
                  Hisob yaratish orqali 50gram foydalanish shartlari va maxfiylik siyosatiga rozilik bildirasiz.
                </p>
              </form>
            </>
          )}

          <div className="mt-4 flex items-center justify-center gap-3 border-t line pt-3">
            <span className="muted flex items-center gap-1" style={{ fontSize: 10.5 }}><Megaphone size={11} /> Kanallar</span>
            <span className="muted flex items-center gap-1" style={{ fontSize: 10.5 }}><Radio size={11} /> Jonli efir</span>
            <span className="muted flex items-center gap-1" style={{ fontSize: 10.5 }}><Video size={11} /> Qo&apos;ng&apos;iroq</span>
          </div>
        </section>
      </div>

      <footer className="mx-auto mt-8 flex max-w-6xl flex-wrap items-center justify-between gap-2 border-t line pt-4">
        <span className="muted" style={{ fontSize: 11 }}>
          © {new Date().getFullYear()} 50gram · Barcha huquqlar himoyalangan
        </span>
        <span className="muted" style={{ fontSize: 11 }}>
          Next.js · Drizzle ORM · TiDB Cloud · Cloudflare
        </span>
      </footer>
    </div>
  );
}

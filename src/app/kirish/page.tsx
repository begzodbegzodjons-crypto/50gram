import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import {
  BadgeCheck,
  Megaphone,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { KirishClient } from "@/components/auth/KirishClient";
import { LogoMark, Wordmark } from "@/components/Logo";
import { APP } from "@/lib/constants";

/**
 * STATIK sahifa: har qanday holatda bir xil render bo'ladi (URL parametrlari
 * KirishClient klientida o'qiladi). Shu tufayli prerender qilinadi va CDN
 * asset qatlamidan xizmat qiladi — kirish sahifasi hech qachon server CPU
 * limitiga tekib 503 bermaydi, ochilishi ham zudlik bilan bo'ladi.
 */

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
  { icon: ShieldCheck, title: "Xavfsiz sessiya", text: "Imzolangan httpOnly cookie va tasdiqlash kodli kirish." },
];

export default function LoginPage() {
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
            <span className="pill pill-accent"><Zap size={12} /> Tez va xavfsiz</span>
            <span className="pill"><ShieldCheck size={12} /> Shifrlangan qo&apos;ng&apos;iroqlar</span>
            <span className="pill"><BadgeCheck size={12} /> v{APP.version}</span>
          </div>
        </section>

        <section className="auth-card rounded-3xl p-5 md:p-6 fade-in">
          <Suspense fallback={<div className="muted" style={{ fontSize: 12 }}>Yuklanmoqda…</div>}>
            <KirishClient />
          </Suspense>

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
          Tez · xavfsiz · o&apos;zbek tilida
        </span>
      </footer>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, BadgeCheck, Check, Info, Megaphone, Radio } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { Avatar } from "@/components/Avatar";
import { AVATAR_COLORS, CHAT_EMOJI_CHOICES } from "@/lib/constants";
import { kanalYaratishAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Yangi kanal" };

export default async function NewChannelPage({ searchParams }: { searchParams: Promise<{ xato?: string }> }) {
  await requireUser();
  const params = await searchParams;

  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-4 py-5 md:px-8 md:py-8">
        <div className="flex items-center gap-2">
          <Link href="/suhbatlar" className="icon-btn" aria-label="Orqaga"><ArrowLeft size={19} /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-bold" style={{ fontSize: 22 }}>Yangi kanal</h1>
            <p className="muted" style={{ fontSize: 12 }}>Obunachilarga yangilik va postlar tarqating</p>
          </div>
          <span className="pill pill-accent"><Megaphone size={11} /> Kanal</span>
        </div>

        {params.xato ? (
          <div className="mt-3 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, #ef4444 14%, transparent)", color: "#ff9b9b", fontSize: 12.5 }}>{params.xato}</div>
        ) : null}

        <form action={kanalYaratishAction} className="mt-4 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
          <div className="space-y-3">
            <div className="card space-y-3 p-4">
              <div>
                <label className="label" htmlFor="title">Kanal nomi</label>
                <input id="title" name="title" className="input" placeholder="Masalan: Texnologiyalar" maxLength={140} required />
              </div>
              <div>
                <label className="label" htmlFor="username">Kanal havolasi</label>
                <div className="flex items-center gap-2">
                  <span className="muted" style={{ fontSize: 12 }}>50gram.uz/</span>
                  <input id="username" name="username" className="input" placeholder="masalan: sport_uz" pattern="[a-zA-Z0-9_ ]+" />
                </div>
                <p className="field-hint">Faqat lotin harflari, raqamlar va pastki chiziq.</p>
              </div>
              <div>
                <label className="label" htmlFor="description">Kanal tavsifi</label>
                <textarea id="description" name="description" className="textarea" rows={3} placeholder="Kanal nima haqida ekanini qisqacha yozing." maxLength={400} />
              </div>
              <div>
                <span className="label">Kanal belgisi</span>
                <div className="flex flex-wrap gap-1">
                  {CHAT_EMOJI_CHOICES.map((emoji, index) => (
                    <label key={emoji} className="option">
                      <input type="radio" name="emoji" value={emoji} defaultChecked={index === 2} className="sr-only" />
                      <span className="option-body items-center justify-center" style={{ padding: 6, width: 36, height: 36, fontSize: 17 }}>{emoji}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <span className="label">Kanal rangi</span>
                <div className="flex flex-wrap gap-1.5">
                  {AVATAR_COLORS.map((color, index) => (
                    <label key={color} className="option">
                      <input type="radio" name="avatarColor" value={color} defaultChecked={index === 1} className="sr-only" />
                      <span className="option-body items-center justify-center" style={{ padding: 5 }}>
                        <span style={{ width: 22, height: 22, borderRadius: 999, background: color, display: "block" }} />
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button type="submit" className="btn btn-primary"><Check size={16} /> Kanalni yaratish</button>
              <Link href="/suhbatlar" className="btn btn-ghost">Bekor qilish</Link>
            </div>
          </div>

          <aside className="space-y-3">
            <div className="card p-4">
              <div className="muted mb-2 flex items-center gap-1.5" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                <Megaphone size={11} /> Ko&apos;rinishi
              </div>
              <div className="flex items-center gap-3 rounded-xl p-2.5" style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
                <Avatar emoji="📢" color="#8b5cf6" size={46} label="Kanal" />
                <div>
                  <div className="flex items-center gap-1 font-semibold" style={{ fontSize: 13 }}>
                    Kanal nomi <BadgeCheck size={12} style={{ color: "var(--accent)" }} />
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>@kanal_havolasi · 1 obunachi</div>
                </div>
              </div>
              <ul className="muted mt-3 space-y-1.5" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                <li>• Postlarni faqat siz va adminlar joylaysiz</li>
                <li>• Obunachilar javob yoza olmaydi</li>
                <li>• Kanaldan jonli efir boshlash mumkin</li>
                <li>• Rasm, fayl va to&apos;lov kvitansiyalari</li>
              </ul>
            </div>
            <div className="soft-card flex items-start gap-2 p-3" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
              <Radio size={14} className="mt-0.5 shrink-0" style={{ color: "var(--accent)" }} />
              Kanal jonli efirini yoqish uchun kanal ichidagi <b>Jonli</b> tugmasidan foydalaning.
            </div>
            <div className="soft-card flex items-start gap-2 p-3" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
              <Info size={14} className="mt-0.5 shrink-0" style={{ color: "var(--accent)" }} />
              Havola band bo&apos;lsa ham kanal yaratiladi, keyin sozlamalardan o&apos;zgartirish mumkin.
            </div>
          </aside>
        </form>
      </div>
    </div>
  );
}

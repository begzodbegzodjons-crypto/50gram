import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Check, Info, Users } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDiscoverUsers } from "@/lib/data";
import { Avatar } from "@/components/Avatar";
import { AVATAR_COLORS, CHAT_EMOJI_CHOICES } from "@/lib/constants";
import { guruhYaratishAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Yangi guruh" };

export default async function NewGroupPage({ searchParams }: { searchParams: Promise<{ xato?: string }> }) {
  const user = await requireUser();
  const [people, params] = await Promise.all([getDiscoverUsers(user.id), searchParams]);

  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-4 py-5 md:px-8 md:py-8">
        <div className="flex items-center gap-2">
          <Link href="/suhbatlar" className="icon-btn" aria-label="Orqaga"><ArrowLeft size={19} /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-bold" style={{ fontSize: 22 }}>Yangi guruh</h1>
            <p className="muted" style={{ fontSize: 12 }}>Do&apos;stlaringizni yig&apos;ing va muloqotni boshlang</p>
          </div>
          <span className="pill pill-accent"><Users size={11} /> Guruh</span>
        </div>

        {params.xato ? (
          <div className="mt-3 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, #ef4444 14%, transparent)", color: "#ff9b9b", fontSize: 12.5 }}>{params.xato}</div>
        ) : null}

        <form action={guruhYaratishAction} className="mt-4 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
          <div className="space-y-3">
            <div className="card space-y-3 p-4">
              <div>
                <label className="label" htmlFor="title">Guruh nomi</label>
                <input id="title" name="title" className="input" placeholder="Masalan: Oyu qizlar’ klubi" maxLength={140} required />
              </div>
              <div>
                <label className="label" htmlFor="description">Tavsif</label>
                <textarea id="description" name="description" className="textarea" rows={3} placeholder="Guruh nima haqida? A'zolarga qisqa ma'lumot bering." maxLength={400} />
              </div>
              <div>
                <span className="label">Guruh belgisi</span>
                <div className="flex flex-wrap gap-1">
                  {CHAT_EMOJI_CHOICES.map((emoji, index) => (
                    <label key={emoji} className="option">
                      <input type="radio" name="emoji" value={emoji} defaultChecked={index === 1} className="sr-only" />
                      <span className="option-body items-center justify-center" style={{ padding: 6, width: 36, height: 36, fontSize: 17 }}>{emoji}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <span className="label">Guruh rangi</span>
                <div className="flex flex-wrap gap-1.5">
                  {AVATAR_COLORS.map((color, index) => (
                    <label key={color} className="option">
                      <input type="radio" name="avatarColor" value={color} defaultChecked={index === 0} className="sr-only" />
                      <span className="option-body items-center justify-center" style={{ padding: 5 }}>
                        <span style={{ width: 22, height: 22, borderRadius: 999, background: color, display: "block" }} />
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b line px-4 py-2.5">
                <span className="font-semibold" style={{ fontSize: 13 }}>A&apos;zolarni tanlang</span>
                <span className="muted" style={{ fontSize: 11 }}>{people.length} foydalanuvchi</span>
              </div>
              <div className="grid max-h-[360px] gap-1 overflow-y-auto scroll-area p-2 sm:grid-cols-2">
                {people.map((person) => (
                  <label key={person.userId} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-[var(--hover)]">
                    <input type="checkbox" name="azolar" value={person.userId} className="h-4 w-4" style={{ accentColor: "var(--accent)" }} />
                    <Avatar emoji={person.emoji} color={person.avatarColor} size={32} online={person.online} label={person.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium" style={{ fontSize: 12.5 }}>{person.name}</span>
                      <span className="muted block truncate" style={{ fontSize: 10.5 }}>@{person.username}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button type="submit" className="btn btn-primary"><Check size={16} /> Guruhni yaratish</button>
              <Link href="/suhbatlar" className="btn btn-ghost">Bekor qilish</Link>
            </div>
          </div>

          <aside className="space-y-3">
            <div className="card p-4">
              <div className="muted mb-2 flex items-center gap-1.5" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                <Users size={11} /> Ko&apos;rinishi
              </div>
              <div className="flex items-center gap-3 rounded-xl p-2.5" style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
                <Avatar emoji="👥" color="#3b9bff" size={46} label="Guruh" />
                <div>
                  <div className="font-semibold" style={{ fontSize: 13 }}>Guruh nomi</div>
                  <div className="muted" style={{ fontSize: 11 }}>Siz + tanlangan a&apos;zolar</div>
                </div>
              </div>
              <ul className="muted mt-3 space-y-1.5" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                <li>• Guruhda barcha a&apos;zolar yozishi mumkin</li>
                <li>• Siz guruh egasi va admini bo&apos;lasiz</li>
                <li>• Guruh ichida jonli efir boshlash mumkin</li>
                <li>• Video va ovozli qo&apos;ng&apos;iroqlar mavjud</li>
              </ul>
            </div>
            <div className="soft-card flex items-start gap-2 p-3" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
              <Info size={14} className="mt-0.5 shrink-0" style={{ color: "var(--accent)" }} />
              Guruh yaratilgandan so&apos;ng a&apos;zolar qo&apos;shish, admin tayinlash va efir boshlash mumkin.
            </div>
          </aside>
        </form>
      </div>
    </div>
  );
}

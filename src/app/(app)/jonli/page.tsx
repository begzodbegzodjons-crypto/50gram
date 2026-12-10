import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Clock, Eye, Info, Mic, Radio, Settings2, Sparkles, Users, Video } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getLiveStreams, getMyChatOptions, getSettings } from "@/lib/data";
import { Avatar } from "@/components/Avatar";
import { fmtCount, fmtChatTime } from "@/lib/format";
import { efirBoshlashAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Jonli efirlar" };

const COVERS = [
  { url: "https://images.pexels.com/photos/26150608/pexels-photo-26150608.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=627&w=1200", label: "Texnika va gadjetlar" },
  { url: "https://images.pexels.com/photos/25809255/pexels-photo-25809255.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=627&w=1200", label: "Taqdimot zali" },
  { url: "https://images.pexels.com/photos/6253172/pexels-photo-6253172.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800", label: "Sport mashg'uloti" },
  { url: "https://images.pexels.com/photos/6612383/pexels-photo-6612383.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=627&w=1200", label: "Ish jarayoni" },
];

export default async function LivePage({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string; xato?: string }>;
}) {
  const user = await requireUser();
  const [streams, options, settings, params] = await Promise.all([
    getLiveStreams(),
    getMyChatOptions(user.id),
    getSettings(user.id),
    searchParams,
  ]);
  const active = streams.filter((stream) => stream.status === "jonli");
  const ended = streams.filter((stream) => stream.status !== "jonli");
  const manageable = options.filter((option) => option.role === "egasi" || option.role === "admin");
  const preselected = params.chat ? Number(params.chat) : manageable[0]?.id;

  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-5 md:px-8 md:py-8">
        <div className="flex items-center gap-2">
          <Link href="/suhbatlar" className="icon-btn md:hidden" aria-label="Orqaga"><ArrowLeft size={19} /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-bold" style={{ fontSize: 22 }}>Jonli efirlar</h1>
            <p className="muted" style={{ fontSize: 12 }}>Kanal va guruhlarda real vaqtda efirga chiqing</p>
          </div>
          <span className="pill pill-live"><Radio size={11} /> {active.length} jonli</span>
        </div>

        {params.xato ? (
          <div className="mt-3 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, #ef4444 14%, transparent)", color: "#ff9b9b", fontSize: 12.5 }}>{params.xato}</div>
        ) : null}

        {active.length > 0 ? (
          <section className="mt-4 grid gap-3 md:grid-cols-2">
            {active.map((stream) => (
              <Link key={stream.id} href={`/jonli/${stream.slug}`} className="card group overflow-hidden transition-transform hover:-translate-y-0.5">
                <div className="relative h-40 w-full overflow-hidden">
                  {stream.coverUrl ? (
                    <img src={stream.coverUrl} alt={stream.title} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                  ) : (
                    <div className="h-full w-full" style={{ background: "linear-gradient(135deg, var(--accent), #8b5cf6)" }} />
                  )}
                  <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.75))" }} />
                  <div className="absolute left-2.5 top-2.5 flex gap-1.5">
                    <span className="pill pill-live"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> Jonli</span>
                    <span className="pill" style={{ background: "rgba(0,0,0,.45)", color: "#fff" }}><Eye size={11} /> {fmtCount(stream.viewers)}</span>
                  </div>
                  <div className="absolute inset-x-2.5 bottom-2 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white" style={{ fontSize: 14 }}>{stream.title}</div>
                      <div className="flex items-center gap-1.5 text-white/75" style={{ fontSize: 11 }}>
                        <Avatar emoji={stream.hostEmoji} color={stream.hostColor} size={18} label={stream.hostName} />
                        {stream.hostName} · {stream.chatTitle}
                      </div>
                    </div>
                    <span className="pill" style={{ background: "rgba(255,255,255,.18)", color: "#fff", fontSize: 10 }}>{stream.quality}</span>
                  </div>
                </div>
              </Link>
            ))}
          </section>
        ) : (
          <div className="card mt-4 flex flex-col items-center gap-2 px-6 py-8 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
              <Radio size={24} />
            </span>
            <h2 className="font-display font-semibold" style={{ fontSize: 16 }}>Hozircha jonli efir yo&apos;q</h2>
            <p className="muted max-w-md" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
              Quyidagi shakl orqali birinchi bo&apos;lib efirga chiqing. Guruh yoki kanalni tanlang, mavzuni yozing va «Efirni boshlash» tugmasini bosing.
            </p>
          </div>
        )}

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <form action={efirBoshlashAction} className="card space-y-3 p-4">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg" style={{ background: "linear-gradient(135deg, #ff4d5a, #c81e34)", color: "#fff" }}>
                <Radio size={15} />
              </span>
              <div>
                <h2 className="font-semibold" style={{ fontSize: 13.5 }}>Efirni boshlash</h2>
                <p className="muted" style={{ fontSize: 11 }}>Kanal yoki guruhni tanlang</p>
              </div>
            </div>

            {manageable.length === 0 ? (
              <div className="rounded-xl px-3 py-2.5" style={{ background: "var(--panel-2)", border: "1px solid var(--border)", fontSize: 12 }}>
                Efir boshlash uchun avval guruh yoki kanal yarating (siz egasi bo&apos;lishingiz kerak).
                <div className="mt-2 flex gap-2">
                  <Link href="/yangi/kanal" className="btn btn-primary" style={{ height: 32, fontSize: 11.5 }}>Kanal ochish</Link>
                  <Link href="/yangi/guruh" className="btn btn-ghost" style={{ height: 32, fontSize: 11.5 }}>Guruh ochish</Link>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label className="label" htmlFor="chatId">Qayerda efirga chiqasiz?</label>
                  <select id="chatId" name="chatId" className="select" defaultValue={preselected}>
                    {manageable.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.emoji} {option.title} · {option.kind === "kanal" ? "kanal" : "guruh"}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="title">Efir mavzusi</label>
                  <input id="title" name="title" className="input" placeholder="Masalan: 50gram 1.0 taqdimoti" maxLength={160} required />
                </div>
                <div>
                  <label className="label" htmlFor="description">Qisqa tavsif</label>
                  <textarea id="description" name="description" className="textarea" rows={2} placeholder="Efirda nimalar bo'ladi?" maxLength={500} />
                </div>
                <div>
                  <span className="label">Muqova rasmi</span>
                  <div className="grid grid-cols-2 gap-2">
                    {COVERS.map((cover) => (
                      <label key={cover.url} className="option">
                        <input type="radio" name="coverUrl" value={cover.url} defaultChecked={cover.label === "Taqdimot zali"} className="sr-only" />
                        <span className="option-body overflow-hidden p-0">
                          <img src={cover.url} alt={cover.label} className="h-16 w-full object-cover" />
                          <span className="px-1.5 py-1" style={{ fontSize: 10 }}>{cover.label}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="quality">Sifat</label>
                  <select id="quality" name="quality" className="select" defaultValue={settings.streamQuality}>
                    <option value="720p">720p · tejamkor</option>
                    <option value="1080p">1080p · tavsiya etiladi</option>
                    <option value="avtomatik">Avtomatik</option>
                  </select>
                </div>
                <button type="submit" className="btn btn-primary w-full"><Video size={16} /> Efirni boshlash</button>
                <p className="muted" style={{ fontSize: 10.5, lineHeight: 1.6 }}>
                  Efir boshlangach kamera va mikrofonga ruxsat so&apos;raladi. Ruxsat bermasangiz ham efir kanalda ko&apos;rinadi.
                </p>
              </>
            )}
          </form>

          <div className="space-y-3">
            <section className="card p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 font-semibold" style={{ fontSize: 13 }}>
                  <Clock size={14} style={{ color: "var(--accent)" }} /> Yaqin efirlar
                </h2>
                <span className="muted" style={{ fontSize: 11 }}>{ended.length} ta</span>
              </div>
              {ended.length === 0 ? (
                <p className="muted" style={{ fontSize: 12 }}>Arxiv bo&apos;sh.</p>
              ) : (
                <div className="space-y-1.5">
                  {ended.map((stream) => (
                    <Link key={stream.id} href={`/jonli/${stream.slug}`} className="flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-[var(--hover)]">
                      <div className="h-11 w-16 shrink-0 overflow-hidden rounded-lg" style={{ background: "var(--panel-2)" }}>
                        {stream.coverUrl ? <img src={stream.coverUrl} alt={stream.title} className="h-full w-full object-cover" /> : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium" style={{ fontSize: 12 }}>{stream.title}</div>
                        <div className="muted flex items-center gap-1.5" style={{ fontSize: 10.5 }}>
                          <Avatar emoji={stream.hostEmoji} color={stream.hostColor} size={14} label={stream.hostName} />
                          {stream.hostName} · {fmtCount(stream.peakViewers)} ko&apos;rish
                        </div>
                      </div>
                      <span className="muted shrink-0" style={{ fontSize: 10 }}>{fmtChatTime(stream.startedAt)}</span>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="card p-4">
              <h2 className="flex items-center gap-1.5 font-semibold" style={{ fontSize: 13 }}>
                <Settings2 size={14} style={{ color: "var(--accent)" }} /> Efir sozlamalari
              </h2>
              <div className="muted mt-2 space-y-1.5" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                <div className="flex items-center gap-1.5"><Video size={12} /> Sifat: {settings.streamQuality}</div>
                <div className="flex items-center gap-1.5"><Mic size={12} /> Mikrofon: ruxsat so&apos;raladi</div>
                <div className="flex items-center gap-1.5"><Users size={12} /> Tomoshabinlar: real vaqtda</div>
                <div className="flex items-center gap-1.5"><Sparkles size={12} /> Bildirishnoma: {settings.streamNotify ? "yoniq" : "o'chirilgan"}</div>
              </div>
              <Link href="/sozlamalar?tab=efir" className="btn btn-soft mt-3 w-full" style={{ height: 34 }}>
                <Settings2 size={14} /> Sozlamalarni ochish
              </Link>
            </section>

            <div className="soft-card flex items-start gap-2 p-3" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
              <Info size={14} className="mt-0.5 shrink-0" style={{ color: "var(--accent)" }} />
              Demo muhitda kamera oqimi faqat sizning qurilmangizda ko&apos;rinadi. Ishlab chiqarishda Cloudflare Stream yoki WebRTC SFU ulanadi — batafsil README&apos;da.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

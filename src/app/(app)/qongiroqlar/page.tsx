import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Clock, Phone, PhoneMissed, Video, PhoneCall, Radio, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getCallsForUser, getUsersForCall } from "@/lib/data";
import { Avatar } from "@/components/Avatar";
import { fmtChatTime, fmtDurationUz } from "@/lib/format";
import { qongiroqBoshlashAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Qo'ng'iroqlar" };

export default async function CallsPage() {
  const user = await requireUser();
  const [calls, people] = await Promise.all([getCallsForUser(user.id), getUsersForCall(user.id)]);
  const totalSeconds = calls.reduce((total, call) => total + call.duration, 0);
  const missed = calls.filter((call) => call.status === "o_tkazildi" || call.status === "rad").length;

  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-5 md:px-8 md:py-8">
        <div className="flex items-center gap-2">
          <Link href="/suhbatlar" className="icon-btn md:hidden" aria-label="Orqaga"><ArrowLeft size={19} /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-bold" style={{ fontSize: 22 }}>Qo&apos;ng&apos;iroqlar</h1>
            <p className="muted" style={{ fontSize: 12 }}>Video va ovozli qo&apos;ng&apos;iroqlar tarixi</p>
          </div>
          <span className="pill pill-accent"><Sparkles size={11} /> Kamera va mikrofon</span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { label: "Jami qo'ng'iroq", value: calls.length, icon: PhoneCall },
            { label: "O'tkazib yuborilgan", value: missed, icon: PhoneMissed },
            { label: "Umumiy vaqt", value: `${Math.round(totalSeconds / 60)} daq`, icon: Clock },
          ].map((stat) => (
            <div key={stat.label} className="card px-3 py-2.5">
              <stat.icon size={14} style={{ color: "var(--accent)" }} />
              <div className="mt-1 font-display font-bold" style={{ fontSize: 18 }}>{stat.value}</div>
              <div className="muted" style={{ fontSize: 10.5 }}>{stat.label}</div>
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <section className="card overflow-hidden">
            <div className="border-b line px-4 py-2.5">
              <h2 className="font-semibold" style={{ fontSize: 13 }}>Tarix</h2>
            </div>
            <div className="divide-y" style={{ borderColor: "var(--border)" }}>
              {calls.length === 0 ? (
                <p className="muted p-4" style={{ fontSize: 12.5 }}>Hali qo&apos;ng&apos;iroq qilinmagan. O&apos;ng tomondan boshlang.</p>
              ) : (
                calls.map((call) => {
                  const isMissed = call.status === "o_tkazildi";
                  const isDeclined = call.status === "rad";
                  const failed = isMissed || isDeclined;
                  return (
                    <div key={call.id} className="flex flex-wrap items-center gap-2.5 px-3 py-2.5">
                      <Avatar emoji={call.emoji} color={call.avatarColor} size={38} label={call.title} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold" style={{ fontSize: 12.5 }}>{call.title}</span>
                          {call.kind === "video" ? <Video size={12} className="muted" /> : <Phone size={12} className="muted" />}
                        </div>
                        <div className="muted flex items-center gap-1" style={{ fontSize: 10.5, color: failed ? "#ff9b9b" : undefined }}>
                          {failed ? <PhoneMissed size={11} /> : call.outgoing ? <ArrowUpRight size={11} /> : <Phone size={11} />}
                          {isMissed ? (call.outgoing ? "Javob berilmadi" : "Siz o'tkazib yubordingiz") : isDeclined ? "Rad etilgan" : call.outgoing ? "Chiquvchi" : "Kiruvchi"}
                          {call.duration > 0 ? ` · ${fmtDurationUz(call.duration)}` : ""}
                        </div>
                      </div>
                      <span className="muted shrink-0" style={{ fontSize: 10.5 }}>{fmtChatTime(call.at)}</span>
                      <div className="flex gap-1">
                        <form action={qongiroqBoshlashAction}>
                          <input type="hidden" name="chatId" value={call.chatId} />
                          <input type="hidden" name="kind" value="ovoz" />
                          <button type="submit" className="icon-btn" style={{ width: 30, height: 30 }} aria-label="Qayta qo'ng'iroq"><Phone size={15} /></button>
                        </form>
                        <form action={qongiroqBoshlashAction}>
                          <input type="hidden" name="chatId" value={call.chatId} />
                          <input type="hidden" name="kind" value="video" />
                          <button type="submit" className="icon-btn" style={{ width: 30, height: 30 }} aria-label="Video qo'ng'iroq"><Video size={16} /></button>
                        </form>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="border-b line px-4 py-2.5">
              <h2 className="font-semibold" style={{ fontSize: 13 }}>Yangi qo&apos;ng&apos;iroq</h2>
              <p className="muted" style={{ fontSize: 11 }}>Video yoki ovozli qo&apos;ng&apos;iroqni tanlang</p>
            </div>
            <div className="max-h-[520px] divide-y overflow-y-auto scroll-area" style={{ borderColor: "var(--border)" }}>
              {people.map((person) => (
                <div key={person.userId} className="flex items-center gap-2.5 px-3 py-2">
                  <Avatar emoji={person.emoji} color={person.avatarColor} size={36} online={person.online} label={person.name} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold" style={{ fontSize: 12.5 }}>{person.name}</div>
                    <div className="muted truncate" style={{ fontSize: 10.5 }}>{person.online ? "online" : `@${person.username}`}</div>
                  </div>
                  <form action={qongiroqBoshlashAction}>
                    <input type="hidden" name="peerId" value={person.userId} />
                    <input type="hidden" name="kind" value="ovoz" />
                    <button type="submit" className="icon-btn" style={{ width: 30, height: 30 }} aria-label="Ovozli"><Phone size={15} /></button>
                  </form>
                  <form action={qongiroqBoshlashAction}>
                    <input type="hidden" name="peerId" value={person.userId} />
                    <input type="hidden" name="kind" value="video" />
                    <button type="submit" className="btn btn-primary" style={{ height: 30, padding: "0 9px", fontSize: 11 }} aria-label="Video">
                      <Video size={14} />
                    </button>
                  </form>
                </div>
              ))}
            </div>
            <div className="border-t line p-3">
              <Link href="/jonli" className="btn btn-ghost w-full" style={{ height: 34 }}>
                <Radio size={14} /> Jonli efirga o&apos;tish
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

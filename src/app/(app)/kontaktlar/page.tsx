import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, BadgeCheck, MessageSquarePlus, Phone, Plus, Search, UserPlus, Users, Video } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getContactsForUser, getDiscoverUsers } from "@/lib/data";
import { Avatar } from "@/components/Avatar";
import {
  barchaKontaktlarniQoshishAction,
  kontaktQoshishAction,
  qongiroqBoshlashAction,
  yangiSuhbatAction,
} from "@/lib/actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Kontaktlar" };

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ saqlandi?: string; xato?: string }>;
}) {
  const user = await requireUser();
  const [contacts, discover, params] = await Promise.all([
    getContactsForUser(user.id),
    getDiscoverUsers(user.id),
    searchParams,
  ]);
  const suggestions = discover.filter((person) => !person.isContact);

  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-4 py-5 md:px-8 md:py-8">
        <div className="flex items-center gap-2">
          <Link href="/suhbatlar" className="icon-btn md:hidden" aria-label="Orqaga"><ArrowLeft size={19} /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-bold" style={{ fontSize: 22 }}>Kontaktlar</h1>
            <p className="muted" style={{ fontSize: 12 }}>{contacts.length} ta aloqa · {suggestions.length} ta tavsiya</p>
          </div>
          <form action={barchaKontaktlarniQoshishAction}>
            <button type="submit" className="btn btn-soft" style={{ height: 36 }}>
              <UserPlus size={15} /> Hammasini qo&apos;shish
            </button>
          </form>
        </div>

        {params.saqlandi ? (
          <div className="mt-3 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, #22c55e 14%, transparent)", color: "#61d99a", fontSize: 12.5 }}>
            Barcha foydalanuvchilar kontaktlarga qo&apos;shildi ✓
          </div>
        ) : null}
        {params.xato ? (
          <div className="mt-3 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, #ef4444 14%, transparent)", color: "#ff9b9b", fontSize: 12.5 }}>
            {params.xato}
          </div>
        ) : null}

        <div className="mt-4 flex items-center gap-2 rounded-xl px-3 py-2" style={{ background: "var(--panel)", border: "1px solid var(--border)" }}>
          <Search size={15} className="muted" />
          <span className="muted" style={{ fontSize: 12 }}>Kontaktni tezda topish uchun chapdagi qidiruvdan foydalaning</span>
        </div>

        <section className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 font-semibold" style={{ fontSize: 13 }}>
              <Users size={15} style={{ color: "var(--accent)" }} /> Mening kontaktlarim
            </h2>
          </div>
          <div className="card divide-y" style={{ borderColor: "var(--border)" }}>
            {contacts.length === 0 ? (
              <p className="muted p-4" style={{ fontSize: 12.5 }}>Hali kontakt qo&apos;shilmagan. Pastdan yangi aloqa qo&apos;shing.</p>
            ) : (
              contacts.map((contact) => (
                <div key={contact.userId} className="flex flex-wrap items-center gap-2.5 p-2.5">
                  <Avatar emoji={contact.emoji} color={contact.avatarColor} size={42} online={contact.online} label={contact.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="truncate font-semibold" style={{ fontSize: 13 }}>{contact.name}</span>
                      {contact.verified ? <BadgeCheck size={12} style={{ color: "var(--accent)" }} /> : null}
                    </div>
                    <div className="muted" style={{ fontSize: 11 }}>
                      @{contact.username} · {contact.online ? "online" : contact.bio || "50gram a'zosi"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <form action={yangiSuhbatAction}>
                      <input type="hidden" name="peerId" value={contact.userId} />
                      <button type="submit" className="icon-btn" title="Xabar yozish" aria-label="Xabar yozish"><MessageSquarePlus size={17} /></button>
                    </form>
                    <form action={qongiroqBoshlashAction}>
                      <input type="hidden" name="peerId" value={contact.userId} />
                      <input type="hidden" name="kind" value="ovoz" />
                      <button type="submit" className="icon-btn" title="Ovozli qo'ng'iroq" aria-label="Ovozli qo'ng'iroq"><Phone size={16} /></button>
                    </form>
                    <form action={qongiroqBoshlashAction}>
                      <input type="hidden" name="peerId" value={contact.userId} />
                      <input type="hidden" name="kind" value="video" />
                      <button type="submit" className="btn btn-primary" style={{ height: 32, padding: "0 10px", fontSize: 11.5 }}>
                        <Video size={14} /> Video
                      </button>
                    </form>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="mt-5">
          <h2 className="mb-2 flex items-center gap-1.5 font-semibold" style={{ fontSize: 13 }}>
            <Plus size={15} style={{ color: "var(--accent)" }} /> 50gram&apos;dagi foydalanuvchilar
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {suggestions.map((person) => (
              <div key={person.userId} className="card flex items-center gap-2.5 p-2.5">
                <Avatar emoji={person.emoji} color={person.avatarColor} size={40} online={person.online} label={person.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="truncate font-semibold" style={{ fontSize: 12.5 }}>{person.name}</span>
                    {person.verified ? <BadgeCheck size={11} style={{ color: "var(--accent)" }} /> : null}
                  </div>
                  <div className="muted truncate" style={{ fontSize: 10.5 }}>{person.bio || `@${person.username}`}</div>
                </div>
                <form action={kontaktQoshishAction}>
                  <input type="hidden" name="contactId" value={person.userId} />
                  <button type="submit" className="btn btn-soft" style={{ height: 30, padding: "0 9px", fontSize: 11 }}>
                    <UserPlus size={13} /> Qo&apos;shish
                  </button>
                </form>
                <form action={yangiSuhbatAction}>
                  <input type="hidden" name="peerId" value={person.userId} />
                  <button type="submit" className="icon-btn" style={{ width: 30, height: 30 }} aria-label="Yozish"><MessageSquarePlus size={16} /></button>
                </form>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

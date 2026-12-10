"use client";

import Link from "next/link";
import {
  Archive,
  BellOff,
  BellRing,
  BadgeCheck,
  CheckCheck,
  Image as ImageIcon,
  LogOut,
  Megaphone,
  Phone,
  Pin,
  Radio,
  Shield,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import type { ChatPageData, MessageView } from "@/lib/data";
import { Avatar } from "@/components/Avatar";
import { agoLabel } from "@/lib/ui";
import {
  azolarQoshishAction,
  chatdanChiqishAction,
  qongiroqBoshlashAction,
  suhbatHolatiAction,
  xabarlarniOchirishAction,
} from "@/lib/actions";

export function ChatInfoPanel({
  data,
  candidates,
  onClose,
  onOpenImage,
}: {
  data: ChatPageData;
  candidates: Array<{ userId: number; name: string; emoji: string; avatarColor: string }>;
  onClose: () => void;
  onOpenImage: (url: string) => void;
}) {
  const photos = data.messages.filter((message): message is MessageView & { mediaUrl: string } => message.kind === "rasm" && !!message.mediaUrl);
  const canManage = data.myRole === "egasi" || data.myRole === "admin";
  const isGroup = data.chat.kind === "guruh";
  const isChannel = data.chat.kind === "kanal";

  return (
    <aside
      className="absolute inset-y-0 right-0 z-30 flex w-full flex-col border-l line md:w-[340px]"
      style={{ background: "var(--panel)", boxShadow: "-18px 0 40px rgba(0,0,0,.18)" }}
    >
      <div className="flex items-center justify-between border-b line px-4 py-3">
        <span className="font-semibold" style={{ fontSize: 13.5 }}>Suhbat ma&apos;lumotlari</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Yopish"><X size={18} /></button>
      </div>

      <div className="scroll-area flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col items-center text-center">
          <Avatar emoji={data.chat.emoji} color={data.chat.avatarColor} size={84} online={isGroup ? false : data.members.some((member) => member.online)} live={data.chat.isLive} label={data.chat.title} />
          <div className="mt-3 flex items-center gap-1.5">
            <h3 className="font-display font-bold" style={{ fontSize: 18 }}>{data.chat.title}</h3>
            {data.chat.verified ? <BadgeCheck size={16} style={{ color: "var(--accent)" }} /> : null}
          </div>
          <div className="muted mt-0.5" style={{ fontSize: 12 }}>
            {isChannel ? "Kanal" : isGroup ? "Guruh" : data.chat.kind === "saqlangan" ? "Shaxsiy xotira" : "Shaxsiy suhbat"}
            {isChannel || isGroup ? ` · ${data.members.length} ${isChannel ? "obunachi" : "a'zo"}` : ""}
          </div>
          {data.chat.username ? (
            <Link href={`/suhbatlar/${data.chat.id}`} className="accent mt-1" style={{ fontSize: 12 }}>@{data.chat.username}</Link>
          ) : null}
          {data.chat.isLive ? (
            <Link href={data.liveStreamId ? `/jonli` : "/jonli"} className="pill pill-live mt-2">
              <Radio size={11} /> Jonli efir
            </Link>
          ) : null}
        </div>

        {data.chat.description ? (
          <p className="mt-4 rounded-xl px-3 py-2.5" style={{ background: "var(--panel-2)", border: "1px solid var(--border)", fontSize: 12.5, lineHeight: 1.6 }}>
            {data.chat.description}
          </p>
        ) : null}

        <div className="mt-4 grid grid-cols-3 gap-1.5">
          <form action={suhbatHolatiAction}>
            <input type="hidden" name="chatId" value={data.chat.id} />
            <input type="hidden" name="amal" value="qadash" />
            <input type="hidden" name="value" value={String(!data.pinned)} />
            <button type="submit" className={`flex w-full flex-col items-center gap-1.5 rounded-xl px-1 py-2.5 ${data.pinned ? "text-[var(--accent)]" : ""}`} style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
              <Pin size={17} />
              <span style={{ fontSize: 10.5 }}>{data.pinned ? "Qadalgan" : "Qadash"}</span>
            </button>
          </form>
          <form action={suhbatHolatiAction}>
            <input type="hidden" name="chatId" value={data.chat.id} />
            <input type="hidden" name="amal" value="ovozsiz" />
            <input type="hidden" name="value" value={String(!data.muted)} />
            <button type="submit" className={`flex w-full flex-col items-center gap-1.5 rounded-xl px-1 py-2.5 ${data.muted ? "text-[var(--accent)]" : ""}`} style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
              {data.muted ? <BellRing size={17} /> : <BellOff size={17} />}
              <span style={{ fontSize: 10.5 }}>{data.muted ? "Ovozni yoqish" : "Ovozsiz"}</span>
            </button>
          </form>
          <form action={suhbatHolatiAction}>
            <input type="hidden" name="chatId" value={data.chat.id} />
            <input type="hidden" name="amal" value="arxiv" />
            <input type="hidden" name="value" value={String(!data.archived)} />
            <button type="submit" className={`flex w-full flex-col items-center gap-1.5 rounded-xl px-1 py-2.5 ${data.archived ? "text-[var(--accent)]" : ""}`} style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
              <Archive size={17} />
              <span style={{ fontSize: 10.5 }}>{data.archived ? "Arxivdan" : "Arxiv"}</span>
            </button>
          </form>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <form action={qongiroqBoshlashAction}>
            <input type="hidden" name="chatId" value={data.chat.id} />
            <input type="hidden" name="kind" value="ovoz" />
            <button type="submit" className="btn btn-soft w-full" style={{ height: 36 }}>
              <Phone size={15} /> Ovozli
            </button>
          </form>
          <form action={qongiroqBoshlashAction}>
            <input type="hidden" name="chatId" value={data.chat.id} />
            <input type="hidden" name="kind" value="video" />
            <button type="submit" className="btn btn-primary w-full" style={{ height: 36 }}>
              <Video size={15} /> Video
            </button>
          </form>
        </div>

        <form action={suhbatHolatiAction} className="mt-2">
          <input type="hidden" name="chatId" value={data.chat.id} />
          <input type="hidden" name="amal" value="oqi" />
          <button type="submit" className="btn btn-ghost w-full" style={{ height: 36 }}>
            <CheckCheck size={15} /> O&apos;qilgan deb belgilash
          </button>
        </form>

        {photos.length > 0 ? (
          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <span className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em" }}>Media</span>
              <span className="muted" style={{ fontSize: 11 }}>{photos.length} ta</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {photos.slice(-6).reverse().map((photo) => (
                <button key={photo.id} type="button" onClick={() => onOpenImage(photo.mediaUrl)} className="aspect-square overflow-hidden rounded-lg" style={{ background: "var(--panel-2)" }}>
                  <img src={photo.mediaUrl} alt="Media" className="h-full w-full object-cover transition-transform hover:scale-105" />
                </button>
              ))}
            </div>
            <div className="muted mt-2 flex items-center gap-1" style={{ fontSize: 11 }}>
              <ImageIcon size={11} /> Rasmlar va fayllar suhbatda saqlanadi
            </div>
          </div>
        ) : null}

        {!data.chat.kind.includes("saqlangan") ? (
          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <span className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                {isChannel ? "Obunachilar" : "A'zolar"}
              </span>
              <span className="muted" style={{ fontSize: 11 }}>{data.members.length}</span>
            </div>
            <div className="space-y-0.5">
              {data.members.slice(0, 12).map((member) => (
                <div key={member.userId} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-[var(--hover)]">
                  <Avatar emoji={member.emoji} color={member.avatarColor} size={32} online={member.online} label={member.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 truncate" style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {member.name}
                      {member.verified ? <BadgeCheck size={11} style={{ color: "var(--accent)" }} /> : null}
                    </div>
                    <div className="muted truncate" style={{ fontSize: 10.5 }}>
                      {member.role === "egasi" ? "Egasi" : member.role === "admin" ? "Admin" : member.online ? "online" : agoLabel(member.lastSeenAt)}
                    </div>
                  </div>
                  {member.role === "egasi" ? <Shield size={13} style={{ color: "var(--accent)" }} /> : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {isGroup && canManage && candidates.length > 0 ? (
          <form action={azolarQoshishAction} className="mt-4 soft-card p-3">
            <input type="hidden" name="chatId" value={data.chat.id} />
            <label className="label" htmlFor="yangi-azo">A&apos;zo qo&apos;shish</label>
            <select id="yangi-azo" name="userId" className="select" style={{ fontSize: 12.5 }} multiple size={Math.min(4, candidates.length)}>
              {candidates.map((candidate) => (
                <option key={candidate.userId} value={candidate.userId}>{candidate.name}</option>
              ))}
            </select>
            <button type="submit" className="btn btn-primary mt-2 w-full" style={{ height: 34 }}>
              <UserPlus size={14} /> Qo&apos;shish
            </button>
          </form>
        ) : null}

        <div className="mt-5 space-y-1.5">
          {isChannel ? (
            <div className="soft-card flex items-center gap-2 px-3 py-2 muted" style={{ fontSize: 11.5 }}>
              <Megaphone size={14} /> Kanal postlarini faqat adminlar joylaydi
            </div>
          ) : null}
          {isGroup ? (
            <div className="soft-card flex items-center gap-2 px-3 py-2 muted" style={{ fontSize: 11.5 }}>
              <Users size={14} /> Guruh a&apos;zolari bir-biriga yoza oladi
            </div>
          ) : null}
          <form action={xabarlarniOchirishAction}>
            <input type="hidden" name="chatId" value={data.chat.id} />
            <button type="submit" className="btn btn-ghost w-full justify-start" style={{ height: 36, color: "#ff9b9b" }}>
              <Trash2 size={15} /> O&apos;z xabarlarimni tozalash
            </button>
          </form>
          {data.chat.kind !== "saqlangan" ? (
            <form action={chatdanChiqishAction}>
              <input type="hidden" name="chatId" value={data.chat.id} />
              <button type="submit" className="btn btn-danger w-full justify-start" style={{ height: 36 }}>
                <LogOut size={15} /> {isChannel ? "Obunani bekor qilish" : "Suhbatdan chiqish"}
              </button>
            </form>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

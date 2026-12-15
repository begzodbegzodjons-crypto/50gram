import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { db, pool } from "@/db";
import { chatMembers, chats, contacts, messages, users } from "@/db/schema";
import { insertReturningId } from "@/db/tidb";
import { getSessionUser, touchLastSeen } from "@/lib/auth";
import { getChatPageData, getNewMessages, getPrivacyMap, markChatRead } from "@/lib/data";
import { checkMessageModeration, getActiveRestriction } from "@/lib/admin-bridge";
import type { MessageView } from "@/lib/data";

type Context = { params: Promise<{ id: string }> };

const ALLOWED_KINDS = new Set(["matn", "rasm", "fayl", "ovoz"]);
const noStore = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const { id } = await context.params;
  const chatId = Number(id);
  if (!Number.isInteger(chatId)) return NextResponse.json({ xato: "Noto'g'ri suhbat" }, { status: 400 });

  const after = Number(new URL(request.url).searchParams.get("after") ?? 0);

  // INKREMENTAL rejim: faqat yangi xabarlar — polling tez va arzon (bepul reja uchun muhim)
  if (after > 0) {
    const fresh = await getNewMessages(chatId, user.id, after);
    if (!fresh) return NextResponse.json({ xato: "Suhbat topilmadi" }, { status: 404 });
    if (fresh.messages.length > 0) await markChatRead(chatId, user.id);
    void touchLastSeen(user.id);
    return NextResponse.json(
      { ...fresh, incremental: true },
      { headers: noStore },
    );
  }

  const data = await getChatPageData(chatId, user.id);
  if (!data) return NextResponse.json({ xato: "Suhbat topilmadi" }, { status: 404 });
  await markChatRead(chatId, user.id);
  await touchLastSeen(user.id);

  return NextResponse.json(
    {
      messages: data.messages,
      canPost: data.canPost,
      isLive: data.chat.isLive,
      liveStreamId: data.liveStreamId,
      members: data.members.length,
      incremental: false,
    },
    { headers: noStore },
  );
}

export async function POST(request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const { id } = await context.params;
  const chatId = Number(id);
  if (!Number.isInteger(chatId)) return NextResponse.json({ xato: "Noto'g'ri suhbat" }, { status: 400 });

  let payload: {
    body?: string;
    kind?: string;
    mediaUrl?: string | null;
    fileName?: string | null;
    fileSize?: string | null;
    replyToId?: number | null;
  };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ xato: "Ma'lumot noto'g'ri" }, { status: 400 });
  }

  // Yengil rol tekshiruvi (avval butun sahifa ma'lumoti o'qilar edi — sekin)
  const membershipRows = await db
    .select({ role: chatMembers.role })
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)))
    .limit(1);
  const membership = membershipRows[0];
  if (!membership) return NextResponse.json({ xato: "Suhbat topilmadi" }, { status: 404 });

  // Kanal/xizmatlarda faqat adminlar yozadi (yengil tekshiruv)
  const kindRows = await db.select({ kind: chats.kind }).from(chats).where(eq(chats.id, chatId)).limit(1);
  const kind0 = kindRows[0]?.kind;
  const canPost =
    kind0 === "kanal" || kind0 === "xizmat" ? membership.role === "egasi" || membership.role === "admin" : true;
  if (!canPost) return NextResponse.json({ xato: "Bu kanalda faqat adminlar yoza oladi" }, { status: 403 });

  // MAXFIYLIK (Telegram mantiqi): "Kim xabar yubora oladi" sozlamasi ijro etiladi (DM).
  if (kind0 === "dm") {
    const peerRows = await db
      .select({ userId: chatMembers.userId })
      .from(chatMembers)
      .where(and(eq(chatMembers.chatId, chatId), ne(chatMembers.userId, user.id)))
      .limit(1);
    const peerId = peerRows[0]?.userId ?? 0;
    if (peerId) {
      const privacy = (await getPrivacyMap([peerId])).get(peerId);
      const messageMode = privacy?.whoCanMessage ?? "hamma";
      if (messageMode === "hech_kim") {
        return NextResponse.json({ xato: "Bu foydalanuvchi xabarlarni yopib qo'ygan" }, { status: 403 });
      }
      if (messageMode === "kontaktlar") {
        const link = await db
          .select({ id: contacts.id })
          .from(contacts)
          .where(and(eq(contacts.userId, peerId), eq(contacts.contactId, user.id)))
          .limit(1);
        if (link.length === 0) {
          return NextResponse.json(
            { xato: "Bu foydalanuvchi faqat kontaktlaridan xabar qabul qiladi" },
            { status: 403 },
          );
        }
      }
    }
  }

  // ADMIN PANEL: muzlatilgan/yopilgan chat — xabar yozilmaydi
  try {
    const modRows = (await pool.execute("select state from chat_moderation where chat_id = ? limit 1", [chatId])) as unknown as Array<Record<string, unknown>>;
    const state = modRows?.[0] ? String(modRows[0].state) : "erkin";
    if (state === "muzlatilgan") return NextResponse.json({ xato: "Bu chat administrator tomonidan muzlatilgan" }, { status: 403 });
    if (state === "yopilgan") return NextResponse.json({ xato: "Bu chat yopilgan — yangi xabarlar qabul qilinmaydi" }, { status: 403 });
  } catch {
    /* chat_moderation jadvali bo'lmasa davom */
  }

  const kind = payload.kind && ALLOWED_KINDS.has(payload.kind) ? payload.kind : "matn";
  const body = (payload.body ?? "").trim().slice(0, 4000);
  const mediaUrl = typeof payload.mediaUrl === "string" ? payload.mediaUrl : null;
  if (!body && !mediaUrl) return NextResponse.json({ xato: "Xabar bo'sh" }, { status: 400 });
  if (mediaUrl && mediaUrl.length > 9_000_000) {
    return NextResponse.json({ xato: "Fayl hajmi juda katta (9 MB dan kichik bo'lishi kerak)" }, { status: 413 });
  }

  // ADMIN PANEL MODERATSIYASI: ovozsiz (mute) foydalanuvchi yozolmaydi
  const restriction = await getActiveRestriction(user.id);
  if (restriction && restriction.kind === "mute") {
    const until = restriction.expiresAt ? new Date(restriction.expiresAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) : null;
    return NextResponse.json(
      { xato: `Siz ovozsiz qilingansiz. Sabab: ${restriction.reason || "—"}${until ? `. Muddati: ${until} gacha` : ""}` },
      { status: 403 },
    );
  }
  // ADMIN PANEL MODERATSIYASI: ta'qiqlangan so'z/havola + spam avtodeteksiya
  if (body) {
    const moderation = await checkMessageModeration(user.id, chatId, body);
    if (moderation.blocked) {
      return NextResponse.json({ xato: moderation.reason }, { status: 403 });
    }
  }

  const messageId = await insertReturningId(messages, {
    chatId,
    senderId: user.id,
    body: body || (kind === "rasm" ? "Rasm" : kind === "ovoz" ? "Ovozli xabar" : "Fayl"),
    kind,
    mediaUrl,
    fileName: payload.fileName ? String(payload.fileName).slice(0, 160) : null,
    fileSize: payload.fileSize ? String(payload.fileSize).slice(0, 40) : null,
    replyToId: payload.replyToId && Number.isInteger(payload.replyToId) ? payload.replyToId : null,
  });

  await markChatRead(chatId, user.id);
  void touchLastSeen(user.id);

  const createdRows = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  const created = createdRows[0];
  if (!created) return NextResponse.json({ xato: "Xabar saqlanmadi" }, { status: 500 });

  const replyRows = created.replyToId
    ? await db.select().from(messages).where(eq(messages.id, created.replyToId)).limit(1)
    : [];
  const replySenderRows = replyRows[0]?.senderId
    ? await db.select().from(users).where(eq(users.id, replyRows[0].senderId!)).limit(1)
    : [];

  const view: MessageView = {
    id: created.id,
    chatId,
    body: created.body,
    kind: created.kind,
    mediaUrl: created.mediaUrl
      ? created.mediaUrl.startsWith("data:")
        ? `/m/${created.id}`
        : created.mediaUrl
      : null,
    fileName: created.fileName,
    fileSize: created.fileSize,
    meta: created.meta ?? null,
    createdAt: new Date(created.createdAt).getTime(),
    senderId: user.id,
    senderName: user.name,
    senderEmoji: user.emoji,
    senderColor: user.avatarColor,
    own: true,
    forwardedFrom: created.forwardedFrom,
    edited: false,
    read: false,
    replyTo: replyRows[0]
      ? {
          name: replySenderRows[0]?.name ?? "Xabar",
          body: replyRows[0].body,
          kind: replyRows[0].kind,
        }
      : null,
    reactions: [],
  };

  return NextResponse.json({ message: view }, { status: 201, headers: noStore });
}

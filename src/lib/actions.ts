"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, sql, count } from "drizzle-orm";
import { db } from "@/db";
import { insertReturningId } from "@/db/tidb";
import {
  callParticipants,
  calls,
  chatMembers,
  chats,
  contacts,
  liveStreams,
  liveViewers,
  messages,
  reactions,
  userSettings,
  users,
} from "@/db/schema";
import {
  createSession,
  destroySession,
  hashPassword,
  requireUser,
  touchLastSeen,
  verifyPassword,
} from "./auth";
import {
  getChatPageData,
  getOrCreateDirectChat,
  getOrCreateSavedChat,
  getPrivacyMap,
  getSettings,
  invalidateMyChatIds,
  invalidateSettingsCache,
  isContactOf,
} from "./data";
import { slugify } from "./format";

const refresh = () => revalidatePath("/", "layout");
const str = (formData: FormData, key: string, fallback = "") => String(formData.get(key) ?? fallback).trim();
const num = (formData: FormData, key: string) => Number(formData.get(key) ?? 0);
const bool = (formData: FormData, key: string) => formData.get(key) === "on" || formData.get(key) === "true";

export async function kirishAction(formData: FormData): Promise<void> {
  const identifier = str(formData, "login").toLowerCase();
  const password = str(formData, "parol");
  if (!identifier || !password) redirect("/kirish?xato=Kirish%20va%20parolni%20kiriting");

  const digits = identifier.replace(/\D/g, "");
  const rows = await db
    .select()
    .from(users)
    .where(digits.length >= 9 ? eq(users.phone, `+${digits}`) : eq(users.username, identifier))
    .limit(1);
  const user = rows[0];
  if (!user || !verifyPassword(password, user.passwordHash)) {
    redirect(`/kirish?xato=Login%20yoki%20parol%20noto%27g%27ri&login=${encodeURIComponent(identifier)}`);
  }
  await touchLastSeen(user.id);
  await createSession(user.id);
  refresh();
  redirect("/suhbatlar");
}

export async function royxatdanOtishAction(formData: FormData): Promise<void> {
  const name = str(formData, "ism");
  const username = str(formData, "login").toLowerCase().replace(/[^a-z0-9_]/g, "");
  const phoneDigits = str(formData, "telefon").replace(/\D/g, "");
  const password = str(formData, "parol");

  if (name.length < 2) redirect("/kirish?royxat=1&xato=Ism%20kamida%202%20belgidan%20iborat%20bo%27lishi%20kerak");
  if (username.length < 3) redirect("/kirish?royxat=1&xato=Login%20kamida%203%20belgidan%20iborat%20bo%27lishi%20kerak");
  if (phoneDigits.length < 9) redirect("/kirish?royxat=1&xato=Telefon%20raqamini%20to%27liq%20kiriting");
  if (password.length < 4) redirect("/kirish?royxat=1&xato=Parol%20kamida%204%20belgidan%20iborat%20bo%27lishi%20kerak");

  const phone = `+${phoneDigits}`;
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.username} = ${username} or ${users.phone} = ${phone}`)
    .limit(1);
  if (existing.length > 0) redirect("/kirish?royxat=1&xato=Bu%20login%20yoki%20telefon%20allaqachon%20band");

  const userId = await insertReturningId(users, {
    name,
    username,
    phone,
    passwordHash: hashPassword(password),
    emoji: "🙂",
    avatarColor: "#3b9bff",
    bio: "50gram'da yangi azo 🚀",
  });

  await db.insert(userSettings).values({ userId }).onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
  // Ish maydoni (app)/layout'da ensureWorkspaceLazy bilan lazy yaratiladi —
  // bu so'rovda CPU limit (1102) xavfini kamaytirish uchun.
  await createSession(userId);
  refresh();
  redirect("/suhbatlar");
}

export async function chiqishAction(): Promise<void> {
  await destroySession();
  // refresh()/revalidatePath("/", "layout") OLIB TASHLANDI: Cloudflare Workers
  // bepul rejasida u butun incremental cache'ni tozalaydi va 1102 CPU-limitga
  // uchraydi (chiqish amal qilmay qoladi). Cookie yo'qolgach har bir sahifa
  // o'zi requireUser() orqali /kirish'ga qaytaradi.
  redirect("/kirish");
}

export async function sozlamalarniSaqlashAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await getSettings(user.id);
  const theme = str(formData, "theme", "dark");
  const update = {
    theme: theme === "light" ? "light" : "dark",
    accent: str(formData, "accent", "moviy"),
    wallpaper: str(formData, "wallpaper", "tungi"),
    fontSize: Math.min(18, Math.max(12, num(formData, "fontSize") || 15)),
    density: str(formData, "density", "qulay"),
    bubbleRadius: Math.min(26, Math.max(4, num(formData, "bubbleRadius") || 18)),
    animations: bool(formData, "animations"),
    compactSidebar: bool(formData, "compactSidebar"),
    sounds: bool(formData, "sounds"),
    notifyMessages: bool(formData, "notifyMessages"),
    notifyCalls: bool(formData, "notifyCalls"),
    notifyLive: bool(formData, "notifyLive"),
    readReceipts: bool(formData, "readReceipts"),
    showLastSeen: str(formData, "showLastSeen", "hamma"),
    whoCanCall: str(formData, "whoCanCall", "hamma"),
    whoCanMessage: str(formData, "whoCanMessage", "hamma"),
    autoDownload: bool(formData, "autoDownload"),
    saveToGallery: bool(formData, "saveToGallery"),
    twoStep: bool(formData, "twoStep"),
    translations: bool(formData, "translations"),
    streamQuality: str(formData, "streamQuality", "1080p"),
    streamNotify: bool(formData, "streamNotify"),
    streamRecord: bool(formData, "streamRecord"),
    language: "uz",
    updatedAt: new Date(),
  };
  await db
    .update(userSettings)
    .set(update)
    .where(eq(userSettings.userId, user.id));
  invalidateSettingsCache(user.id);
  refresh();
}

export async function mavzuniAlmashtirishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const settings = await getSettings(user.id);
  const requested = str(formData, "theme");
  const next = requested || (settings.theme === "dark" ? "light" : "dark");
  await db.update(userSettings).set({ theme: next, updatedAt: new Date() }).where(eq(userSettings.userId, user.id));
  invalidateSettingsCache(user.id);
  refresh();
}

export async function profilniYangilashAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const name = str(formData, "name");
  const username = str(formData, "username").toLowerCase().replace(/[^a-z0-9_]/g, "");
  const phoneDigits = str(formData, "phone").replace(/\D/g, "");
  const bio = str(formData, "bio").slice(0, 180);
  const emoji = str(formData, "emoji", user.emoji);
  const avatarColor = str(formData, "avatarColor", user.avatarColor);

  if (name.length < 2 || username.length < 3) redirect("/profil?xato=Ma%27lumotlarni%20tekshiring");

  const clash = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`${users.username} = ${username}`, sql`${users.id} <> ${user.id}`))
    .limit(1);
  if (clash.length > 0) redirect("/profil?xato=Bunday%20login%20band");

  await db
    .update(users)
    .set({
      name,
      username,
      phone: phoneDigits ? `+${phoneDigits}` : user.phone,
      bio,
      emoji,
      avatarColor,
    })
    .where(eq(users.id, user.id));
  refresh();
  redirect("/profil?saqlandi=1");
}

export async function guruhYaratishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const title = str(formData, "title");
  if (title.length < 2) redirect("/yangi/guruh?xato=Nomi%20kamida%202%20belgi");
  const memberIds = formData.getAll("azolar").map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0);
  const chatId = await insertReturningId(chats, {
    kind: "guruh",
    title,
    description: str(formData, "description").slice(0, 400),
    emoji: str(formData, "emoji", "👥"),
    avatarColor: str(formData, "avatarColor", "#3b9bff"),
    ownerId: user.id,
  });

  const uniqueMembers = [...new Set(memberIds)].filter((id) => id !== user.id);
  await db.insert(chatMembers).values([
    { chatId, userId: user.id, role: "egasi", lastReadAt: new Date() },
    ...uniqueMembers.map((id) => ({ chatId, userId: id, role: "azo", lastReadAt: new Date() })),
  ]);
  invalidateMyChatIds(user.id);
  for (const id of uniqueMembers) invalidateMyChatIds(id);
  await db
    .insert(messages)
    .values({ chatId, senderId: null, kind: "tizim", body: `${user.name} guruhni yaratdi`, createdAt: new Date() });
  refresh();
  redirect(`/suhbatlar/${chatId}`);
}

export async function kanalYaratishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const title = str(formData, "title");
  if (title.length < 2) redirect("/yangi/kanal?xato=Nomi%20kamida%202%20belgi");
  const username = slugify(str(formData, "username") || title).replace(/-/g, "_");
  const chatId = await insertReturningId(chats, {
    kind: "kanal",
    title,
    username: username || null,
    description: str(formData, "description").slice(0, 400),
    emoji: str(formData, "emoji", "📢"),
    avatarColor: str(formData, "avatarColor", "#8b5cf6"),
    ownerId: user.id,
  });
  await db.insert(chatMembers).values({ chatId, userId: user.id, role: "egasi", lastReadAt: new Date() });
  invalidateMyChatIds(user.id);
  await db
    .insert(messages)
    .values({ chatId, senderId: null, kind: "tizim", body: `${user.name} kanalni yaratdi`, createdAt: new Date() });
  refresh();
  redirect(`/suhbatlar/${chatId}`);
}

export async function suhbatHolatiAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  const amal = str(formData, "amal");
  if (!chatId) return;
  const value =
    amal === "qadash"
      ? { pinned: str(formData, "value") === "true" }
      : amal === "arxiv"
        ? { archived: str(formData, "value") === "true" }
        : amal === "ovozsiz"
          ? { muted: str(formData, "value") === "true" }
          : { lastReadAt: new Date() };
  await db.update(chatMembers).set(value).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)));
  refresh();
}

export async function hammasiniOqilganQilishAction(): Promise<void> {
  const user = await requireUser();
  await db.update(chatMembers).set({ lastReadAt: new Date() }).where(eq(chatMembers.userId, user.id));
  refresh();
}

export async function reaksiyaAlmashtirishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const messageId = num(formData, "messageId");
  const emoji = str(formData, "emoji");
  if (!messageId || !emoji) return;
  const existing = await db
    .select({ id: reactions.id })
    .from(reactions)
    .where(and(eq(reactions.messageId, messageId), eq(reactions.userId, user.id), eq(reactions.emoji, emoji)))
    .limit(1);
  if (existing[0]) {
    await db.delete(reactions).where(eq(reactions.id, existing[0].id));
  } else {
    await db
      .insert(reactions)
      .values({ messageId, userId: user.id, emoji })
      .onDuplicateKeyUpdate({ set: { emoji: sql`emoji` } });
  }
  refresh();
}

export async function xabarniOchirishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const messageId = num(formData, "messageId");
  if (!messageId) return;
  await db
    .update(messages)
    .set({ deleted: true, body: "Xabar o'chirildi" })
    .where(and(eq(messages.id, messageId), eq(messages.senderId, user.id)));
  refresh();
}

export async function kontaktQoshishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const contactId = num(formData, "contactId");
  if (!contactId) return;
  await db.insert(contacts).values({ userId: user.id, contactId }).onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
  refresh();
}

export async function yangiSuhbatAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const peerId = num(formData, "peerId");
  const chatId = peerId ? await getOrCreateDirectChat(user.id, peerId) : null;
  if (!chatId) redirect("/kontaktlar?xato=Foydalanuvchi%20topilmadi");
  // Suhbat boshlangan odam avtomatik ravishda "Kontaktlarim"ga saqlanadi —
  // qidiruvdan topib yozgan foydalanuvchi aloqalar ro'yxatida doim ko'rinadi.
  if (peerId && peerId !== user.id) {
    try {
      await db
        .insert(contacts)
        .values({ userId: user.id, contactId: peerId })
        .onDuplicateKeyUpdate({ set: { contactId: sql`contact_id` } });
    } catch {
      // kontakt saqlanmasa ham suhbat ochiladi
    }
  }
  refresh();
  redirect(`/suhbatlar/${chatId}`);
}

export async function saqlanganlargaOtishAction(): Promise<void> {
  const user = await requireUser();
  const chatId = await getOrCreateSavedChat(user.id);
  refresh();
  redirect(`/suhbatlar/${chatId}`);
}

export async function azolarQoshishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  const ids = formData.getAll("userId").map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0);
  if (!chatId || ids.length === 0) return;
  for (const id of ids) {
    await db
      .insert(chatMembers)
      .values({ chatId, userId: id, role: "azo", lastReadAt: new Date() })
      .onDuplicateKeyUpdate({ set: { chatId: sql`chat_id` } });
    invalidateMyChatIds(id);
  }
  const chatRows = await db.select({ title: chats.title }).from(chats).where(eq(chats.id, chatId)).limit(1);
  await db.insert(messages).values({
    chatId,
    senderId: null,
    kind: "tizim",
    body: `${user.name} ${ids.length} ta yangi a'zo qo'shdi`,
  });
  refresh();
}

export async function chatdanChiqishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  if (!chatId) return;
  await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)));
  invalidateMyChatIds(user.id);
  refresh();
  redirect("/suhbatlar");
}

export async function chatgaQoshilishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  if (!chatId) return;
  await db
    .insert(chatMembers)
    .values({ chatId, userId: user.id, role: "azo", lastReadAt: new Date() })
    .onDuplicateKeyUpdate({ set: { chatId: sql`chat_id` } });
  invalidateMyChatIds(user.id);
  refresh();
  redirect(`/suhbatlar/${chatId}`);
}

export async function qongiroqBoshlashAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  const peerId = num(formData, "peerId");
  const kind = str(formData, "kind", "video") === "ovoz" ? "ovoz" : "video";
  let targetChat = chatId;
  if (!targetChat && peerId) targetChat = (await getOrCreateDirectChat(user.id, peerId)) ?? 0;
  if (!targetChat) redirect("/qongiroqlar?xato=Suhbat%20topilmadi");

  // MAXFIYLIK (Telegram mantiqi): "Kim qo'ng'iroq qila oladi" sozlamasi ijro etiladi.
  const callPeerRows = await db
    .select({ userId: chatMembers.userId })
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, targetChat), sql`${chatMembers.userId} <> ${user.id}`))
    .limit(1);
  const callPeerId = callPeerRows[0]?.userId ?? 0;
  if (callPeerId) {
    const privacy = (await getPrivacyMap([callPeerId])).get(callPeerId);
    const callMode = privacy?.whoCanCall ?? "hamma";
    if (callMode === "hech_kim") {
      redirect("/qongiroqlar?xato=Foydalanuvchi%20qo%27ng%27iroqlarni%20o%27chirgan");
    }
    if (callMode === "kontaktlar") {
      const ok = await isContactOf(callPeerId, user.id);
      if (!ok) {
        redirect("/qongiroqlar?xato=Foydalanuvchi%20faqat%20kontaktlaridan%20qo%27ng%27iroq%20qabul%20qiladi");
      }
    }
  }

  const callId = await insertReturningId(calls, {
    chatId: targetChat,
    initiatorId: user.id,
    kind,
    status: "jiringlamoqda",
    startedAt: new Date(),
  });
  const peers = await db
    .select({ userId: chatMembers.userId })
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, targetChat), sql`${chatMembers.userId} <> ${user.id}`));
  await db.insert(callParticipants).values([
    { callId, userId: user.id, status: "qoshildi", joinedAt: new Date() },
    ...peers.slice(0, 8).map((peer) => ({ callId, userId: peer.userId, status: "taklif" })),
  ]);
  // redirect yangi sahifani FRESH render qiladi — refresh() ortiqcha CPU (1102 xavfi)
  redirect(`/qongiroq/${callId}`);
}

export async function qongiroqniQabulQilishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const callId = num(formData, "callId");
  if (!callId) return;
  await db
    .insert(callParticipants)
    .values({ callId, userId: user.id, status: "qoshildi", joinedAt: new Date() })
    .onDuplicateKeyUpdate({ set: { status: "qoshildi", joinedAt: new Date() } });
  await db.update(calls).set({ status: "davom", answeredAt: new Date() }).where(eq(calls.id, callId));
  refresh();
}

/** Kelayotgan qo'ng'iroq bildirishnomasidan qabul qilish — qo'ng'iroq xonasiga yo'naltiradi. */
export async function kelmoqdaQabulAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const callId = num(formData, "callId");
  if (!callId) redirect("/qongiroqlar");
  await db
    .insert(callParticipants)
    .values({ callId, userId: user.id, status: "qoshildi", joinedAt: new Date() })
    .onDuplicateKeyUpdate({ set: { status: "qoshildi", joinedAt: new Date() } });
  await db.update(calls).set({ status: "davom", answeredAt: new Date() }).where(eq(calls.id, callId));
  redirect(`/qongiroq/${callId}`);
}

/** Kelayotgan qo'ng'iroqni rad etish (bildirishnoma yopiladi). */
export async function qongiroqniRadAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const callId = num(formData, "callId");
  if (!callId) return;
  await db
    .update(callParticipants)
    .set({ status: "rad" })
    .where(and(eq(callParticipants.callId, callId), eq(callParticipants.userId, user.id)));
  const left = await db
    .select({ id: callParticipants.id })
    .from(callParticipants)
    .where(and(eq(callParticipants.callId, callId), eq(callParticipants.status, "taklif")));
  if (left.length === 0) {
    const callRows = await db.select().from(calls).where(eq(calls.id, callId)).limit(1);
    const call = callRows[0];
    if (call && call.status === "jiringlamoqda") {
      await db.update(calls).set({ status: "rad", endedAt: new Date() }).where(eq(calls.id, callId));
      // Telegram mantiqi: rad etilgan qo'ng'iroq suhbat tarixida tizim xabari sifatida qoladi
      await db.insert(messages).values({
        chatId: call.chatId,
        senderId: null,
        kind: "tizim",
        body: `${call.kind === "video" ? "Video" : "Ovozli"} qo'ng'iroq rad etildi`,
      });
    }
  }
  refresh();
}

export async function qongiroqniTugatishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const callId = num(formData, "callId");
  const seconds = num(formData, "seconds");
  const callRows = await db.select().from(calls).where(eq(calls.id, callId)).limit(1);
  const call = callRows[0];
  if (!call) redirect("/qongiroqlar");
  const endedAt = new Date();
  const duration = Math.max(seconds, Math.round((endedAt.getTime() - new Date(call.answeredAt ?? call.startedAt).getTime()) / 1000));
  await db
    .update(calls)
    .set({ status: call.status === "jiringlamoqda" ? "o_tkazildi" : "tugadi", endedAt, duration })
    .where(eq(calls.id, callId));
  await db
    .update(callParticipants)
    .set({ status: "chiqdi" })
    .where(eq(callParticipants.callId, callId));
  await db.insert(messages).values({
    chatId: call.chatId,
    senderId: null,
    kind: "tizim",
    body: `${call.kind === "video" ? "Video" : "Ovozli"} qo'ng'iroq yakunlandi · ${Math.floor(duration / 60)} daq ${duration % 60} son`,
  });
  redirect(`/suhbatlar/${call.chatId}`);
}

export async function qongiroqUchunTayinlashAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const peerId = num(formData, "peerId");
  if (!peerId) return;
  const chatId = await getOrCreateDirectChat(user.id, peerId);
  if (!chatId) return;
  refresh();
  redirect(`/suhbatlar/${chatId}`);
}

export async function efirBoshlashAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  const title = str(formData, "title");
  if (!chatId || title.length < 3) redirect("/jonli?xato=Kanal%20va%20mavzuni%20tanlang");

  const slugBase = slugify(title) || "jonli-efir";
  const slug = `${slugBase}-${Math.random().toString(36).slice(2, 6)}`;
  const streamId = await insertReturningId(liveStreams, {
    slug,
    chatId,
    hostId: user.id,
    title,
    description: str(formData, "description").slice(0, 500),
    coverUrl: str(formData, "coverUrl") || null,
    quality: str(formData, "quality", "1080p"),
    status: "jonli",
    startedAt: new Date(),
  });

  await db.update(chats).set({ isLive: true, liveTitle: title }).where(eq(chats.id, chatId));
  await db.insert(liveViewers).values({ streamId, userId: user.id }).onDuplicateKeyUpdate({ set: { streamId: sql`stream_id` } });
  await db.insert(messages).values({
    chatId,
    senderId: null,
    kind: "tizim",
    body: `Jonli efir boshlandi: «${title}»`,
  });
  refresh();
  redirect(`/jonli/${slug}`);
}

export async function efirniTugatishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const streamId = num(formData, "streamId");
  const rows = await db.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
  const stream = rows[0];
  if (!stream) redirect("/jonli");
  if (stream.hostId !== user.id) redirect(`/jonli/${stream.slug}`);
  const viewerCountRows = await db
    .select({ total: count() })
    .from(liveViewers)
    .where(eq(liveViewers.streamId, streamId));
  const total = Number(viewerCountRows[0]?.total ?? 0);
  await db
    .update(liveStreams)
    .set({
      status: "tugadi",
      endedAt: new Date(),
      peakViewers: Math.max(stream.peakViewers, total),
    })
    .where(eq(liveStreams.id, streamId));
  await db.update(chats).set({ isLive: false, liveTitle: null }).where(eq(chats.id, stream.chatId));
  await db.insert(messages).values({
    chatId: stream.chatId,
    senderId: null,
    kind: "tizim",
    body: `«${stream.title}» jonli efiri yakunlandi`,
  });
  refresh();
  redirect("/jonli");
}

export async function efirgaQoshilishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const streamId = num(formData, "streamId");
  const slug = str(formData, "slug");
  if (!streamId) return;
  await db.insert(liveViewers).values({ streamId, userId: user.id }).onDuplicateKeyUpdate({ set: { streamId: sql`stream_id` } });
  const total = await db
    .select({ total: count() })
    .from(liveViewers)
    .where(eq(liveViewers.streamId, streamId));
  const currentCount = Number(total[0]?.total ?? 0);
  const rows = await db.select({ peak: liveStreams.peakViewers }).from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
  if (rows[0] && currentCount > rows[0].peak) {
    await db.update(liveStreams).set({ peakViewers: currentCount }).where(eq(liveStreams.id, streamId));
  }
  refresh();
  if (slug) redirect(`/jonli/${slug}`);
}

export async function eslatmaYuborishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  const body = str(formData, "body");
  if (!chatId || !body) return;
  const data = await getChatPageData(chatId, user.id);
  if (!data) return;
  await db.insert(messages).values({ chatId, senderId: user.id, body, kind: "tizim" });
  await db.update(chatMembers).set({ lastReadAt: new Date() }).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)));
  refresh();
}

export async function azolarniOchirishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  const userId = num(formData, "userId");
  const mine = await db
    .select({ role: chatMembers.role })
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)))
    .limit(1);
  if (!mine[0] || !["egasi", "admin"].includes(mine[0].role) || !userId) return;
  await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)));
  refresh();
}

export async function azolarniBoshqarishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  const userId = num(formData, "userId");
  const role = str(formData, "role", "azo") === "admin" ? "admin" : "azo";
  const mine = await db
    .select({ role: chatMembers.role })
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)))
    .limit(1);
  if (!mine[0] || !["egasi", "admin"].includes(mine[0].role) || !userId) return;
  await db
    .update(chatMembers)
    .set({ role })
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)));
  refresh();
}

export async function barchaKontaktlarniQoshishAction(): Promise<void> {
  const user = await requireUser();
  const others = await db.select({ id: users.id }).from(users).where(sql`${users.id} <> ${user.id}`);
  const ids = others.map((row) => row.id);
  if (ids.length > 0) {
    await db
      .insert(contacts)
      .values(ids.map((id) => ({ userId: user.id, contactId: id })))
      .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
  }
  refresh();
  redirect("/kontaktlar?saqlandi=1");
}

export async function xabarlarniOchirishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  if (!chatId) return;
  await db
    .update(messages)
    .set({ deleted: true, body: "Xabar o'chirildi" })
    .where(and(eq(messages.chatId, chatId), eq(messages.senderId, user.id)));
  refresh();
}

export async function guruhniTarkEtishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  const members = await db.select({ userId: chatMembers.userId }).from(chatMembers).where(eq(chatMembers.chatId, chatId));
  if (members.length <= 1) {
    await db.delete(chats).where(eq(chats.id, chatId));
  } else {
    await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, user.id)));
    invalidateMyChatIds(user.id);
  }
  refresh();
  redirect("/suhbatlar");
}

export async function bildirishnomaniOchirishAction(): Promise<void> {
  const user = await requireUser();
  await db.delete(liveViewers).where(eq(liveViewers.userId, user.id));
  refresh();
}

export async function ochirilganXabarlarniTozalashAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = num(formData, "chatId");
  if (!chatId) return;
  const rows = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.chatId, chatId), eq(messages.deleted, true)));
  const ids = rows.map((row) => row.id);
  if (ids.length > 0) {
    await db.delete(messages).where(inArray(messages.id, ids));
  }
  refresh();
}

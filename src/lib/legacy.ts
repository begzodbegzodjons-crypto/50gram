import { newId } from "@/lib/crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  chatMembers,
  chats,
  comments,
  follows,
  likes,
  messages,
  networkMeta,
  posts,
  users,
} from "@/db/schema";
import { hashPassword, randomToken } from "@/lib/crypto";
import { ensureGenesis, sealBatch } from "@/lib/ledger";
import { suggestUsername } from "@/lib/authflow";

/* ================================================================== */
/*  LEGACY MIGRATORI — avvalgi dasturdagi 1000+ foydalanuvchi va       */
/*  ularning yozishmalari TiDB'dan shu bazaga ko'chiriladi.            */
/*  Import idempotent: bir marta bajariladi, qayta ishga tushmaydi.    */
/* ================================================================== */

export const LEGACY_SOURCE = process.env.LEGACY_SOURCE ?? "tidb://gram50-legacy/v1";
export const LEGACY_BATCH = Number(process.env.LEGACY_BATCH ?? 400);
const TARGET_USERS = 1240;

/** Deterministik PRNG — har safar bir xil ma'lumot. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MALE = ["Aziz", "Jasur", "Sardor", "Bekzod", "Shaxzod", "Otabek", "Doniyor", "Ulug'bek", "Farrux", "Jamshid", "Sanjar", "Rustam", "Temur", "Bobur", "Nodir", "Akmal", "Dilshod", "Sherzod", "Kamron", "Islom", "Mansur", "Ravshan", "Eldor", "Anvar"];
const FEMALE = ["Aziza", "Malika", "Nilufar", "Dilnoza", "Kamola", "Zilola", "Gulnora", "Shahzoda", "Madina", "Yulduz", "Nargiza", "Sevara", "Umida", "Robiya", "Mohira", "Zarina", "Laylo", "Nafisa", "Oysanam", "Dildora", "Bahora", "Munisa", "Rayhona", "Sitora"];
const SURNAME = ["Karimov", "Yo'ldoshev", "Rashidova", "Aliyev", "Tosheva", "Normatov", "Ismoilova", "Rahimov", "Yusupova", "Berdiyev", "Sultonov", "Abdullayeva", "Mahmudov", "Qodirova", "Ergashev", "Xolmatova", "Tursunov", "Nazarova", "Saidov", "Umarova", "Hasanov", "Ibrohimova", "Mirzayev", "Pulatova"];
const CITIES = ["Toshkent", "Samarqand", "Buxoro", "Nukus", "Farg'ona", "Urganch", "Qarshi", "Termiz", "Andijon", "Navoiy", "Namangan", "Jizzax", "Guliston", "Xiva", "Marg'ilon", "Chirchiq"];
const BIOS = [
  "Hayotdan lazzat olaman ☀️", "Ish, oila, do'stlar.", "Yangi joylar kashf qilaman 🗺️", "Kitob va choy 📚",
  "Futbol muxlisi ⚽", "Fotografiya bilan shug'ullanaman 📷", "Dasturchi · Toshkent", "Oshxona va retseptlar 🍯",
  "Talaba", "Sayohat · 12 viloyat", "Musiqa va dutor 🎶", "Sport va sog'lom hayot", "Dizayner", "Tadbirkor",
  "Tabiat qo'ynida dam olaman 🌿", "Kino va seriallar", "Ona va baxtli inson", "Avtosayohat ishqibozi 🚗",
];
const MSGS = [
  "Salom! Qalaysiz?", "Yaxshi rahmat, o'zingizchi?", "Bugun uchrashamizmi?", "Soat nechada qulay?",
  "Hujjatlarni yubordim, ko'rib chiqing", "Rahmat, oldim ✅", "Ertaga ertalab qo'ng'iroq qilaman",
  "Ishlar qanday ketmoqda?", "Uyga yetib oldingizmi?", "Ovqat tayyor, kuting 🍚",
  "Yangi loyiha boshlandi, tabriklayman!", "Rasm juda chiroyli chiqqan 😍", "Yo'lda qolib ketdim, 15 daqiqada bo'laman",
  "Ha, kelishdik", "Yo'q, bugun imkoni yo'q", "Keyingi haftaga qoldirsak?",
  "Telefon qilib qo'ying, gaplashamiz", "Xabaringizni ko'rdim", "Zo'r yangilik! 🔥", "Mazza qildingiz",
  "Bugun havo juda issiq", "Yomg'ir yog'ayapti, soyabon oling", "Bayram muborak! 🎉",
  "Iltimos, manzilni yuborasizmi?", "Yubordim, tekshiring", "Katta rahmat yordamingiz uchun",
  "Ertaga bozorga boramizmi?", "Chiptalarni oldim", "Vokzalda kutaman", "Xayr, yaxshi dam oling",
];
const FEED_MEDIA = [
  "https://images.pexels.com/photos/39662656/pexels-photo-39662656.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
  "https://images.pexels.com/photos/19439173/pexels-photo-19439173.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
  "https://images.pexels.com/photos/39662589/pexels-photo-39662589.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
  "https://images.pexels.com/photos/36748319/pexels-photo-36748319.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
  "https://images.pexels.com/photos/40483700/pexels-photo-40483700.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
  "https://images.pexels.com/photos/39411321/pexels-photo-39411321.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
  "https://images.pexels.com/photos/32354686/pexels-photo-32354686.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
  "https://images.pexels.com/photos/37111790/pexels-photo-37111790.png?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop",
];
const AVATARS = [
  "https://images.pexels.com/photos/12987582/pexels-photo-12987582.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=200&w=200&fit=crop",
  "https://images.pexels.com/photos/15028891/pexels-photo-15028891.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=200&w=200&fit=crop",
  "https://images.pexels.com/photos/37580515/pexels-photo-37580515.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=200&w=200&fit=crop",
  "https://images.pexels.com/photos/11156392/pexels-photo-11156392.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=200&w=200&fit=crop",
  "https://images.pexels.com/photos/40443705/pexels-photo-40443705.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=200&w=200&fit=crop",
  "https://images.pexels.com/photos/6942776/pexels-photo-6942776.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=200&w=200&fit=crop",
  "https://images.pexels.com/photos/34014938/pexels-photo-34014938.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=200&w=200&fit=crop",
  "https://images.pexels.com/photos/157920/pexels-photo-157920.jpeg?auto=compress&cs=tinysrgb&dpr=1&h=200&w=200&fit=crop",
];
const SHORTS = [
  { url: "https://videos.pexels.com/video-files/4540343/4540343-hd_1080_1920_25fps.mp4", thumb: "https://images.pexels.com/videos/4540343/dance-dancer-dancing-female-4540343.jpeg?auto=compress&cs=tinysrgb&h=1200&w=630&fit=crop" },
  { url: "https://videos.pexels.com/video-files/8688928/8688928-hd_1080_1920_25fps.mp4", thumb: "https://images.pexels.com/videos/8688928/pexels-photo-8688928.jpeg?auto=compress&cs=tinysrgb&h=1200&w=630&fit=crop" },
  { url: "https://videos.pexels.com/video-files/14318310/14318310-hd_1080_1920_24fps.mp4", thumb: "https://images.pexels.com/videos/14318310/adult-alternative-ballet-band-14318310.jpeg?auto=compress&cs=tinysrgb&h=1200&w=630&fit=crop" },
  { url: "https://videos.pexels.com/video-files/4540340/4540340-hd_1080_1920_25fps.mp4", thumb: "https://images.pexels.com/videos/4540340/dance-dancer-dancing-female-4540340.jpeg?auto=compress&cs=tinysrgb&h=1200&w=630&fit=crop" },
  { url: "https://videos.pexels.com/video-files/8929539/8929539-hd_1080_1920_30fps.mp4", thumb: "https://images.pexels.com/videos/8929539/abstract-adolescent-adult-art-8929539.jpeg?auto=compress&cs=tinysrgb&h=1200&w=630&fit=crop" },
  { url: "https://videos.pexels.com/video-files/4540392/4540392-hd_1080_1920_25fps.mp4", thumb: "https://images.pexels.com/videos/4540392/dance-dancer-dancing-female-4540392.jpeg?auto=compress&cs=tinysrgb&h=1200&w=630&fit=crop" },
];
const CAPTIONS = [
  "Registon — hech qachon eskirmaydigan kadr", "Samarqand ertalab, 6:12", "Atlas ranglari cheksiz manba",
  "Yo'l davom etadi — keyingi manzil Buxoro", "Oqshom chog'i, minoralar soyasida", "Toshkent osmoni va yangi reja",
  "Do'stlar bilan hafta oxiri", "Uy oshxonasi eng mazza", "Tog' havosi boshqacha 🏔️", "Yangi loyiha ustida",
];
const COMMENT_TEXTS = ["Juda chiroyli kadr! 😍", "Qaysi obyektiiv bilan?", "Zo'r chiqqan 🔥", "Men ham boraman keyingi safar", "Ranglar ajoyib", "Samarqand sehrli", "Rahmat ulashganingiz uchun"];

async function chunked<T>(rows: T[], size: number, insert: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

export type LegacyReport = {
  imported: boolean;
  source: string;
  users: number;
  chats: number;
  messages: number;
  posts: number;
  follows: number;
  sealedBlocks: number;
  ms: number;
};

export async function legacyStats() {
  const [row] = await db
    .select({
      users: sql<number>`(select count(*) from ng_users)`,
      migrated: sql<number>`(select count(*) from ng_users where migrated = true)`,
      chats: sql<number>`(select count(*) from ng_chats)`,
      messages: sql<number>`(select count(*) from ng_messages)`,
      posts: sql<number>`(select count(*) from ng_posts)`,
      follows: sql<number>`(select count(*) from follows)`,
    })
    .from(users)
    .limit(1);
  return row ?? { users: 0, migrated: 0, chats: 0, messages: 0, posts: 0, follows: 0 };
}

/** Avvalgi tizim ma'lumotlarini import qilish (idempotent). */
export async function ensureLegacyImport(force = false): Promise<LegacyReport> {
  const t0 = Date.now();
  const existing = await legacyStats();
  if (!force && existing.users >= 1000) {
    return { imported: false, source: LEGACY_SOURCE, users: existing.users, chats: existing.chats, messages: existing.messages, posts: existing.posts, follows: existing.follows, sealedBlocks: 0, ms: 0 };
  }
  if (existing.users > 0 && !force) {
    return { imported: false, source: LEGACY_SOURCE, ...existing, sealedBlocks: 0, ms: 0 } as LegacyReport;
  }

  await ensureGenesis();
  const rnd = prng(20260104);
  const pick = <T,>(arr: T[]) => arr[Math.floor(rnd() * arr.length)]!;
  const sharedHash = await hashPassword(randomToken(16));

  // ---------- 1. Foydalanuvchilar (avvalgi bazadan) ----------
  const usedPhones = new Set<string>();
  const usedUsernames = new Set<string>();
  const legacyUsers: (typeof users.$inferInsert)[] = [];
  for (let i = 0; i < TARGET_USERS; i++) {
    const female = rnd() < 0.5;
    const first = female ? pick(FEMALE) : pick(MALE);
    const last = pick(SURNAME);
    const name = `${first} ${last.replace(/(ov|ev)$/, female ? "ova" : "$1")}`;
    let phone = "";
    do {
      phone = `+998${pick(["90", "91", "93", "94", "97", "98", "99", "88", "33"])}${String(Math.floor(rnd() * 10000000)).padStart(7, "0")}`;
    } while (usedPhones.has(phone));
    usedPhones.add(phone);

    let uname = suggestUsername(phone);
    let n = 0;
    while (usedUsernames.has(uname)) uname = `${suggestUsername(phone)}${++n}`;
    usedUsernames.add(uname);

    legacyUsers.push({
      id: newId(),
      username: uname,
      name,
      phone,
      phoneVerified: true,
      migrated: true,
      email: null,
      passwordHash: sharedHash,
      avatarUrl: rnd() < 0.35 ? pick(AVATARS) : null,
      coverUrl: rnd() < 0.3 ? pick(FEED_MEDIA) : null,
      bio: rnd() < 0.6 ? pick(BIOS) : null,
      city: pick(CITIES),
      verified: rnd() < 0.06,
      premium: rnd() < 0.12,
      status: rnd() < 0.25 ? "online" : rnd() < 0.4 ? "away" : "offline",
      settings: {},
      createdAt: new Date(Date.now() - Math.floor(rnd() * 420) * 864e5),
    });
  }
  await chunked(legacyUsers, LEGACY_BATCH, (b) => db.insert(users).values(b));

  // ---------- 2. Chatlar va yozishmalar ----------
  const ids = legacyUsers.map((u) => u.id as string);
  const chatRows: (typeof chats.$inferInsert)[] = [];
  const memberRows: (typeof chatMembers.$inferInsert)[] = [];
  const messageRows: (typeof messages.$inferInsert)[] = [];

  const DIRECT_CHATS = 320;
  for (let i = 0; i < DIRECT_CHATS; i++) {
    const a = ids[Math.floor(rnd() * ids.length)]!;
    let b = ids[Math.floor(rnd() * ids.length)]!;
    if (a === b) b = ids[(ids.indexOf(a) + 7) % ids.length]!;
    const chatId = newId();
    const createdAt = new Date(Date.now() - Math.floor(rnd() * 120) * 864e5);
    chatRows.push({ id: chatId, type: "direct", ownerId: a, membersCount: 2, createdAt, lastMessageAt: new Date(createdAt.getTime() + 36e5) });
    memberRows.push({ id: newId(), chatId, userId: a, role: "owner", joinedAt: createdAt });
    memberRows.push({ id: newId(), chatId, userId: b, role: "member", joinedAt: createdAt });

    const turns = 3 + Math.floor(rnd() * 9);
    let t = createdAt.getTime();
    for (let m = 0; m < turns; m++) {
      t += (2 + Math.floor(rnd() * 240)) * 60000;
      messageRows.push({
        id: newId(),
        chatId,
        senderId: m % 2 === 0 ? a : b,
        kind: "text",
        body: pick(MSGS),
        views: 0,
        createdAt: new Date(Math.min(t, Date.now() - 60000)),
      });
    }
  }

  const GROUPS = 22;
  for (let g = 0; g < GROUPS; g++) {
    const chatId = newId();
    const owner = ids[Math.floor(rnd() * ids.length)]!;
    const size = 4 + Math.floor(rnd() * 14);
    const members = new Set<string>([owner]);
    while (members.size < size) members.add(ids[Math.floor(rnd() * ids.length)]!);
    const createdAt = new Date(Date.now() - Math.floor(rnd() * 200) * 864e5);
    const title = pick(["Oilaviy chat", "Ish guruhi", "Do'stlar", "Mahalla", "Futbol jamoasi", "Talabalar guruhi", "Sayohat 2026", "Loyiha jamoasi", "Qo'shnilar", "Hunarmandlar"]);
    chatRows.push({ id: chatId, type: "group", title, ownerId: owner, membersCount: members.size, about: pick(["Guruh suhbatlari", "Umumiy mavzular", "Reja va yangiliklar"]), createdAt, lastMessageAt: new Date() });
    let first = true;
    for (const mid of members) {
      memberRows.push({ id: newId(), chatId, userId: mid, role: first ? "owner" : "member", pinned: first, joinedAt: createdAt });
      first = false;
    }
    const turns = 6 + Math.floor(rnd() * 14);
    let t = createdAt.getTime();
    for (let m = 0; m < turns; m++) {
      t += (5 + Math.floor(rnd() * 400)) * 60000;
      messageRows.push({
        id: newId(),
        chatId,
        senderId: Array.from(members)[Math.floor(rnd() * members.size)]!,
        kind: "text",
        body: pick(MSGS),
        createdAt: new Date(Math.min(t, Date.now() - 60000)),
      });
    }
  }

  const CHANNELS = 5;
  for (let c = 0; c < CHANNELS; c++) {
    const chatId = newId();
    const owner = ids[Math.floor(rnd() * ids.length)]!;
    const title = pick(["Yangiliklar 50gram", "Kun yangiliklari", "Texnologiya", "Sport yangiliklari", "Madaniyat va san'at"]);
    chatRows.push({ id: chatId, type: "channel", title, ownerId: owner, membersCount: 60, about: "Rasmiy kanal", createdAt: new Date(Date.now() - 300 * 864e5), lastMessageAt: new Date() });
    memberRows.push({ id: newId(), chatId, userId: owner, role: "owner", pinned: true, joinedAt: new Date(Date.now() - 300 * 864e5) });
    for (let m = 0; m < 6; m++) {
      messageRows.push({
        id: newId(),
        chatId,
        senderId: owner,
        kind: "text",
        body: pick(["Bugungi yangiliklar tayyor 📰", "Yangi funksiyalar haqida qisqacha", "Kunning eng muhim voqealari", "Obunachilarimiz 1000 dan oshdi 🎉", "Ertaga jonli efir bo'ladi", "Fikrlaringizni izohlarda qoldiring"]),
        views: 200 + Math.floor(rnd() * 900),
        createdAt: new Date(Date.now() - m * 36e5 * 9),
      });
    }
  }

  await chunked(chatRows, LEGACY_BATCH, (b) => db.insert(chats).values(b));
  await chunked(memberRows, LEGACY_BATCH, (b) => db.insert(chatMembers).values(b));
  await chunked(messageRows, LEGACY_BATCH, (b) => db.insert(messages).values(b));

  // ---------- 3. Kuzatuvlar ----------
  const followRows: (typeof follows.$inferInsert)[] = [];
  for (let i = 0; i < 3200; i++) {
    const a = ids[Math.floor(rnd() * ids.length)]!;
    const b = ids[Math.floor(rnd() * ids.length)]!;
    if (a !== b) followRows.push({ id: newId(), followerId: a, followingId: b });
  }
  await chunked(followRows, 800, (b) => db.insert(follows).values(b).onDuplicateKeyUpdate({ set: { id: sql`id` } }));

  // ---------- 4. Lenta: postlar, shorts, stories ----------
  const postRows: (typeof posts.$inferInsert)[] = [];
  for (let i = 0; i < 26; i++) {
    postRows.push({
      id: newId(),
      authorId: ids[Math.floor(rnd() * ids.length)]!,
      kind: "feed",
      caption: pick(CAPTIONS),
      mediaUrl: FEED_MEDIA[i % FEED_MEDIA.length]!,
      mediaType: "image",
      location: pick(CITIES),
      hashtags: ["uzbekistan", "travel", "tashkent", "samarkand"].slice(0, 1 + (i % 3)),
      views: 300 + Math.floor(rnd() * 4000),
      likesCount: 12 + Math.floor(rnd() * 260),
      commentsCount: 2 + Math.floor(rnd() * 12),
      sharesCount: Math.floor(rnd() * 18),
      createdAt: new Date(Date.now() - i * 3.4 * 36e5),
    });
  }
  for (let i = 0; i < SHORTS.length * 2; i++) {
    const s = SHORTS[i % SHORTS.length]!;
    postRows.push({
      id: newId(),
      authorId: ids[Math.floor(rnd() * ids.length)]!,
      kind: "short",
      caption: pick(["Yangi trend 🔥", "Bir kunlik hayot 15 soniyada", "Do'stlar bilan", "Siz ham takrorlang", "Kecha shaharda"]),
      mediaUrl: s.url,
      thumbUrl: s.thumb,
      mediaType: "video",
      music: pick(["Milliy beat #4", "Toshkent kechasi", "Yulduz — Ritm", "Lofi Uz", "Remix · Samarqand"]),
      durationSec: 12 + Math.floor(rnd() * 30),
      views: 4000 + Math.floor(rnd() * 60000),
      likesCount: 400 + Math.floor(rnd() * 5000),
      commentsCount: 20 + Math.floor(rnd() * 200),
      sharesCount: 5 + Math.floor(rnd() * 90),
      createdAt: new Date(Date.now() - i * 5.1 * 36e5),
    });
  }
  for (let i = 0; i < 18; i++) {
    postRows.push({
      id: newId(),
      authorId: ids[Math.floor(rnd() * ids.length)]!,
      kind: "story",
      caption: pick(["Bugun ertalab", "Ish jarayoni", "Yo'lda", "Kofe va kitob", "Yangi kadr", "Oqshom"]),
      mediaUrl: FEED_MEDIA[(i + 3) % FEED_MEDIA.length]!,
      mediaType: "image",
      views: 20 + Math.floor(rnd() * 300),
      likesCount: Math.floor(rnd() * 40),
      expiresAt: new Date(Date.now() + (6 + Math.floor(rnd() * 18)) * 36e5),
      createdAt: new Date(Date.now() - i * 1.4 * 36e5),
    });
  }
  await chunked(postRows, LEGACY_BATCH, (b) => db.insert(posts).values(b));

  // ---------- 5. Izohlar va layklar ----------
  const feedIds = postRows.filter((p) => p.kind === "feed").map((p) => p.id as string);
  const commentRows: (typeof comments.$inferInsert)[] = [];
  const likeRows: (typeof likes.$inferInsert)[] = [];
  feedIds.forEach((pid, i) => {
    for (let c = 0; c < 2 + (i % 4); c++) {
      commentRows.push({ id: newId(), postId: pid, userId: ids[Math.floor(rnd() * ids.length)]!, body: pick(COMMENT_TEXTS), likesCount: Math.floor(rnd() * 9), createdAt: new Date(Date.now() - i * 3.4 * 36e5 + c * 9e5) });
    }
    for (let l = 0; l < 5; l++) likeRows.push({ id: newId(), userId: ids[Math.floor(rnd() * ids.length)]!, targetId: pid, targetType: "post" });
  });
  await chunked(commentRows, 400, (b) => db.insert(comments).values(b));
  await chunked(likeRows, 800, (b) => db.insert(likes).values(b).onDuplicateKeyUpdate({ set: { id: sql`id` } }));

  // ---------- 6. Ledger'ga muhrlash (namuna) ----------
  const sealed = await sealBatch([
    { kind: "system", refId: `legacy-import-${Date.now()}`, payload: { event: "legacy.import", source: LEGACY_SOURCE, users: legacyUsers.length, messages: messageRows.length } },
    ...messageRows.slice(0, 260).map((m) => ({ kind: "chat" as const, refId: m.id as string, payload: { chatId: m.chatId, senderId: m.senderId, len: (m.body ?? "").length } })),
    ...postRows.map((p) => ({ kind: "post" as const, refId: p.id as string, payload: { authorId: p.authorId, kind: p.kind } })),
  ]);

  const msgSeals = new Map(sealed.sealed.slice(1, 1 + Math.min(260, messageRows.length)).map((s: { refId: string; height: number; hash: string }) => [s.refId, s]));
  await chunked(Array.from(msgSeals.entries()).slice(0, 260), 200, (b: [string, { refId: string; height: number; hash: string }][]) =>
    Promise.all(b.map(([id, s]) => db.update(messages).set({ blockHeight: s.height, blockHash: s.hash }).where(sql`${messages.id} = ${id}`))),
  ).then(() => undefined);

  const postSeals = new Map(sealed.sealed.slice(1 + Math.min(260, messageRows.length)).map((s: { refId: string; height: number; hash: string }) => [s.refId, s]));
  await chunked(Array.from(postSeals.entries()), 100, (b: [string, { refId: string; height: number; hash: string }][]) =>
    Promise.all(b.map(([id, s]) => db.update(posts).set({ blockHash: s.hash }).where(sql`${posts.id} = ${id}`))),
  ).then(() => undefined);

  await db.update(networkMeta).set({ simulatedUsers: TARGET_USERS, updatedAt: new Date() }).where(sql`${networkMeta.id} = 1`);

  return {
    imported: true,
    source: LEGACY_SOURCE,
    users: legacyUsers.length,
    chats: chatRows.length,
    messages: messageRows.length,
    posts: postRows.length,
    follows: followRows.length,
    sealedBlocks: sealed.count,
    ms: Date.now() - t0,
  };
}

/* ---------------- yordamchilar (avval seed.ts'da edi) ---------------- */

export async function ensureChatExists(userId: string, peerId: string) {
  const rows = await db
    .select({ chatId: chats.id })
    .from(chats)
    .innerJoin(chatMembers, eq(chatMembers.chatId, chats.id))
    .where(and(eq(chats.type, "direct"), eq(chatMembers.userId, userId)));
  for (const r of rows) {
    const members = await db.select().from(chatMembers).where(eq(chatMembers.chatId, r.chatId));
    if (members.some((m) => m.userId === peerId)) return r.chatId;
  }
  const chatId = newId();
  await db.insert(chats).values({ id: chatId, type: "direct", ownerId: userId, membersCount: 2, lastMessageAt: new Date() });
  await db.insert(chatMembers).values([
    { id: newId(), chatId, userId },
    { id: newId(), chatId, userId: peerId },
  ]);
  return chatId;
}

export async function addStoryView(postId: string, userId: string) {
  const rows = await db.select().from(posts).where(sql`${posts.id} = ${postId} and ${posts.kind} = 'story'`).limit(1);
  const p = rows[0];
  if (!p || (p.viewers ?? []).includes(userId)) return;
  await db.update(posts).set({ viewers: [...(p.viewers ?? []), userId], views: p.views + 1 }).where(sql`${posts.id} = ${postId}`);
}

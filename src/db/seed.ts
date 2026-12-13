import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "./index";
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
  seedState,
  userSettings,
  users,
} from "./schema";
import { insertReturningId } from "./tidb";

const TAEWONDO_1 =
  "https://images.pexels.com/photos/6253172/pexels-photo-6253172.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800";
const TAEWONDO_2 =
  "https://images.pexels.com/photos/5999194/pexels-photo-5999194.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800";
const TAEWONDO_3 =
  "https://images.pexels.com/photos/5999196/pexels-photo-5999196.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800";
const TECH_1 =
  "https://images.pexels.com/photos/26150608/pexels-photo-26150608.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=627&w=1200";
const TECH_2 =
  "https://images.pexels.com/photos/25809255/pexels-photo-25809255.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=627&w=1200";
const TECH_3 =
  "https://images.pexels.com/photos/6612383/pexels-photo-6612383.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=627&w=1200";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

type MemberSeed = {
  username: string;
  role?: "egasi" | "admin" | "azo";
  pinned?: boolean;
  muted?: boolean;
  unread?: number;
};

const SEED_UNREAD: Record<string, number> = {
  behruz: 2,
  nodira: 0,
  sardor: 1,
  dilnoza: 2,
  kamola: 0,
  jasur: 0,
  xodim: 2,
  jigarbandlar: 2,
  sinfdoshlar: 4,
  "ai-simplify": 1,
  "koz-nuri": 0,
  "mi-service": 0,
  jamoa: 0,
};

type MessageSeed = {
  from: string;
  body?: string;
  kind?: "matn" | "rasm" | "fayl" | "ovoz" | "kvitansiya" | "tizim";
  mediaUrl?: string;
  fileName?: string;
  fileSize?: string;
  meta?: Record<string, string | number>;
  forwardedFrom?: string;
  minutesAgo: number;
};

type ChatSeed = {
  key: string;
  kind: "dm" | "guruh" | "kanal" | "saqlangan" | "xizmat";
  title: string;
  username?: string;
  description?: string;
  emoji: string;
  avatarColor: string;
  verified?: boolean;
  owner: string;
  folder?: string;
  members: MemberSeed[];
  messages: MessageSeed[];
};

const userSeeds = [
  {
    username: "ismoil",
    name: "Ismoil Karimov",
    phone: "+998901234567",
    emoji: "🧑🏻‍💻",
    avatarColor: "#3b9bff",
    bio: "50gram asoschisi · Mahsulot va muhandislik",
  },
  {
    username: "behruz",
    name: "Behruz Umarov",
    phone: "+998935558877",
    emoji: "🥋",
    avatarColor: "#fb8b3c",
    bio: "Taekvondo murabbiyi · Xalqaro toifadagi hakam",
  },
  {
    username: "nodira",
    name: "Nodira Yusupova",
    phone: "+998971112233",
    emoji: "👩🏻‍💻",
    avatarColor: "#8b5cf6",
    bio: "Frontend dasturchi · 50gram jamoasi",
  },
  {
    username: "sardor",
    name: "Sardor Aliyev",
    phone: "+998909876543",
    emoji: "🧑🏻‍💼",
    avatarColor: "#2fbe7a",
    bio: "Biznes konsultant · GRAND MEBEL",
  },
  {
    username: "dilnoza",
    name: "Dilnoza Karimova",
    phone: "+998994445566",
    emoji: "🎨",
    avatarColor: "#f0609a",
    bio: "Dizayner va illyustrator",
  },
  {
    username: "jasur",
    name: "Jasurbek Tursunov",
    phone: "+998887778899",
    emoji: "🚀",
    avatarColor: "#22c3d6",
    bio: "Sun'iy intellekt bo'yicha mutaxassis",
  },
  {
    username: "kamola",
    name: "Kamola Rasulova",
    phone: "+998933334455",
    emoji: "📚",
    avatarColor: "#eab308",
    bio: "O'qituvchi · Sinf rahbari",
  },
  {
    username: "xodim",
    name: "50gram Xizmatlari",
    phone: "+998781200050",
    emoji: "🤖",
    avatarColor: "#3b9bff",
    bio: "50gram rasmiy yordam xizmati",
    verified: true,
  },
];

const chatSeeds: ChatSeed[] = [
  {
    key: "behruz",
    kind: "dm",
    title: "Behruz Umarov",
    emoji: "🥋",
    avatarColor: "#fb8b3c",
    owner: "ismoil",
    members: [{ username: "behruz" }],
    messages: [
      { from: "behruz", kind: "rasm", mediaUrl: TAEWONDO_1, body: "Bugungi mashg'ulotdan lavha 🥋", minutesAgo: 2880 },
      { from: "ismoil", body: "Zo'r chiqqan! Ertaga ham mashg'ulot bo'ladimi?", minutesAgo: 2870 },
      { from: "behruz", body: "Ha, ertalab 7:00 da boshlaymiz. Kechikmang 😅", minutesAgo: 2860 },
      { from: "behruz", kind: "rasm", mediaUrl: TAEWONDO_2, body: "Yangi guruh o'quvchilari ham qatnashyapti", minutesAgo: 240 },
      {
        from: "behruz",
        kind: "kvitansiya",
        body: "To'lov tasdiqlandi",
        minutesAgo: 185,
        meta: {
          bank: "Xazna",
          docTitle: "O'TKAZMA KVITANSIYASI",
          sender: "ISKANDAR SOLIJONOV",
          senderCard: "9860 15** **** 1983",
          receiver: "SHAXNOZA A.",
          receiverCard: "4073 42** **** 1343",
          amount: "50 000 UZS",
          commission: "125 UZS",
          total: "50 125 UZS",
          txId: "67773880",
          date: "12.10.2026 10:08:20",
        },
      },
      { from: "behruz", body: "To'lovni tasdiqladim ✅", minutesAgo: 180 },
      { from: "ismoil", body: "Rahmat, ko'rdim! Ertaga ko'rishguncha 👋", minutesAgo: 120 },
      { from: "behruz", body: "Ertalab 6:45 da zalda bo'ling, isinishni boshlaymiz.", minutesAgo: 12 },
    ],
  },
  {
    key: "nodira",
    kind: "dm",
    title: "Nodira Yusupova",
    emoji: "👩🏻‍💻",
    avatarColor: "#8b5cf6",
    owner: "ismoil",
    members: [{ username: "nodira" }],
    messages: [
      { from: "nodira", body: "Ismoil, 50gram chat ro'yxati dizayni tayyor. Rasmni yuboryapman.", minutesAgo: 90 },
      { from: "nodira", kind: "rasm", mediaUrl: TECH_1, body: "Yangi ko'rinish — tungi rejim", minutesAgo: 88 },
      { from: "ismoil", body: "Juda toza chiqqan 🔥 Tezlik ham darhol seziladi.", minutesAgo: 70 },
      { from: "nodira", body: "Rahmat! Yangi reliz 1 soniyada ochiladi ⚡️", minutesAgo: 22 },
    ],
  },
  {
    key: "sardor",
    kind: "dm",
    title: "Sardor Aliyev",
    emoji: "🧑🏻‍💼",
    avatarColor: "#2fbe7a",
    owner: "ismoil",
    members: [{ username: "sardor" }],
    messages: [
      { from: "sardor", body: "Assalomu alaykum! GRAND MEBEL saytini yangilayapmiz.", minutesAgo: 320 },
      { from: "sardor", kind: "fayl", body: "grand-mebel-taklif.pdf", fileName: "grand-mebel-taklif.pdf", fileSize: "2.4 MB", minutesAgo: 318 },
      { from: "ismoil", body: "Taklifni ko'rib chiqdim, ertaga aniq javob beraman.", minutesAgo: 300 },
      { from: "sardor", body: "Yaxshi, kutaman. Rahmat! 🙏", minutesAgo: 60 },
    ],
  },
  {
    key: "dilnoza",
    kind: "dm",
    title: "Dilnoza Karimova",
    emoji: "🎨",
    avatarColor: "#f0609a",
    owner: "ismoil",
    members: [{ username: "dilnoza", unread: 2 }],
    messages: [
      { from: "dilnoza", body: "Yangi logotip variantlarini tayyorladim 🎨", minutesAgo: 210 },
      { from: "dilnoza", kind: "rasm", mediaUrl: TECH_2, body: "50gram logotip taqdimoti", minutesAgo: 208 },
      { from: "dilnoza", body: "2-variant menga eng yoqqani. Fikringiz qanday?", minutesAgo: 205 },
    ],
  },
  {
    key: "kamola",
    kind: "dm",
    title: "Kamola Rasulova",
    emoji: "📚",
    avatarColor: "#eab308",
    owner: "ismoil",
    members: [{ username: "kamola" }],
    messages: [
      { from: "kamola", body: "Sinfdoshlar guruhiga qo'shildingizmi?", minutesAgo: 1400 },
      { from: "ismoil", body: "Ha, qo'shildim. Rahmat! Yakshanba uchrashuviga kelaman.", minutesAgo: 1390 },
      { from: "kamola", body: "Ajoyib! Manzilni guruhga tashladim 🌟", minutesAgo: 1380 },
    ],
  },
  {
    key: "jasur",
    kind: "dm",
    title: "Jasurbek Tursunov",
    emoji: "🚀",
    avatarColor: "#22c3d6",
    owner: "ismoil",
    members: [{ username: "jasur" }],
    messages: [
      { from: "jasur", body: "AI Simplify kanaliga yangi post chiqdi, o'qib ko'ring.", minutesAgo: 1500 },
      { from: "ismoil", body: "Albatta, rahmat. Bugun kechqurun muhokama qilamiz.", minutesAgo: 1480 },
    ],
  },
  {
    key: "xodim",
    kind: "xizmat",
    title: "50gram Xizmatlari",
    emoji: "🤖",
    avatarColor: "#3b9bff",
    verified: true,
    owner: "xodim",
    members: [{ username: "xodim" }],
    messages: [
      {
        from: "xodim",
        body: "Assalomu alaykum, Ismoil! 👋 50gram'ga xush kelibsiz. Bu yerda xabar almashishingiz, video qo'ng'iroq qilishingiz, kanal va guruhlar ochib jonli efirga chiqishingiz mumkin.",
        minutesAgo: 5000,
      },
      {
        from: "xodim",
        body: "Barcha sozlamalar — «Sozlamalar» bo'limida: mavzu, ranglar, shrift, maxfiylik va jonli efir sifati. Kamera va mikrofonga ruxsat berishni unutmang 🎥",
        minutesAgo: 4990,
      },
      { from: "ismoil", body: "Rahmat, hammasi juda tushunarli! 🤝", minutesAgo: 4980 },
    ],
  },
  {
    key: "jigarbandlar",
    kind: "guruh",
    title: "JIGARBANDLARIM",
    description: "Doimiy jamoamiz: mashg'ulotlar, sayohatlar va yangi loyihalar.",
    emoji: "👥",
    avatarColor: "#fb8b3c",
    owner: "behruz",
    folder: "asosiy",
    members: [
      { username: "behruz", role: "egasi" },
      { username: "sardor", role: "admin" },
      { username: "dilnoza" },
      { username: "jasur" },
      { username: "nodira" },
    ],
    messages: [
      { from: "behruz", kind: "tizim", body: "Behruz Umarov guruhni yaratdi", minutesAgo: 4300 },
      { from: "behruz", body: "Assalomu alaykum, jigar bandlar! 👋 Yangi guruhga xush kelibsiz.", minutesAgo: 4290 },
      { from: "sardor", body: "Va alaykum assalom! Qachon yig'ilamiz?", minutesAgo: 4280 },
      { from: "jasur", body: "Shanba kuni tog'ga chiqamizmi? 🏔", minutesAgo: 4200 },
      { from: "dilnoza", body: "Men roziman! Kamera olib kelaman 📸", minutesAgo: 4190 },
      { from: "behruz", kind: "rasm", mediaUrl: TAEWONDO_3, body: "Yaxshi, shanbaga shunday tayyorgarlik ko'ramiz!", minutesAgo: 4170 },
      { from: "nodira", body: "Ertaga mashg'ulot 7:00 da, to'g'rimi?", minutesAgo: 40 },
      { from: "behruz", body: "Ha, 7:00. Kechikmaymiz! 💪", minutesAgo: 36 },
    ],
  },
  {
    key: "sinfdoshlar",
    kind: "guruh",
    title: "Sinfdoshlar",
    description: "12-maktab bitiruvchilari. Uchrashuvlar va xabarlar.",
    emoji: "🎓",
    avatarColor: "#eab308",
    owner: "kamola",
    folder: "oqish",
    members: [
      { username: "kamola", role: "egasi" },
      { username: "nodira" },
      { username: "sardor" },
      { username: "dilnoza" },
      { username: "jasur" },
    ],
    messages: [
      { from: "kamola", body: "Assalomu alaykum, sinfdoshlar! Yakshanba kuni uchrashuv bo'ladi.", minutesAgo: 2400 },
      { from: "nodira", body: "Men albatta kelaman! 😍", minutesAgo: 2360 },
      { from: "dilnoza", body: "Men ham kelaman, kechiksam uzr.", minutesAgo: 2340 },
      { from: "sardor", body: "Kechikaman ehtimol, ishdan keyin kelaman.", minutesAgo: 640 },
      { from: "jasur", body: "Rejadagi joyni tashlang, taksi bilan kelaman.", minutesAgo: 620 },
      { from: "kamola", body: "Manzil: Chilonzor, 12-maktab, soat 12:00 da kutamiz 🎉", minutesAgo: 600 },
    ],
  },
  {
    key: "ai-simplify",
    kind: "kanal",
    title: "AI Simplify",
    username: "ai_simplify",
    description: "Sun'iy intellekt yangiliklari, amaliy qo'llanmalar va tahlillar. Har kuni yangi post.",
    emoji: "🧠",
    avatarColor: "#8b5cf6",
    verified: true,
    owner: "jasur",
    folder: "ish",
    members: [
      { username: "jasur", role: "egasi" },
      { username: "nodira" },
      { username: "dilnoza" },
      { username: "behruz" },
    ],
    messages: [
      { from: "jasur", body: "🧠 Google yangi Dots modelini taqdim etdi. AI Simplify kanalida batafsil tahlil.", minutesAgo: 630 },
      { from: "jasur", kind: "rasm", mediaUrl: TECH_1, body: "Sun'iy intellekt bilan ish unumdorligini oshirish yo'llari", minutesAgo: 620 },
      { from: "jasur", body: "Kanalga do'stlaringizni taklif qiling: 50gram.uz/ai_simplify", minutesAgo: 610 },
    ],
  },
  {
    key: "koz-nuri",
    kind: "kanal",
    title: "KO'Z NURI",
    username: "koz_nuri",
    description: "Ko'z salomatligi bo'yicha mutaxassis maslahatlari. Turkiyadan 17 yillik tajriba.",
    emoji: "👁",
    avatarColor: "#22c3d6",
    owner: "sardor",
    folder: "ish",
    members: [
      { username: "sardor", role: "egasi" },
      { username: "kamola" },
      { username: "dilnoza" },
    ],
    messages: [
      {
        from: "sardor",
        body: "Ko'zlaringizni kuchli mutaxassisga ishoning! Turkiyadan 17 yillik tajribaga ega mutaxassis qabul qiladi.",
        minutesAgo: 2700,
      },
      { from: "sardor", body: "Manzil: Toshkent, Chilonzor. Qabul: dushanba–shanba, 9:00–18:00.", minutesAgo: 2600 },
    ],
  },
  {
    key: "mi-service",
    kind: "kanal",
    title: "MI Service Pro",
    username: "mi_service_pro",
    description: "Samsung va boshqa brendlar bo'yicha barcha turdagi servis xizmatlari. Kafolat bilan.",
    emoji: "🛠",
    avatarColor: "#2fbe7a",
    verified: true,
    owner: "sardor",
    folder: "ish",
    members: [
      { username: "sardor", role: "egasi" },
      { username: "jasur" },
    ],
    messages: [
      { from: "sardor", body: "Barcha turdagi servis xizmatlari. Ishni box shartnoma asosida bajaramiz.", minutesAgo: 2550 },
      { from: "sardor", kind: "rasm", mediaUrl: TECH_3, body: "Yangi jihozlar bilan ishlaymiz", minutesAgo: 2540 },
      { from: "sardor", body: "Ish vaqti: 9:00 – 20:00. Telefon: +998 71 200 30 40", minutesAgo: 2530 },
    ],
  },
  {
    key: "jamoa",
    kind: "guruh",
    title: "50gram jamoasi",
    description: "Mahsulot jamoasi: relizlar, dizayn va jonli efirlar.",
    emoji: "🚀",
    avatarColor: "#3b9bff",
    owner: "ismoil",
    folder: "asosiy",
    members: [
      { username: "ismoil", role: "egasi" },
      { username: "nodira", role: "admin" },
      { username: "dilnoza" },
      { username: "jasur" },
    ],
    messages: [
      { from: "ismoil", body: "Bugun 20:00 da 50gram 1.0 taqdimoti jonli efirda bo'ladi 🎥", minutesAgo: 120 },
      { from: "nodira", body: "Havolani yuboring, hammaga tarqatamiz!", minutesAgo: 110 },
      { from: "ismoil", kind: "tizim", body: "Jonli efir boshlandi: «50gram 1.0 taqdimoti»", minutesAgo: 25 },
    ],
  },
];

async function insertMessages(chatId: number, seeds: MessageSeed[], userIds: Map<string, number>, needIds = false) {
  if (seeds.length === 0) return [] as number[];
  // Idempotent: chatda xabar bo'lsa — qayta kiritmaymiz
  const existingRows = await db
    .select({ id: messages.id })
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(asc(messages.id));
  if (existingRows.length > 0) return needIds ? existingRows.map((row) => row.id) : [];
  // BATCH (atomar): bitta so'rovda barcha xabarlar — TiDB throttling'ga chidamli,
  // qismiy holat (chatda yarim xabarlar) umuman mumkin emas
  await db
    .insert(messages)
    .values(
      seeds.map((message) => ({
        chatId,
        senderId: message.kind === "tizim" ? null : (userIds.get(message.from) ?? null),
        body: message.body ?? "",
        kind: message.kind ?? "matn",
        mediaUrl: message.mediaUrl ?? null,
        fileName: message.fileName ?? null,
        fileSize: message.fileSize ?? null,
        meta: message.meta ?? null,
        forwardedFrom: message.forwardedFrom ?? null,
        createdAt: minutesAgo(message.minutesAgo),
      })),
    );
    await seedPause();
  if (!needIds) return [];
  const inserted = await db
    .select({ id: messages.id })
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(asc(messages.id));
  return inserted.map((row) => row.id);
}

/**
 * Tranzient xatolar (TiDB throttling 429, 5xx, tarmoq) — seed uchun qayta urinish mumkin.
 * Drizzle xatoni o'raydi (DrizzleQueryError) — asl sabab `cause` zanjirida bo'ladi.
 */
function isTransientSeedError(e: unknown): boolean {
  const parts: string[] = [];
  let cur: unknown = e;
  for (let depth = 0; cur && depth < 5; depth++) {
    const err = cur as Error;
    parts.push(String(err.message ?? cur));
    cur = err.cause;
  }
  const msg = parts.join(" | ");
  return /429|9\d\d\d|Too many|Throttl|fetch failed|timeout|ETIMEDOUT|ECONNRESET|network/i.test(msg);
}

/** Seed yozuvlari orasida kichik pauza — TiDB Serverless bepul reja rate limitiga yordam. */
const seedPause = () => new Promise((r) => setTimeout(r, 400));

/**
 * Seed lock: get_lock HTTP drayverda ishlamaydi (har so'rov alohida sessiya —
 * lock osilib qoladi). O'rniga seed_state jadvali atomar "claim" mexanizmi:
 *   • mukammal → seed tugagan, hech narsa qilmaymiz
 *   • jarayonda + yangi (<90s) → boshqa isolate seedlayapti, kutamiz
 *   • jarayonda + eski (≥90s) yoki yo'q → o'zimiz olishamiz
 */
const SEED_STALE_MS = 180_000;

async function claimSeed(): Promise<boolean> {
  // Seed to'liq IDEMPOTENT — lock faqat optimizatsiya (dublikat xavfsizligi uchun emas).
  // Shuning uchun soddalashtirilgan holat tekshiruvi kifoya.
  try {
    const rows = await db.select().from(seedState).where(eq(seedState.id, 1)).limit(1);
    const state = rows[0];
    if (state?.status === "mukammal") {
      // BEPUL TiDB tarifida muhim optimizatsiya: seed bir marta "mukammal" bo'lgach,
      // har bir so'rovda to'liq seed qayta ishga tushmaydi (yuzlab yozuv → throttling
      // → ro'yxatdan o'tish 500 xatolari). CI'da --wipe qilinsa seedState ham bo'shadi
      // va seed yana bir marta ishlaydi.
      return false;
    }
    if (!state) {
      await db.insert(seedState).values({ id: 1, status: "jarayonda", updatedAt: new Date() });
      return true;
    }
    return true; // jarayonda — lekin idempotent seed xavfsiz davom etadi
  } catch {
    return true; // holat aniqlanmasa — baribir urinamiz (idempotent)
  }
}

async function finishSeed(): Promise<void> {
  try {
    await db.update(seedState).set({ status: "mukammal", updatedAt: new Date() }).where(eq(seedState.id, 1));
  } catch {
    // mukammal belgilanmasa ham keyingi urinish davom etadi
  }
}

const DEMO_PASSWORD_HASH =
  "pbkdf2$35000$70c9200891a574626f59621c66382e7c$d13f3ac3de2958d0628a5ee7bb86e485f6893a0a599e42acd29ea73632afbf76";

async function seedDatabaseAttempt(attempt: number): Promise<void> {
  const claimed = await claimSeed();
  if (!claimed) return;
  try {
    const existing = await db.select({ id: users.id }).from(users).limit(1);
    const marker = existing.length
      ? await db
          .select({ id: chats.id })
          .from(chats)
          .where(and(eq(chats.kind, "guruh"), eq(chats.title, "50gram jamoasi")))
          .limit(1)
      : [];
    // To'liq seedlangan (marker = oxirgi qadamning natijasi) — hech narsa qilmaymiz
    if (existing.length > 0 && marker.length > 0) {
      await finishSeed();
      return;
    }
    if (existing.length > 0) {
      console.error("50gram seed: qismiy holat aniqlandi — idempotent to'ldirish davom etadi");
    }

    // Users — batch (atomar, unique username dublikatdan himoyalangan)
    await db
      .insert(users)
      .values(
        userSeeds.map((user) => ({
          ...user,
          passwordHash: DEMO_PASSWORD_HASH,
          lastSeenAt: minutesAgo(3),
          createdAt: minutesAgo(60 * 24 * 40),
        })),
      )
      .onDuplicateKeyUpdate({ set: { username: sql`username` } });
    await seedPause();

    // Id'lar bazadan o'qiladi (MySQL RETURNING yo'q)
    const allUsers = await db.select({ id: users.id, username: users.username }).from(users);
    const userIds = new Map(allUsers.map((user) => [user.username, user.id]));

    await db
      .insert(userSettings)
      .values(
        allUsers.map((user) => ({
          userId: user.id,
          theme: "dark",
          accent: "moviy",
          wallpaper: "tungi",
        })),
      )
      .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
    await seedPause();

    const serviceId = userIds.get("xodim")!;

    // Saqlangan xabarlar (har bir foydalanuvchi uchun — idempotent)
    for (const user of allUsers) {
      const savedExisting = await db
        .select({ id: chats.id })
        .from(chats)
        .where(and(eq(chats.kind, "saqlangan"), eq(chats.ownerId, user.id)))
        .limit(1);
      const savedId = savedExisting[0]
        ? savedExisting[0].id
        : await insertReturningId(chats, {
            kind: "saqlangan",
            title: "Saqlangan xabarlar",
            description: "Faqat siz ko'radigan shaxsiy xotira.",
            emoji: "🔖",
            avatarColor: user.username === "ismoil" ? "#3b9bff" : "#8b5cf6",
            ownerId: user.id,
          });
      await db
        .insert(chatMembers)
        .values({ chatId: savedId, userId: user.id, role: "egasi" })
        .onDuplicateKeyUpdate({ set: { chatId: sql`chat_id` } });
      await seedPause();
      if (user.username === "ismoil") {
        await insertMessages(
          savedId,
          [
            { from: "ismoil", body: "50gram g'oyalari va muhim havolalar shu yerda saqlanadi 🔖", minutesAgo: 3000 },
            { from: "ismoil", kind: "fayl", body: "50gram-arxitektura.pdf", fileName: "50gram-arxitektura.pdf", fileSize: "1.1 MB", minutesAgo: 2000 },
          ],
          userIds,
          false,
        );
      }
    }

    for (const seed of chatSeeds) {
      const ownerId = userIds.get(seed.owner)!;
      // Chatni kind+title bo'yicha topish — qismiy seed'dan keyin dublikat yaratmaydi
      const chatExisting = await db
        .select({ id: chats.id })
        .from(chats)
        .where(and(eq(chats.kind, seed.kind), eq(chats.title, seed.title)))
        .limit(1);
      const chatId = chatExisting[0]
        ? chatExisting[0].id
        : await insertReturningId(chats, {
            kind: seed.kind,
            title: seed.title,
            username: seed.username ?? null,
            description: seed.description ?? "",
            emoji: seed.emoji,
            avatarColor: seed.avatarColor,
            verified: seed.verified ?? false,
            ownerId,
            folder: seed.folder ?? "asosiy",
            isLive: seed.key === "jamoa",
            liveTitle: seed.key === "jamoa" ? "50gram 1.0 taqdimoti" : null,
            createdAt: minutesAgo(60 * 24 * 20),
          });

      const memberRows = [
        ...seed.members.map((member) => ({
          chatId,
          userId: userIds.get(member.username)!,
          role: member.role ?? "azo",
          pinned: member.username === "ismoil" && seed.kind === "dm" && seed.key === "behruz",
          muted: member.muted ?? false,
          unread: member.unread ?? 0,
        })),
      ];

      if (seed.kind === "dm" && !seed.members.some((member) => member.username === "ismoil")) {
        memberRows.push({ chatId, userId: userIds.get("ismoil")!, role: "azo", pinned: false, muted: false, unread: 0 });
      }
      if ((seed.kind === "guruh" || seed.kind === "kanal") && !seed.members.some((member) => member.username === "ismoil")) {
        memberRows.push({ chatId, userId: userIds.get("ismoil")!, role: "azo", pinned: false, muted: false, unread: 0 });
      }

      const messageIds = await insertMessages(chatId, seed.messages, userIds, seed.key === "jigarbandlar" || seed.key === "jamoa" || seed.key === "nodira");

      // A'zolar — batch (atomar, unique (chat_id,user_id))
      await db
        .insert(chatMembers)
        .values(
          memberRows.map((member) => {
            const isMe = member.userId === userIds.get("ismoil");
            const unread = isMe ? (SEED_UNREAD[seed.key] ?? 0) : 0;
            const lastIndex = seed.messages.length - 1;
            const readIndex = Math.max(0, lastIndex - unread);
            const readAt =
              isMe && seed.messages.length > 0
                ? minutesAgo(Math.max(0, seed.messages[readIndex].minutesAgo - 1))
                : new Date();
            return {
              chatId,
              userId: member.userId,
              role: member.role,
              pinned: member.pinned,
              muted: member.muted,
              lastReadAt: readAt,
              joinedAt: minutesAgo(60 * 24 * 19),
            };
          }),
        )
        .onDuplicateKeyUpdate({ set: { chatId: sql`chat_id` } });
      await seedPause();

      if (seed.key === "jigarbandlar" && messageIds.length > 6) {
        await db
          .insert(reactions)
          .values([
            { messageId: messageIds[5], userId: userIds.get("sardor")!, emoji: "🔥" },
            { messageId: messageIds[5], userId: userIds.get("dilnoza")!, emoji: "❤️" },
            { messageId: messageIds[1], userId: userIds.get("nodira")!, emoji: "👍" },
          ])
          .onDuplicateKeyUpdate({ set: { emoji: sql`emoji` } });
      }
      if (seed.key === "jamoa" && messageIds.length > 0) {
        await db
          .insert(reactions)
          .values([{ messageId: messageIds[0], userId: userIds.get("nodira")!, emoji: "🔥" }])
          .onDuplicateKeyUpdate({ set: { emoji: sql`emoji` } });
      }
      if (seed.key === "nodira" && messageIds.length > 1) {
        await db
          .insert(reactions)
          .values([{ messageId: messageIds[1], userId: userIds.get("ismoil")!, emoji: "❤️" }])
          .onDuplicateKeyUpdate({ set: { emoji: sql`emoji` } });
      }
      if (seed.key === "sardor") {
        const callExisting = await db.select({ id: calls.id }).from(calls).where(eq(calls.chatId, chatId)).limit(1);
        if (!callExisting[0]) {
          await db.insert(calls).values([
            {
              chatId,
              initiatorId: userIds.get("sardor")!,
              kind: "video",
              status: "o_tkazildi",
              duration: 0,
              startedAt: minutesAgo(60 * 30),
            },
          ]);
        }
      }
      await seedPause();
    }

    // Qo'ng'iroqlar tarixi
    const callChats = await db
      .select({ id: chats.id, title: chats.title })
      .from(chats)
      .where(sql`${chats.kind} = 'dm'`);
    const chatByTitle = new Map(callChats.map((chat) => [chat.title, chat.id]));

    const callSeeds = [
      { title: "Behruz Umarov", kind: "video", status: "tugadi", duration: 754, minutes: 130, initiator: "ismoil" },
      { title: "Nodira Yusupova", kind: "ovoz", status: "tugadi", duration: 260, minutes: 300, initiator: "nodira" },
      { title: "Sardor Aliyev", kind: "video", status: "o_tkazildi", duration: 0, minutes: 1500, initiator: "sardor" },
      { title: "Dilnoza Karimova", kind: "video", status: "tugadi", duration: 1820, minutes: 2600, initiator: "ismoil" },
    ];

    for (const call of callSeeds) {
      const chatId = chatByTitle.get(call.title);
      if (!chatId) continue;
      const callExisting = await db.select({ id: calls.id }).from(calls).where(eq(calls.chatId, chatId)).limit(1);
      let callId = callExisting[0]?.id;
      if (!callId) {
        callId = await insertReturningId(calls, {
          chatId,
          initiatorId: userIds.get(call.initiator)!,
          kind: call.kind,
          status: call.status,
          duration: call.duration,
          startedAt: minutesAgo(call.minutes),
          answeredAt: call.status === "tugadi" ? minutesAgo(call.minutes) : null,
          endedAt: minutesAgo(call.minutes - Math.ceil(call.duration / 60)),
        });
      }
      const callMemberIds = [...new Set([userIds.get(call.initiator)!, userIds.get("ismoil")!])];
      await db
        .insert(callParticipants)
        .values(
          callMemberIds.map((memberId) => ({
            callId,
            userId: memberId,
            status: "chiqdi",
            joinedAt: minutesAgo(call.minutes),
          })),
        )
        .onDuplicateKeyUpdate({ set: { callId: sql`call_id` } });
      await seedPause();
    }

    // Jonli efirlar
    const jamoa = await db.select({ id: chats.id }).from(chats).where(sql`${chats.title} = '50gram jamoasi'`).limit(1);
    const aiChat = await db.select({ id: chats.id }).from(chats).where(sql`${chats.title} = 'AI Simplify'`).limit(1);
    const jigar = await db.select({ id: chats.id }).from(chats).where(sql`${chats.title} = 'JIGARBANDLARIM'`).limit(1);

    const streamSeeds = [
      {
        slug: "50gram-taqdimoti",
        chatId: jamoa[0]?.id,
        hostId: userIds.get("ismoil")!,
        title: "50gram 1.0 taqdimoti: tezlik va xavfsizlik",
        description: "Yangi messenjer imkoniyatlari, video qo'ng'iroqlar va jonli efirlar. Savollaringizga jonli javob beramiz.",
        coverUrl: TECH_1,
        status: "jonli",
        peakViewers: 128,
        startedAt: minutesAgo(25),
        viewers: ["nodira", "dilnoza", "jasur", "kamola"],
      },
      {
        slug: "ai-unumdorlik",
        chatId: aiChat[0]?.id,
        hostId: userIds.get("jasur")!,
        title: "Sun'iy intellekt bilan ish unumdorligini oshirish",
        description: "Amaliy vositalar va 50gram'da AI dan foydalanish sirlari.",
        coverUrl: TECH_2,
        status: "tugadi",
        peakViewers: 342,
        startedAt: minutesAgo(60 * 26),
        endedAt: minutesAgo(60 * 25),
        viewers: ["nodira", "dilnoza"],
      },
      {
        slug: "taekvondo-texnikasi",
        chatId: jigar[0]?.id,
        hostId: userIds.get("behruz")!,
        title: "Taekvondo texnikasi: yon tepish sirlari",
        description: "Mashg'ulot jonli efiri. Savollarni chatda yozing.",
        coverUrl: TAEWONDO_2,
        status: "tugadi",
        peakViewers: 96,
        startedAt: minutesAgo(60 * 50),
        endedAt: minutesAgo(60 * 49),
        viewers: ["dilnoza"],
      },
    ];

    for (const stream of streamSeeds) {
      if (!stream.chatId) continue;
      const streamExisting = await db
        .select({ id: liveStreams.id })
        .from(liveStreams)
        .where(eq(liveStreams.slug, stream.slug))
        .limit(1);
      const streamId = streamExisting[0]
        ? streamExisting[0].id
        : await insertReturningId(liveStreams, {
            slug: stream.slug,
            chatId: stream.chatId,
            hostId: stream.hostId,
            title: stream.title,
            description: stream.description,
            coverUrl: stream.coverUrl,
            status: stream.status,
            peakViewers: stream.peakViewers,
            startedAt: stream.startedAt,
            endedAt: stream.endedAt ?? null,
          });
      for (const viewer of stream.viewers) {
        await db
          .insert(liveViewers)
          .values({ streamId, userId: userIds.get(viewer)!, joinedAt: minutesAgo(20) })
          .onDuplicateKeyUpdate({ set: { streamId: sql`stream_id` } });
        await seedPause();
      }
      await seedPause();
    }

    // Kontaktlar (unique kalitlar — idempotent)
    const ismoilId = userIds.get("ismoil")!;
    for (const username of ["behruz", "nodira", "sardor", "dilnoza", "jasur", "kamola"]) {
      await db
        .insert(contacts)
        .values({ userId: ismoilId, contactId: userIds.get(username)!, createdAt: minutesAgo(4000) })
        .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
      await seedPause();
    }
    await db
      .insert(contacts)
      .values({ userId: userIds.get("nodira")!, contactId: ismoilId, createdAt: minutesAgo(4000) })
      .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
    await db
      .insert(contacts)
      .values({ userId: userIds.get("behruz")!, contactId: ismoilId, createdAt: minutesAgo(4000) })
      .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });

    // Xizmat hisobi bilan tanishuv suhbati
    const xodimUser = allUsers.find((user) => user.username === "xodim");
    if (xodimUser) {
      await db
        .insert(contacts)
        .values({ userId: serviceId, contactId: ismoilId, createdAt: minutesAgo(4000) })
        .onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
    }

    await finishSeed();
  } catch (error) {
    // seed qisman to'xtadi — status 'jarayonda' qoladi (90s dan keyin qayta claim mumkin)
    throw error;
  }
}

let seedPromise: Promise<void> | null = null;

/** Diagnostika: oxirgi seed xatosi (debug route o'qiydi). */
let lastSeedError: string | null = null;
let lastSeedAt: string | null = null;

export function getSeedDiagnostics(): { lastError: string | null; lastAt: string | null } {
  return { lastError: lastSeedError, lastAt: lastSeedAt };
}

/** CI seed: xatoda throw qiladi (deploy workflow tekshiradi). */
export async function runSeedOnce(): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      await seedDatabaseAttempt(attempt);
      return;
    } catch (error) {
      lastErr = error;
      const transient = isTransientSeedError(error);
      console.error(`50gram CI seed urinish ${attempt}/10 (transient=${transient}):`, String((error as Error)?.message ?? error).slice(0, 300));
      if (!transient || attempt === 10) break;
      await new Promise((r) => setTimeout(r, Math.min(2000 * attempt, 15000)));
    }
  }
  throw lastErr;
}

/** Seed: tranzient TiDB xatolarida qayta urinish (idempotent yozuvlar tufayli xavfsiz). */
export function ensureSeed(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      let lastErr: unknown;
      for (let attempt = 1; attempt <= 12; attempt++) {
        try {
          await seedDatabaseAttempt(attempt);
          lastSeedError = null;
          lastSeedAt = new Date().toISOString();
          return;
        } catch (error) {
          lastErr = error;
          lastSeedError = String((error as Error)?.message ?? error).slice(0, 400);
          lastSeedAt = new Date().toISOString();
          const transient = isTransientSeedError(error);
          console.error(
            `50gram seed urinish ${attempt}/8 xatosi (transient=${transient}):`,
            String((error as Error)?.message ?? error).slice(0, 200),
          );
          if (!transient || attempt === 12) break;
          await new Promise((r) => setTimeout(r, Math.min(3000 * attempt, 20000)));
        }
      }
      throw lastErr;
    })().catch((error) => {
      seedPromise = null;
      console.error("50gram seed yakuniy xato:", String((error as Error)?.message ?? error).slice(0, 300));
    });
  }
  return seedPromise;
}

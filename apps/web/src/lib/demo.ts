/**
 * Full localStorage-backed demo adapter.
 * It implements the exact same surface as the REST client, seeds rich Uzbek
 * content, persists every mutation and broadcasts events to other tabs.
 */
import type {
  AppNotification,
  AuthResponse,
  Chat,
  ChatType,
  Comment,
  ID,
  MediaItem,
  MediaKind,
  Message,
  MessageKind,
  Page,
  Post,
  RealtimeEvent,
  Reel,
  Story,
  UploadResult,
  User,
} from '@50gram/shared';

export const DEMO_STORAGE_KEY = '50gram-demo-v1';
export const DEMO_CODE = '123456';
const CHANNEL_NAME = '50gram-demo';
const ME_ID = 'u1';

export type DemoEvent =
  | { kind: 'realtime'; event: RealtimeEvent }
  | { kind: 'state' };

interface DemoState {
  users: User[];
  following: ID[];
  chats: Chat[];
  messages: Record<ID, Message[]>;
  posts: Post[];
  comments: Record<ID, Comment[]>;
  stories: Story[];
  reels: Reel[];
  reelComments: Record<ID, Comment[]>;
  notifications: AppNotification[];
}

const img = (id: string, w = 1000) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=80`;
const av = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=180&h=180&q=80`;

const VIDEOS = [
  'https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
];

/** Member IDs of the seeded chats, also used to migrate older local demo data. */
const SEED_CHAT_MEMBERS: Record<ID, ID[]> = {
  c1: ['u1', 'u2'],
  c2: ['u1', 'u2', 'u3', 'u4', 'u5'],
  c3: ['u1', 'u3'],
  c4: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8'],
  c5: ['u1', 'u4', 'u6', 'u7', 'u8'],
};

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const ahead = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function seedUsers(): User[] {
  const rows: Array<[ID, string, string, string, string, boolean, number | null, string]> = [
    ['u1', '998901234567', 'azizbek', 'Azizbek Karimov', 'photo-1535713875002-d1d0cf377fde', true, null, 'Men 50gram dizayneri va mahsulot rivojlantiruvchisi ✨'],
    ['u2', '998911123456', 'malika', 'Malika Rahimova', 'photo-1494790108377-be9c29b29330', true, null, 'Fotografiya — menning sevimli ishim 📸'],
    ['u3', '998922234567', 'sardor', 'Sardor Nasimov', 'photo-1500648767791-00dcc994a43e', false, 34, 'Frontend developer. Kod va kofe ☕'],
    ['u4', '998933345678', 'dilshoda', 'Dilshoda Abduvalieva', 'photo-1534528741775-53994a69daeb', true, null, 'Dizayn, ranglar va ilhom 🎨'],
    ['u5', '998944456789', 'bekzod', 'Bekzod Tursunov', 'photo-1506794778202-cad84cf45f1d', false, 180, 'Backend / Cloudflare Worker 🛠️'],
    ['u6', '998955567890', 'nozima', 'Nozima Yuldasheva', 'photo-1517841905240-472988babdf9', true, null, 'Sayohat qilishni yaxshi ko\'raman 🌍'],
    ['u7', '998966678901', 'javohir', 'Javohir Ergashev', 'photo-1521119989659-a83eee488004', false, 12, 'Musiqa va reels 🎵'],
    ['u8', '998977789012', 'sevinch', 'Sevinch Qorayeva', 'photo-1544005313-94ddf0286df2', false, 420, 'Kichik dunyom — katta orzularim 🌷'],
  ];

  return rows.map(([id, phone, username, displayName, photo, online, lastSeenMin, bio]) => ({
    id,
    phone,
    username,
    displayName,
    avatarUrl: av(photo),
    bio,
    isVerified: id === 'u1' || id === 'u2' || id === 'u4',
    online,
    lastSeen: lastSeenMin === null ? null : ago(lastSeenMin),
    createdAt: ago(60 * 24 * 90),
  }));
}

interface SeedMessageRow {
  chat: ID;
  sender: ID;
  body: string;
  min: number;
  media?: string;
  replyIndex?: number;
}

function seedMessages(): Record<ID, Message[]> {
  const rows: SeedMessageRow[] = [
    { chat: 'c1', sender: 'u2', body: "Assalomu alaykum! Bugungi uchrashuv vaqtini tasdiqladingizmi? 😊", min: 1440 },
    { chat: 'c1', sender: 'u1', body: 'Va alaykum assalom! Ha, soat 15:00 da Markaziy parkda.', min: 1436 },
    { chat: 'c1', sender: 'u2', body: 'Ajoyib, men 14:50 da yetib boraman.', min: 1432 },
    { chat: 'c1', sender: 'u1', body: "Zo'r. Yo'lda ekanman, yangi dizayn maketlarini ham olib boraman.", min: 1420 },
    { chat: 'c1', sender: 'u2', body: 'Kutaman 😍', min: 1410 },
    { chat: 'c1', sender: 'u1', body: 'Bu rasmni ko\'ring, ranglar juda chiroyli chiqdi', min: 260, media: img('photo-1500530855697-b586d89ba3ee', 800) },
    { chat: 'c1', sender: 'u2', body: 'Voy, naqsh ajoyib! Qayerdan oldingiz?', min: 250 },
    { chat: 'c1', sender: 'u1', body: "Unsplash'dan, keyinroq havolani yuboraman.", min: 245 },
    { chat: 'c1', sender: 'u2', body: 'Rahmat! Kechaga reja qanday?', min: 42 },
    { chat: 'c1', sender: 'u1', body: 'Kino yoki konsert? Tanlang 😄', min: 35 },
    { chat: 'c1', sender: 'u2', body: "Kino bo'lsa yaxshi, yangi film chiqdi.", min: 28 },
    { chat: 'c1', sender: 'u1', body: 'Unda 19:00 da kinoteatr oldida uchrashamiz', min: 12, replyIndex: 10 },

    { chat: 'c2', sender: 'u3', body: 'Jamoaga salom! Yangi sprint boshlandi 🚀', min: 1200 },
    { chat: 'c2', sender: 'u4', body: 'Salom! Men landing page dizaynini tugatdim.', min: 1190 },
    { chat: 'c2', sender: 'u1', body: 'Ajoyib ish! Men UI kitni yangilab chiqaman.', min: 1180 },
    { chat: 'c2', sender: 'u5', body: 'API bilan integratsiyani boshladim, 2 kun ichida tayyor.', min: 1170 },
    { chat: 'c2', sender: 'u2', body: "Figma'dagi fayllarni yangilab qo'ydim, tekshirib chiqing.", min: 900 },
    { chat: 'c2', sender: 'u1', body: 'Ko\'rib chiqdim, juda yaxshi chiqibdi 👏', min: 880 },
    { chat: 'c2', sender: 'u4', body: 'Ertaga demo uchun hamma tayyormizmi?', min: 320 },
    { chat: 'c2', sender: 'u3', body: 'Ha, men tayyor.', min: 310 },
    { chat: 'c2', sender: 'u1', body: 'Men ham. Soat 10:00 da boshlaymiz.', min: 300 },
    { chat: 'c2', sender: 'u5', body: 'Men 5 daqiqa kechikishim mumkin, uzr 🙏', min: 95 },
    { chat: 'c2', sender: 'u2', body: "Hech qisi yo'q, boshlab turamiz.", min: 80 },

    { chat: 'c3', sender: 'u3', body: 'Assalomu, hisob-fakturani yubordim.', min: 2880 },
    { chat: 'c3', sender: 'u1', body: 'Rahmat, tekshirib chiqaman.', min: 2870 },
    { chat: 'c3', sender: 'u3', body: 'Yana bir savol: dizayn uchun necha kun kerak?', min: 2860 },
    { chat: 'c3', sender: 'u1', body: "3-4 kun yetarli bo'ladi.", min: 2740 },
    { chat: 'c3', sender: 'u3', body: 'Tushunarli, rahmat!', min: 2730 },

    { chat: 'c4', sender: 'u1', body: "📢 50gram yangiliklari: Reels bo'limi endi to'liq ishlaydi!", min: 500 },
    { chat: 'c4', sender: 'u1', body: 'Yangi: guruh chatlarida reaksiyalar qo\'shildi 🎉', min: 180 },

    { chat: 'c5', sender: 'u6', body: 'Do\'stlar, dam olish kunlari sayohat qilamizmi? 🏔️', min: 720 },
    { chat: 'c5', sender: 'u7', body: 'Men rozi! Qayerga?', min: 710 },
    { chat: 'c5', sender: 'u4', body: 'Samarqand yoki Buxoro bo\'lsa yaxshi.', min: 700 },
    { chat: 'c5', sender: 'u8', body: 'Samarqand! Registonni ko\'rmaganman 😍', min: 690 },
    { chat: 'c5', sender: 'u1', body: 'Unda Samarqand, ertaga reja tuzamiz.', min: 680 },
    { chat: 'c5', sender: 'u6', body: 'Zo\'r! 😎', min: 130 },
  ];

  const map: Record<ID, Message[]> = {};
  rows.forEach((row, index) => {
    const chatMessages = map[row.chat] ?? (map[row.chat] = []);
    const replyTo = row.replyIndex === undefined ? null : chatMessages[row.replyIndex]?.id ?? null;
    const message: Message = {
      id: `m${index + 1}`,
      chatId: row.chat,
      senderId: row.sender,
      kind: row.media ? 'image' : 'text',
      body: row.body,
      mediaUrl: row.media ?? null,
      replyTo,
      createdAt: ago(row.min),
      editedAt: null,
      reactions: index % 9 === 4 ? [{ userId: 'u2', emoji: '❤️' }] : [],
    };
    chatMessages.push(message);
  });
  return map;
}

function seedChats(messages: Record<ID, Message[]>, users: User[]): Chat[] {
  const rows: Array<{
    id: ID;
    type: ChatType;
    title: string | null;
    ownerId: ID | null;
    members: ID[];
    unread: number;
    pinned: boolean;
    updatedMin: number;
  }> = [
    { id: 'c1', type: 'direct', title: null, ownerId: null, members: SEED_CHAT_MEMBERS.c1!, unread: 2, pinned: true, updatedMin: 12 },
    { id: 'c2', type: 'group', title: 'Dizayn jamoasi 🎨', ownerId: 'u1', members: SEED_CHAT_MEMBERS.c2!, unread: 5, pinned: true, updatedMin: 80 },
    { id: 'c3', type: 'direct', title: null, ownerId: null, members: SEED_CHAT_MEMBERS.c3!, unread: 0, pinned: false, updatedMin: 2730 },
    { id: 'c4', type: 'channel', title: '50gram yangiliklari', ownerId: 'u1', members: SEED_CHAT_MEMBERS.c4!, unread: 1, pinned: false, updatedMin: 180 },
    { id: 'c5', type: 'group', title: 'Do\'stlar 🌍', ownerId: 'u6', members: SEED_CHAT_MEMBERS.c5!, unread: 0, pinned: false, updatedMin: 130 },
  ];

  return rows.map((row) => {
    const list = messages[row.id] ?? [];
    return {
      id: row.id,
      type: row.type,
      title: row.title,
      avatarUrl: null,
      ownerId: row.ownerId,
      memberCount: row.members.length,
      lastMessage: list[list.length - 1] ?? null,
      unreadCount: row.unread,
      pinned: row.pinned,
      createdAt: ago(60 * 24 * 40),
      updatedAt: ago(row.updatedMin),
      members: row.members
        .map((id) => users.find((user) => user.id === id))
        .filter((user): user is User => Boolean(user)),
    };
  });
}

function seedPosts(): Post[] {
  const rows: Array<{
    id: ID;
    user: ID;
    caption: string;
    media: MediaItem[];
    location: string | null;
    likes: number;
    comments: number;
    liked: boolean;
    min: number;
  }> = [
    { id: 'p1', user: 'u2', caption: 'Ertalabki Toshkent o\'ziga xos nurga ega ☀️ Haftaning eng yaxshi kadrlari.', media: [{ url: img('photo-1493246507139-91e8fad9978e'), type: 'image' }, { url: img('photo-1470770841072-f978cf4d019e'), type: 'image' }], location: 'Toshkent, O\'zbekiston', likes: 284, comments: 4, liked: true, min: 45 },
    { id: 'p2', user: 'u4', caption: 'Yangi dizayn tizimi ustida ishlamoqdamiz. Qaysi rang sizga ko\'proq yoqadi? 💜', media: [{ url: img('photo-1500530855697-b586d89ba3ee'), type: 'image' }], location: null, likes: 512, comments: 3, liked: false, min: 180 },
    { id: 'p3', user: 'u3', caption: 'Tog\'lar orasida bir kun. Tabiatning o\'zi eng yaxshi dizayner 🏔️', media: [{ url: img('photo-1464822759023-fed622ff2c3b'), type: 'image' }, { url: img('photo-1441974231531-c6227db76b6e'), type: 'image' }, { url: img('photo-1519681393784-d120267933ba'), type: 'image' }], location: 'Chimgan', likes: 1093, comments: 2, liked: false, min: 420 },
    { id: 'p4', user: 'u6', caption: 'Sayohatedan kichik bir video. Tabiat ovozi barchaga yetib borsin 🎧', media: [{ url: VIDEOS[2]!, type: 'video' }, { url: img('photo-1507525428034-b723cf961d3e'), type: 'image' }], location: 'Samarqand', likes: 764, comments: 5, liked: true, min: 900 },
    { id: 'p5', user: 'u1', caption: '50gram interfeysining yangi ko\'rinishi. Fikrlaringizni yozing! ✨', media: [{ url: img('photo-1519125323398-675f0ddb6308'), type: 'image' }, { url: img('photo-1477959858617-67f85cf4f1df'), type: 'image' }], location: 'Toshkent', likes: 968, comments: 4, liked: false, min: 1500 },
    { id: 'p6', user: 'u8', caption: 'Kichik gullar, katta baxt 🌷', media: [{ url: img('photo-1504674900247-0877df9cc836'), type: 'image' }], location: null, likes: 341, comments: 2, liked: false, min: 2600 },
  ];

  return rows.map((row) => ({
    id: row.id,
    userId: row.user,
    caption: row.caption,
    media: row.media,
    location: row.location,
    likesCount: row.likes,
    commentsCount: row.comments,
    likedByMe: row.liked,
    createdAt: ago(row.min),
  }));
}

function seedComments(): Record<ID, Comment[]> {
  const make = (postId: ID, userId: ID, body: string, min: number): Comment => ({
    id: uid('cm'),
    postId,
    userId,
    body,
    createdAt: ago(min),
  });
  return {
    p1: [
      make('p1', 'u4', 'Ranglar juda uyg\'un chiqibdi 👏', 40),
      make('p1', 'u6', 'Bu yerni men ham bormoqchiman!', 30),
      make('p1', 'u1', 'Ikkinchi kadr ajoyib 📸', 20),
      make('p1', 'u2', 'Rahmat do\'stlar!', 8),
    ],
    p2: [
      make('p2', 'u1', 'Binafsha rang menining tanlovim 💜', 150),
      make('p2', 'u3', 'Qorong\'u mavzu juda chiroyli', 120),
      make('p2', 'u4', 'Tez orada ovoz berish boshlaymiz!', 90),
    ],
    p3: [
      make('p3', 'u2', 'Voy, qanday manzara!', 300),
      make('p3', 'u8', 'Chimgan — eng yaxshi joy 🏔️', 200),
    ],
    p4: [
      make('p4', 'u7', 'Musiqa juda mos kelibdi 🎵', 700),
      make('p4', 'u1', 'Keyingi safar men ham boraman', 600),
      make('p4', 'u6', 'Rahmat!', 500),
      make('p4', 'u4', 'Video sifati zo\'r', 400),
      make('p4', 'u5', 'Bucket list ga qo\'shdim', 300),
    ],
    p5: [
      make('p5', 'u2', 'Yangi ko\'rinish juda zamonaviy', 1200),
      make('p5', 'u3', 'Typografiya yaxshilanibdi', 1000),
      make('p5', 'u4', 'Men ham shunday fikrdaman', 900),
      make('p5', 'u5', 'Jamoaga katta rahmat 🙌', 800),
    ],
    p6: [
      make('p6', 'u2', 'Juda shirin 🌷', 2000),
      make('p6', 'u1', 'Ajoyib kadr!', 1800),
    ],
  };
}

function seedStories(): Story[] {
  const rows: Array<[ID, ID, string, MediaKind, string | null, number]> = [
    ['s1', 'u2', img('photo-1494790108377-be9c29b29330', 900), 'image', 'Bugun Studiyada yangi kadrlar 📸', 30],
    ['s2', 'u4', img('photo-1500530855697-b586d89ba3ee', 900), 'image', 'Yangi rang palitrasi 💜', 120],
    ['s3', 'u3', img('photo-1519681393784-d120267933ba', 900), 'image', 'Chimganda tong 🏔️', 240],
    ['s4', 'u6', VIDEOS[4]!, 'video', 'Samarqand ko\'chalari', 360],
    ['s5', 'u7', img('photo-1477959858617-67f85cf4f1df', 900), 'image', 'Kechki shahar chiroqlari 🌃', 480],
    ['s6', 'u1', img('photo-1519125323398-675f0ddb6308', 900), 'image', 'Yangi boshlanishlar ✨', 600],
  ];
  return rows.map(([id, userId, mediaUrl, kind, caption, min]) => ({
    id,
    userId,
    mediaUrl,
    kind,
    caption,
    expiresAt: ahead(60 * 12),
    viewedByMe: id === 's3' || id === 's5',
    createdAt: ago(min),
  }));
}

function seedReels(): Reel[] {
  const rows: Array<[ID, ID, number, string, string, number, number, number, boolean]> = [
    ['r1', 'u4', 0, 'Dizayn jarayoni — boshidan oxirigacha 🎨', 'Original sound — Dilshoda', 4200, 86, 18500, true],
    ['r2', 'u2', 1, 'Toshkent ertalabki vaqtda juda go\'zal ☀️', 'Morning light — Malika', 2800, 54, 12300, false],
    ['r3', 'u7', 2, 'Hayotiy lahzalar va kichik quvonchlar ✨', 'Feel good — Javohir', 9100, 132, 42700, false],
    ['r4', 'u6', 3, 'Samarqandga sayoat — 3 daqiqada 🌍', 'Travel vibes — Nozima', 3600, 41, 9800, false],
    ['r5', 'u8', 4, 'Gullar va ranglar bilan to\'la kun 🌷', 'Flowers — Sevinch', 1500, 27, 6400, false],
  ];
  return rows.map(([id, userId, videoIndex, caption, music, likes, comments, views, liked]) => ({
    id,
    userId,
    videoUrl: VIDEOS[videoIndex]!,
    caption,
    music,
    likesCount: likes,
    commentsCount: comments,
    viewsCount: views,
    likedByMe: liked,
    createdAt: ago(60 * (videoIndex + 2)),
  }));
}

function seedNotifications(): AppNotification[] {
  const rows: Array<[ID, ID, AppNotification['type'], ID | null, string, boolean, number]> = [
    ['n1', 'u2', 'like', 'p5', 'Azizbek postingizni yoqtirdi', false, 8],
    ['n2', 'u4', 'comment', 'p5', 'Dilshoda postingizga izoh qoldirdi: "Men ham shunday fikrdaman"', false, 22],
    ['n3', 'u6', 'follow', null, 'Nozima sizga obuna bo\'ldi', false, 70],
    ['n4', 'u3', 'message', 'c3', 'Sardor sizga xabar yubordi: "Tushunarli, rahmat!"', true, 120],
    ['n5', 'u7', 'reel_like', 'r1', 'Javohir reelsingizni yoqtirdi', true, 260],
    ['n6', 'u2', 'mention', 'p1', 'Malika sizni izohda eslab o\'tdi', true, 1440],
    ['n7', 'u8', 'follow', null, 'Sevinch sizga obuna bo\'ldi', true, 2880],
    ['n8', 'u5', 'comment', 'p5', 'Bekzod: "Jamoaga katta rahmat 🙌"', true, 4320],
  ];
  return rows.map(([id, actorId, type, entityId, body, isRead, min]) => ({
    id,
    userId: ME_ID,
    actorId,
    type,
    entityId,
    body,
    isRead,
    createdAt: ago(min),
  }));
}

function createSeed(): DemoState {
  const messages = seedMessages();
  const users = seedUsers();
  return {
    users,
    following: ['u2', 'u4'],
    chats: seedChats(messages, users),
    messages,
    posts: seedPosts(),
    comments: seedComments(),
    stories: seedStories(),
    reels: seedReels(),
    reelComments: {
      r1: [
        { id: uid('cm'), postId: 'r1', userId: 'u2', body: 'Jarayon juda qiziqarli! 👏', createdAt: ago(60) },
        { id: uid('cm'), postId: 'r1', userId: 'u7', body: 'Keyingi qismi qachon?', createdAt: ago(30) },
      ],
      r2: [{ id: uid('cm'), postId: 'r2', userId: 'u1', body: 'Ajoyib kadr 📸', createdAt: ago(90) }],
    },
    notifications: seedNotifications(),
  };
}

/* ---------- storage & channel ---------- */

let state: DemoState = loadState();
let channel: BroadcastChannel | null = null;

function loadState(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoState>;
      if (Array.isArray(parsed.users) && Array.isArray(parsed.chats) && parsed.messages) {
        const fallback = createSeed();
        const users = parsed.users;
        // Older demo payloads did not store chat members; restore them from the seed map.
        const chats = parsed.chats.map((chat) =>
          Array.isArray(chat.members)
            ? chat
            : {
                ...chat,
                members: (SEED_CHAT_MEMBERS[chat.id] ?? [])
                  .map((id) => users.find((user) => user.id === id))
                  .filter((user): user is User => Boolean(user)),
              },
        );
        return {
          users,
          following: Array.isArray(parsed.following) ? parsed.following : fallback.following,
          chats,
          messages: parsed.messages,
          posts: Array.isArray(parsed.posts) ? parsed.posts : fallback.posts,
          comments: parsed.comments ?? fallback.comments,
          stories: Array.isArray(parsed.stories) ? parsed.stories : fallback.stories,
          reels: Array.isArray(parsed.reels) ? parsed.reels : fallback.reels,
          reelComments: parsed.reelComments ?? fallback.reelComments,
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : fallback.notifications,
        };
      }
    }
  } catch {
    /* corrupted demo data — fall back to a fresh seed */
  }
  const fresh = createSeed();
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    /* storage may be unavailable in private mode */
  }
  return fresh;
}

function save(): void {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore quota errors */
  }
  broadcast({ kind: 'state' });
}

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

function broadcast(event: DemoEvent): void {
  getChannel()?.postMessage(event);
}

function emit(event: RealtimeEvent): void {
  broadcast({ kind: 'realtime', event });
}

/** Subscribe to demo mutations coming from other tabs. */
export function subscribeDemoChannel(handler: (event: DemoEvent) => void): () => void {
  const active = getChannel();
  if (!active) return () => undefined;
  const listener = (message: MessageEvent<DemoEvent>) => handler(message.data);
  active.addEventListener('message', listener);
  return () => active.removeEventListener('message', listener);
}

/** Wipe localStorage and restore the original seeded demo content. */
export function resetDemoData(): void {
  try {
    localStorage.removeItem(DEMO_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  state = createSeed();
  save();
}

/* ---------- helpers ---------- */

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 120 + Math.round(Math.random() * 160)));

function me(): User {
  return state.users.find((u) => u.id === ME_ID) ?? state.users[0]!;
}

function getUser(id: ID): User | undefined {
  return state.users.find((u) => u.id === id);
}

function withUser<T extends { userId: ID; user?: User }>(item: T): T & { user: User } {
  return { ...item, user: getUser(item.userId) ?? me() };
}

function withActor<T extends { actorId: ID; actor?: User }>(item: T): T & { actor: User } {
  return { ...item, actor: getUser(item.actorId) ?? me() };
}

function hydrateMessage(message: Message): Message {
  const reply = message.replyTo
    ? Object.values(state.messages).flat().find((m) => m.id === message.replyTo) ?? null
    : null;
  return {
    ...message,
    sender: getUser(message.senderId),
    replyMessage: reply ? { ...reply, sender: getUser(reply.senderId) } : null,
  };
}

function hydrateChat(chat: Chat): Chat {
  const memberIds =
    chat.type === 'direct'
      ? chat.members?.map((m) => m.id) ?? []
      : [];
  const peerId = memberIds.find((id) => id !== ME_ID);
  return {
    ...chat,
    lastMessage: chat.lastMessage ? hydrateMessage(chat.lastMessage) : null,
    peer: chat.type === 'direct' && peerId ? getUser(peerId) : undefined,
    members: chat.members ?? [],
  };
}

function findMessage(id: ID): { chat: Chat; message: Message } | null {
  for (const chat of state.chats) {
    const message = state.messages[chat.id]?.find((m) => m.id === id);
    if (message) return { chat, message };
  }
  return null;
}

function touchChat(chat: Chat, message?: Message): void {
  if (message) chat.lastMessage = message;
  chat.updatedAt = new Date().toISOString();
}

function toComment(comment: Comment): Comment {
  return withUser(comment);
}

function pageOf<T>(items: T[], cursor?: string | null, limit = 12): Page<T> {
  const start = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
  const slice = items.slice(start, start + limit);
  const next = start + limit < items.length ? String(start + limit) : null;
  return { items: slice, nextCursor: next };
}

/* ---------- adapter ---------- */

export function createDemoAdapter() {
  return {
    async health() {
      await pause();
      return { status: 'ok', version: 'demo-1.0.0', time: new Date().toISOString() };
    },

    auth: {
      async requestOtp(phone: string) {
        await pause();
        return { expiresIn: 300, demoCode: DEMO_CODE, phone };
      },

      async verifyOtp(_phone: string, code: string): Promise<AuthResponse> {
        await pause();
        if (!/^\d{6}$/.test(code)) throw new Error('Kod 6 xonali bo\'lishi kerak');
        // Demo session always maps to the seeded profile so every screen has rich data.
        return {
          user: me(),
          accessToken: `demo-access-${Date.now()}`,
          refreshToken: `demo-refresh-${Date.now()}`,
          expiresIn: 3600,
        };
      },

      async refresh(_refreshToken: string): Promise<AuthResponse> {
        await pause();
        return {
          user: me(),
          accessToken: `demo-access-${Date.now()}`,
          refreshToken: `demo-refresh-${Date.now()}`,
          expiresIn: 3600,
        };
      },
    },

    users: {
      async me(): Promise<User> {
        await pause();
        return me();
      },

      async updateMe(patch: Partial<Pick<User, 'displayName' | 'username' | 'bio' | 'avatarUrl'>>): Promise<User> {
        await pause();
        const user = me();
        Object.assign(user, patch);
        save();
        return user;
      },

      async search(q: string): Promise<User[]> {
        await pause();
        const needle = q.trim().toLowerCase();
        if (!needle) return state.users.filter((u) => u.id !== ME_ID).slice(0, 20);
        return state.users
          .filter(
            (u) =>
              u.id !== ME_ID &&
              (u.displayName.toLowerCase().includes(needle) ||
                u.username.toLowerCase().includes(needle) ||
                u.phone.includes(needle)),
          )
          .slice(0, 20);
      },

      async get(id: ID): Promise<User> {
        await pause();
        const user = getUser(id);
        if (!user) throw new Error('Foydalanuvchi topilmadi');
        return user;
      },

      async follow(id: ID, following: boolean): Promise<{ following: boolean }> {
        await pause();
        state.following = following
          ? [...new Set([...state.following, id])]
          : state.following.filter((x) => x !== id);
        save();
        return { following };
      },

      async isFollowing(id: ID): Promise<boolean> {
        await pause();
        return state.following.includes(id);
      },
    },

    chats: {
      async list(): Promise<Chat[]> {
        await pause();
        return [...state.chats]
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
          .map(hydrateChat);
      },

      async create(input: { type: ChatType; title?: string; memberIds: ID[] }): Promise<Chat> {
        await pause();
        const memberIds = [...new Set([ME_ID, ...input.memberIds])];
        const chat: Chat = {
          id: uid('c'),
          type: input.type,
          title: input.title ?? null,
          avatarUrl: null,
          ownerId: ME_ID,
          memberCount: memberIds.length,
          lastMessage: null,
          unreadCount: 0,
          pinned: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          members: memberIds.map((id) => getUser(id)).filter((u): u is User => Boolean(u)),
        };
        state.chats.unshift(chat);
        state.messages[chat.id] = [];
        save();
        emit({ type: 'chat.updated', chat: hydrateChat(chat) });
        return hydrateChat(chat);
      },

      async read(chatId: ID, _messageId?: ID): Promise<{ ok: true }> {
        await pause();
        const chat = state.chats.find((c) => c.id === chatId);
        if (chat) {
          chat.unreadCount = 0;
          save();
          emit({ type: 'chat.updated', chat: hydrateChat(chat) });
        }
        return { ok: true };
      },

      async typing(chatId: ID, typing: boolean): Promise<{ ok: true }> {
        await pause();
        const chat = state.chats.find((c) => c.id === chatId);
        const peerId = chat?.members?.find((member) => member.id !== ME_ID)?.id ?? 'u2';
        emit({ type: 'typing', chatId, userId: peerId, typing });
        if (typing) {
          setTimeout(() => emit({ type: 'typing', chatId, userId: peerId, typing: false }), 2600);
        }
        return { ok: true };
      },
    },

    messages: {
      async list(chatId: ID, before?: ID, limit = 50): Promise<Message[]> {
        await pause();
        const all = state.messages[chatId] ?? [];
        const index = before ? all.findIndex((m) => m.id === before) : all.length;
        const end = index < 0 ? all.length : index;
        return all.slice(Math.max(0, end - limit), end).map(hydrateMessage);
      },

      async send(
        chatId: ID,
        input: { kind: MessageKind; body?: string; mediaUrl?: string; replyTo?: ID },
      ): Promise<Message> {
        await pause();
        const chat = state.chats.find((c) => c.id === chatId);
        if (!chat) throw new Error('Chat topilmadi');
        const message: Message = {
          id: uid('m'),
          chatId,
          senderId: ME_ID,
          kind: input.kind,
          body: input.body ?? '',
          mediaUrl: input.mediaUrl ?? null,
          replyTo: input.replyTo ?? null,
          createdAt: new Date().toISOString(),
          editedAt: null,
          reactions: [],
        };
        const list = state.messages[chatId] ?? (state.messages[chatId] = []);
        list.push(message);
        touchChat(chat, message);
        save();
        emit({ type: 'message.new', chatId, message: hydrateMessage(message) });
        emit({ type: 'chat.updated', chat: hydrateChat(chat) });
        return hydrateMessage(message);
      },

      async update(id: ID, body: string): Promise<Message> {
        await pause();
        const found = findMessage(id);
        if (!found) throw new Error('Xabar topilmadi');
        found.message.body = body;
        found.message.editedAt = new Date().toISOString();
        save();
        emit({ type: 'message.updated', chatId: found.chat.id, message: hydrateMessage(found.message) });
        return hydrateMessage(found.message);
      },

      async remove(id: ID): Promise<{ ok: true }> {
        await pause();
        const found = findMessage(id);
        if (!found) throw new Error('Xabar topilmadi');
        const list = state.messages[found.chat.id] ?? [];
        state.messages[found.chat.id] = list.filter((m) => m.id !== id);
        const remaining = state.messages[found.chat.id] ?? [];
        touchChat(found.chat, remaining[remaining.length - 1] ?? null);
        save();
        emit({ type: 'message.deleted', chatId: found.chat.id, messageId: id });
        return { ok: true };
      },

      async react(id: ID, emoji: string): Promise<Message> {
        await pause();
        const found = findMessage(id);
        if (!found) throw new Error('Xabar topilmadi');
        const reactions = found.message.reactions.filter((r) => r.userId !== ME_ID);
        if (!found.message.reactions.some((r) => r.userId === ME_ID && r.emoji === emoji)) {
          reactions.push({ userId: ME_ID, emoji });
        }
        found.message.reactions = reactions;
        save();
        emit({ type: 'reaction.updated', chatId: found.chat.id, message: hydrateMessage(found.message) });
        return hydrateMessage(found.message);
      },
    },

    posts: {
      async list(cursor?: string | null, limit = 10): Promise<Page<Post>> {
        await pause();
        return pageOf(
          [...state.posts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          cursor,
          limit,
        );
      },

      async create(input: { caption: string; media: MediaItem[]; location?: string }): Promise<Post> {
        await pause();
        const post: Post = {
          id: uid('p'),
          userId: ME_ID,
          caption: input.caption,
          media: input.media,
          location: input.location ?? null,
          likesCount: 0,
          commentsCount: 0,
          likedByMe: false,
          createdAt: new Date().toISOString(),
        };
        state.posts.unshift(post);
        save();
        return withUser(post);
      },

      async remove(id: ID): Promise<{ ok: true }> {
        await pause();
        state.posts = state.posts.filter((p) => p.id !== id);
        delete state.comments[id];
        save();
        return { ok: true };
      },

      async like(id: ID): Promise<{ liked: boolean; likesCount: number }> {
        await pause();
        const post = state.posts.find((p) => p.id === id);
        if (!post) throw new Error('Post topilmadi');
        post.likedByMe = !post.likedByMe;
        post.likesCount += post.likedByMe ? 1 : -1;
        save();
        return { liked: post.likedByMe, likesCount: post.likesCount };
      },

      async comments(id: ID): Promise<Comment[]> {
        await pause();
        return (state.comments[id] ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(toComment);
      },

      async comment(id: ID, body: string): Promise<Comment> {
        await pause();
        const post = state.posts.find((p) => p.id === id);
        if (!post) throw new Error('Post topilmadi');
        const comment: Comment = {
          id: uid('cm'),
          postId: id,
          userId: ME_ID,
          body,
          createdAt: new Date().toISOString(),
        };
        const list = state.comments[id] ?? (state.comments[id] = []);
        list.push(comment);
        post.commentsCount += 1;
        save();
        return toComment(comment);
      },
    },

    stories: {
      async list(): Promise<Story[]> {
        await pause();
        return state.stories
          .filter((s) => new Date(s.expiresAt).getTime() > Date.now())
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(withUser);
      },

      async create(input: { mediaUrl: string; kind: MediaKind; caption?: string }): Promise<Story> {
        await pause();
        const story: Story = {
          id: uid('s'),
          userId: ME_ID,
          mediaUrl: input.mediaUrl,
          kind: input.kind,
          caption: input.caption ?? null,
          expiresAt: ahead(60 * 24),
          viewedByMe: true,
          createdAt: new Date().toISOString(),
        };
        state.stories.unshift(story);
        save();
        return withUser(story);
      },
    },

    reels: {
      async list(cursor?: string | null, limit = 10): Promise<Page<Reel>> {
        await pause();
        return pageOf([...state.reels].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), cursor, limit);
      },

      async create(input: { videoUrl: string; caption: string; music?: string }): Promise<Reel> {
        await pause();
        const reel: Reel = {
          id: uid('r'),
          userId: ME_ID,
          videoUrl: input.videoUrl,
          caption: input.caption,
          music: input.music ?? null,
          likesCount: 0,
          commentsCount: 0,
          viewsCount: 0,
          likedByMe: false,
          createdAt: new Date().toISOString(),
        };
        state.reels.unshift(reel);
        save();
        return withUser(reel);
      },

      async like(id: ID): Promise<{ liked: boolean; likesCount: number }> {
        await pause();
        const reel = state.reels.find((r) => r.id === id);
        if (!reel) throw new Error('Reel topilmadi');
        reel.likedByMe = !reel.likedByMe;
        reel.likesCount += reel.likedByMe ? 1 : -1;
        save();
        return { liked: reel.likedByMe, likesCount: reel.likesCount };
      },

      async comments(id: ID): Promise<Comment[]> {
        await pause();
        return (state.reelComments[id] ?? []).map(toComment);
      },

      async comment(id: ID, body: string): Promise<Comment> {
        await pause();
        const reel = state.reels.find((r) => r.id === id);
        if (!reel) throw new Error('Reel topilmadi');
        const comment: Comment = {
          id: uid('cm'),
          postId: id,
          userId: ME_ID,
          body,
          createdAt: new Date().toISOString(),
        };
        const list = state.reelComments[id] ?? (state.reelComments[id] = []);
        list.push(comment);
        reel.commentsCount += 1;
        save();
        return toComment(comment);
      },
    },

    notifications: {
      async list(): Promise<AppNotification[]> {
        await pause();
        return [...state.notifications]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(withActor);
      },

      async read(ids?: ID[]): Promise<{ ok: true }> {
        await pause();
        state.notifications = state.notifications.map((n) =>
          !ids || ids.includes(n.id) ? { ...n, isRead: true } : n,
        );
        save();
        return { ok: true };
      },
    },

    uploads: {
      async upload(file: File): Promise<UploadResult> {
        await pause();
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Faylni o\'qib bo\'lmadi'));
          reader.readAsDataURL(file);
        });
        return {
          url,
          key: uid('upload'),
          size: file.size,
          contentType: file.type || 'application/octet-stream',
        };
      },
    },
  };
}

export type DemoAdapter = ReturnType<typeof createDemoAdapter>;

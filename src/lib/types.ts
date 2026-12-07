export type UserLite = {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
  coverUrl?: string | null;
  phone?: string | null;
  verified: boolean;
  premium: boolean;
  status: string;
  lastSeen?: string | null;
  bio?: string | null;
  city?: string | null;
  followers?: number;
  following?: number;
  postsCount?: number;
  isFollowing?: boolean;
};

export type MessageDTO = {
  id: string;
  chatId: string;
  senderId: string;
  sender: UserLite | null;
  kind: string;
  body: string | null;
  mediaUrl: string | null;
  replyToId: string | null;
  replyPreview: { id: string; name: string; body: string } | null;
  forwardedFrom: string | null;
  views: number;
  edited: boolean;
  deleted: boolean;
  blockHeight: number | null;
  blockHash: string | null;
  reactions: { emoji: string; count: number; mine: boolean }[];
  createdAt: string;
};

export type ChatDTO = {
  id: string;
  type: string;
  title: string;
  avatarUrl: string | null;
  about: string | null;
  membersCount: number;
  isPublic?: boolean;
  members: UserLite[];
  peer: UserLite | null;
  lastMessage: MessageDTO | null;
  unread: number;
  pinned: boolean;
  muted: boolean;
  typing: boolean;
  lastMessageAt: string | null;
};

export type PostDTO = {
  id: string;
  kind: string;
  caption: string | null;
  mediaUrl: string;
  thumbUrl: string | null;
  mediaType: string;
  location: string | null;
  music: string | null;
  hashtags: string[];
  durationSec: number | null;
  views: number;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  liked: boolean;
  saved: boolean;
  author: UserLite;
  comments: CommentDTO[];
  blockHash: string | null;
  createdAt: string;
};

export type CommentDTO = {
  id: string;
  postId: string;
  body: string;
  likesCount: number;
  liked: boolean;
  createdAt: string;
  user: UserLite;
};

export type NodeDTO = {
  id: string;
  name: string;
  region: string;
  city: string;
  country: string;
  provider: string;
  role: string;
  status: string;
  loadPct: number;
  capacityUsers: number;
  usersServed: number;
  shards: string[];
  latencyMs: number;
  uptimePct: number;
  x: number;
  y: number;
};

export type BlockDTO = {
  height: number;
  hash: string;
  prevHash: string;
  txHash: string;
  merkleRoot: string;
  shardId: string;
  nodeId: string;
  kind: string;
  refId: string | null;
  txCount: number;
  sizeBytes: number;
  latencyMs: number;
  sealedAt: string;
};

export type SpiderMeshSettings = {
  /** Ishtirok — standart holatda O'CHIQ (master-prompt 5-bq: rozilik asosida). */
  enabled: boolean;
  /** 0 | 536870912 | 1073741824 | 2147483648 | 5368709120 */
  quotaBytes: number;
  wifiOnly: boolean;
  chargingOnly: boolean;
  /** Vaqtincha to'xtatish (tarmoqdan chiqmasdan). */
  paused: boolean;
};

export type Settings = {
  theme: "midnight" | "carbon" | "daylight" | "aurora";
  accent: string;
  density: "cozy" | "compact";
  fontScale: number;
  glass: boolean;
  motion: boolean;
  wallpaper: string;
  bubbleStyle: "rounded" | "sharp" | "soft";
  language: "uz" | "uzc" | "ru" | "en";
  enterToSend: boolean;
  readReceipts: boolean;
  typingIndicator: boolean;
  privateAccount: boolean;
  lastSeenVisible: boolean;
  whoCanMessage: "everyone" | "contacts" | "nobody";
  notifications: boolean;
  sound: boolean;
  previewMessages: boolean;
  dataSaver: boolean;
  autoplayVideo: boolean;
  meshSync: boolean;
  chainSealing: boolean;
  twoFactor: boolean;
  spiderMesh: SpiderMeshSettings;
};

export const DEFAULT_SETTINGS: Settings = {
  theme: "midnight",
  accent: "#00A884",
  density: "cozy",
  fontScale: 100,
  glass: true,
  motion: true,
  wallpaper: "silk",
  bubbleStyle: "rounded",
  language: "uz",
  enterToSend: true,
  readReceipts: true,
  typingIndicator: true,
  privateAccount: false,
  lastSeenVisible: true,
  whoCanMessage: "everyone",
  notifications: true,
  sound: true,
  previewMessages: true,
  dataSaver: false,
  autoplayVideo: true,
  meshSync: true,
  chainSealing: true,
  twoFactor: false,
  spiderMesh: { enabled: false, quotaBytes: 0, wifiOnly: true, chargingOnly: true, paused: false },
};

export const ACCENTS = [
  { id: "yashil", value: "#00A884", label: "Yashil" },
  { id: "lal", value: "#ff5d73", label: "Lol" },
  { id: "zangori", value: "#3d8bff", label: "Zangori" },
  { id: "oltin", value: "#ffb020", label: "Oltin" },
  { id: "binafsha", value: "#a06bff", label: "Binafsha" },
  { id: "yorug", value: "#4ade80", label: "Yorug' yashil" },
  { id: "moviy", value: "#22d3ee", label: "Moviy" },
  { id: "qizil", value: "#f97316", label: "Za'faron" },
];

export const WALLPAPERS = [
  { id: "silk", label: "Ipak yo'li", css: "radial-gradient(120% 120% at 10% 0%, rgba(20,200,160,.16), transparent 55%), radial-gradient(100% 100% at 90% 20%, rgba(61,139,255,.14), transparent 60%), linear-gradient(180deg,#0b1015,#0b1015)" },
  { id: "atlas", label: "Atlas", css: "repeating-linear-gradient(135deg, rgba(255,255,255,.03) 0 12px, transparent 12px 24px), linear-gradient(160deg,#101725,#0b1015)" },
  { id: "registan", label: "Registon", css: "radial-gradient(80% 60% at 50% 0%, rgba(255,176,32,.18), transparent 60%), linear-gradient(180deg,#131a24,#0b1015)" },
  { id: "mesh", label: "To'r", css: "radial-gradient(circle at 30% 30%, rgba(34,211,238,.16), transparent 45%), radial-gradient(circle at 70% 70%, rgba(160,107,255,.14), transparent 45%), linear-gradient(180deg,#0a0f14,#0a0f14)" },
  { id: "plain", label: "Soddalik", css: "linear-gradient(180deg,#0d1218,#0d1218)" },
];

export function mergeSettings(raw: unknown): Settings {
  const base = { ...DEFAULT_SETTINGS, ...((raw as Partial<Settings>) ?? {}) };
  // Ichki obyekt uchun ham defaultlarni tiklaymiz (eski foydalanuvchilar spiderMesh'siz)
  return { ...base, spiderMesh: { ...DEFAULT_SETTINGS.spiderMesh, ...((raw as { spiderMesh?: Partial<SpiderMeshSettings> })?.spiderMesh ?? {}) } };
}

/** Lenta elementlari: e'lon/maqola/rasm postlari, story'lar va yangi profil rasmlari. */
export type LentaItem =
  | {
      type: "post";
      id: string;
      kind: string;
      title: string | null;
      text: string | null;
      mediaUrl: string | null;
      thumbUrl: string | null;
      mediaType: string;
      hashtags: string[];
      location: string | null;
      views: number;
      likes: number;
      liked: boolean;
      commentsCount: number;
      reactions: { emoji: string; count: number; mine: boolean }[];
      author: UserLite;
      createdAt: string;
      comments: { id: string; body: string; createdAt: string; user: UserLite }[];
    }
  | { type: "story"; id: string; userId: string; mediaUrl: string; caption: string | null; author: UserLite; createdAt: string; views: number }
  | { type: "avatar"; id: string; userId: string; avatarUrl: string; author: UserLite; createdAt: string };

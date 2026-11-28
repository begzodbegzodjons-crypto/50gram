/**
 * @50gram/shared — API va realtime protokolining yagona tilidir.
 * Backend (Cloudflare Worker) va frontend (Pages) aynan shu tiplarga tayanadi.
 */

export type ID = string; // BIGINT qiymatlar JSON da string sifatida uzatiladi

export type MessageKind = 'text' | 'image' | 'video' | 'voice' | 'file';
export type ChatType = 'direct' | 'group' | 'channel';
export type MediaKind = 'image' | 'video';

export interface User {
  id: ID;
  phone: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  isVerified: boolean;
  online: boolean;
  lastSeen: string | null;
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface MediaItem {
  url: string;
  type: MediaKind;
}

export interface Reaction {
  userId: ID;
  emoji: string;
}

export interface Message {
  id: ID;
  chatId: ID;
  senderId: ID;
  kind: MessageKind;
  body: string;
  mediaUrl: string | null;
  replyTo: ID | null;
  createdAt: string;
  editedAt: string | null;
  reactions: Reaction[];
  sender?: User;
  replyMessage?: Message | null;
  /** Eski `nuri.messages.iv` qiymati (migratsiya rejimi). */
  legacyIv?: string;
  /** Xabar eski sxemada shifrlanganligi (`nuri.messages.is_encrypted`). */
  legacyEncrypted?: boolean;
  /** Eski suhbat kaliti (`nuri.conversations.key_hex`). */
  legacyKey?: string;
}

export interface Chat {
  id: ID;
  type: ChatType;
  title: string | null;
  avatarUrl: string | null;
  ownerId: ID | null;
  memberCount: number;
  lastMessage: Message | null;
  unreadCount: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  /** direct chat uchun qarshi tomondagi foydalanuvchi */
  peer?: User;
  members?: User[];
  /** Eski `nuri.conversations.key_hex` (faqat a'zolarga ko'rsatiladi). */
  encryptionKey?: string;
}

export interface Post {
  id: ID;
  userId: ID;
  caption: string;
  media: MediaItem[];
  location: string | null;
  likesCount: number;
  commentsCount: number;
  likedByMe: boolean;
  createdAt: string;
  user?: User;
}

export interface Comment {
  id: ID;
  postId: ID;
  userId: ID;
  body: string;
  createdAt: string;
  user?: User;
}

export interface Story {
  id: ID;
  userId: ID;
  mediaUrl: string;
  kind: MediaKind;
  caption: string | null;
  expiresAt: string;
  viewedByMe: boolean;
  createdAt: string;
  user?: User;
}

/** Reel manbai: 50gram serveri yoki ochiq platforma embed'i. */
export type ReelSource = 'local' | 'youtube' | 'instagram' | 'facebook';

export interface Reel {
  id: ID;
  userId: ID;
  videoUrl: string;
  caption: string;
  music: string | null;
  likesCount: number;
  commentsCount: number;
  viewsCount: number;
  likedByMe: boolean;
  createdAt: string;
  user?: User;
  /** `local` bo'lsa serverdagi video, aks holda embed kartasi ko'rsatiladi. */
  source?: ReelSource;
  /** Faqat embed manbalar uchun: iframe URL (poster bosilganda yuklanadi). */
  embedUrl?: string | null;
  /** Muallif sahifasiga olib boradigan havola (atributsiya uchun). */
  pageUrl?: string | null;
  /** Iframe yuklanmaguncha ko'rsatiladigan rasm. */
  posterUrl?: string | null;
  /** Platforma muallifining nomi (lokal foydalanuvchi bo'lmaganligi uchun). */
  authorName?: string | null;
  /** Trend og'irligi: kattaroq = ko'proq ko'rinadi. */
  trendWeight?: number;
}

export type NotificationType =
  | 'like'
  | 'comment'
  | 'follow'
  | 'message'
  | 'mention'
  | 'reel_like';

export interface AppNotification {
  id: ID;
  userId: ID;
  actorId: ID;
  type: NotificationType;
  entityId: ID | null;
  body: string;
  isRead: boolean;
  createdAt: string;
  actor?: User;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface UploadResult {
  url: string;
  key: string;
  size: number;
  contentType: string;
  uploadId?: string;
  partSize?: number;
  partCount?: number;
}

/** Serverdagi jonli efir (eski `nuri.live_streams` qatorining ochiq DTO si). */
export interface LiveGuestDto {
  userId: ID;
  firstName: string;
  lastName: string;
  username: string;
  isMuted: boolean;
  joinedAt: string;
}

export interface LiveCommentDto {
  id: string;
  streamId: string;
  authorId: ID;
  content: string;
  isGift: boolean;
  createdAt: string;
  author: User | null;
}

export interface LiveStreamDto {
  id: string;
  hostId: ID;
  conversationId: string | null;
  title: string;
  category: string;
  coverUrl: string;
  isActive: boolean;
  viewerCount: number;
  likesCount: number;
  joined: boolean;
  guests: LiveGuestDto[];
  comments: LiveCommentDto[];
  blockedIds: ID[];
  createdAt: string;
  host: User | null;
  channel: Chat | null;
}

export type RealtimeEvent =
  | { type: 'message.new'; chatId: ID; message: Message }
  | { type: 'message.updated'; chatId: ID; message: Message }
  | { type: 'message.deleted'; chatId: ID; messageId: ID }
  | { type: 'reaction.updated'; chatId: ID; message: Message }
  | { type: 'chat.updated'; chat: Chat }
  | { type: 'presence'; userId: ID; online: boolean; lastSeen: string | null }
  | { type: 'typing'; chatId: ID; userId: ID; typing: boolean }
  | { type: 'notification.new'; notification: AppNotification }
  | { type: 'ping' };

export type RealtimeCommand =
  | { type: 'typing'; chatId: ID; typing: boolean }
  | { type: 'subscribe'; chatId: ID }
  | { type: 'unsubscribe'; chatId: ID };

/** REST protokoli (frontend API client va Worker bir xil yo'nalishlardan foydalanadi) */
export * from './features';

export const API_ROUTES = {
  health: '/api/health',
  requestOtp: '/api/auth/request-otp',
  verifyOtp: '/api/auth/verify-otp',
  refresh: '/api/auth/refresh',
  me: '/api/me',
  users: '/api/users',
  chats: '/api/chats',
  messages: (chatId: ID) => `/api/chats/${chatId}/messages`,
  message: (id: ID) => `/api/messages/${id}`,
  reactions: (id: ID) => `/api/messages/${id}/reactions`,
  posts: '/api/posts',
  post: (id: ID) => `/api/posts/${id}`,
  comments: (id: ID) => `/api/posts/${id}/comments`,
  stories: '/api/stories',
  reels: '/api/reels',
  reelsDiscover: '/api/reels/discover',
  reel: (id: ID) => `/api/reels/${id}`,
  notifications: '/api/notifications',
  uploads: '/api/uploads',
  uploadInit: '/api/uploads/init',
  uploadPart: (uploadId: string, partNumber: number) => `/api/uploads/${uploadId}/parts/${partNumber}`,
  uploadParts: (uploadId: string) => `/api/uploads/${uploadId}/parts`,
  uploadComplete: (uploadId: string) => `/api/uploads/${uploadId}/complete`,
  uploadAbort: (uploadId: string) => `/api/uploads/${uploadId}/abort`,
  live: '/api/live',
} as const;

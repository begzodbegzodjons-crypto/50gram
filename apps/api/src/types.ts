import type { ChatType, ID, MediaKind, MessageKind, NotificationType } from '@50gram/shared';

/** Worker muhiti. Barcha qiymatlar Cloudflare environment orqali keladi (process.env yo'q). */
export interface Env {
  APP_NAME: string;
  VERSION: string;
  /** Eski Worker bindinglari (ustunlik tartibi: DATABASE_URL -> TIDB_DATABASE_URL -> TIDB_URL). */
  DATABASE_URL?: string;
  TIDB_DATABASE_URL?: string;
  TIDB_URL: string;
  TIDB_USERNAME?: string;
  TIDB_PASSWORD?: string;
  JWT_SECRET: string;
  /** Eski `nuri_session` cookie imzosi uchun kalit. */
  SESSION_SECRET?: string;
  SMS_WEBHOOK_URL?: string;
  /** SMS pullik bo'lgani uchun faqat aniq yoqilganda yuboriladi. */
  SMS_ENABLED?: string;
  SMS_WEBHOOK_TOKEN?: string;
  ALLOW_DEMO_OTP?: string;
  MEDIA_PUBLIC_BASE_URL?: string;
  INTERNAL_SECRET?: string;
  /** Web Push (VAPID): ochiq kalit brauzerga, yopiq kalit faqat Worker ga. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  REALTIME: DurableObjectNamespace;
  SIGNAL: DurableObjectNamespace;
  MEDIA: R2Bucket;
}

export interface AppVariables {
  userId: ID;
  user: UserRow;
}

/** Hono generic parametrlari. */
export interface AppEnv {
  Bindings: Env;
  Variables: AppVariables;
}

/** TiDB jadvallaridagi xom qatorlar (snake_case). */
export interface UserRow {
  id: ID;
  phone: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  is_verified: number | boolean;
  online: number | boolean;
  last_seen: unknown;
  created_at: unknown;
}

export interface ChatRow {
  id: ID;
  type: ChatType;
  title: string | null;
  avatar_url: string | null;
  owner_id: ID | null;
  created_at: unknown;
  updated_at: unknown;
}

export interface ChatMemberRow {
  id: ID;
  chat_id: ID;
  user_id: ID;
  role: 'owner' | 'admin' | 'member';
  pinned: number | boolean;
  last_read_at: unknown;
  joined_at: unknown;
}

export interface MessageRow {
  id: ID;
  chat_id: ID;
  sender_id: ID;
  kind: MessageKind;
  body: string;
  media_url: string | null;
  reply_to: ID | null;
  created_at: unknown;
  edited_at: unknown;
}

export interface ReactionRow {
  id: ID;
  message_id: ID;
  user_id: ID;
  emoji: string;
  created_at: unknown;
}

export interface PostRow {
  id: ID;
  user_id: ID;
  caption: string;
  location: string | null;
  created_at: unknown;
}

export interface PostMediaRow {
  id: ID;
  post_id: ID;
  url: string;
  type: MediaKind;
  position: number;
  created_at: unknown;
}

export interface CommentRow {
  id: ID;
  post_id: ID;
  user_id: ID;
  body: string;
  created_at: unknown;
}

export interface StoryRow {
  id: ID;
  user_id: ID;
  media_url: string;
  kind: MediaKind;
  caption: string | null;
  expires_at: unknown;
  created_at: unknown;
}

export interface ReelRow {
  id: ID;
  user_id: ID;
  video_url: string;
  caption: string;
  music: string | null;
  views_count: number;
  created_at: unknown;
}

export interface NotificationRow {
  id: ID;
  user_id: ID;
  actor_id: ID;
  type: NotificationType;
  entity_id: ID | null;
  body: string;
  is_read: number | boolean;
  created_at: unknown;
}

export interface OtpRow {
  id: ID;
  phone: string;
  code_hash: string;
  salt: string;
  attempts: number;
  expires_at: unknown;
  created_at: unknown;
}

export interface SessionRow {
  id: ID;
  user_id: ID;
  token_hash: string;
  expires_at: unknown;
  revoked_at: unknown;
  created_at: unknown;
}

export interface CountRow {
  c: number;
}

export interface ExistsRow {
  present: number;
}

/** `nuri` sxemasidagi eski jadvallarning xom qatorlari (satr ko'rinishidagi ID lar bilan). */
export interface LegacyUserRow {
  id: number | string;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  bio?: string | null;
  city?: string | null;
  settings_json?: string | null;
  is_verified?: number | boolean;
  is_online?: number | boolean;
  online?: number | boolean;
  last_seen?: unknown;
  created_at?: unknown;
}

export interface LegacyChatRow {
  id: number | string;
  type?: string | number | null;
  title?: string | null;
  avatar_url?: string | null;
  handle?: string | null;
  category?: string | null;
  owner_id?: number | string | null;
  subscriber_count?: number | string | null;
  key_hex?: string | null;
  is_public?: number | boolean | null;
  created_at?: unknown;
  last_message_at?: unknown;
  last_message_preview?: string | null;
}

export interface LegacyChatMemberRow {
  id?: number | string;
  conversation_id: number | string;
  user_id: number | string;
  role?: string | null;
  joined_at?: unknown;
  last_read_message_id?: number | string | null;
  key_hex?: string | null;
}

export interface LegacyMessageRow {
  id: number | string;
  conversation_id: number | string;
  sender_id: number | string;
  ciphertext?: string | null;
  body?: string | null;
  iv?: string | null;
  is_encrypted?: number | boolean | null;
  msg_type?: string | null;
  kind?: MessageKind | null;
  media_url?: string | null;
  /** `reply_to` yoki `reply_to_id` — qaysi ustun borligi runtime da aniqlanadi. */
  reply_to_id?: number | string | null;
  reply_to?: number | string | null;
  reactions_json?: string | null;
  encryptionKey?: string | null;
  /** Migratsiyada ko'chirilgan eski xabar ID si (dublikat oldini olish uchun). */
  mig_old_id?: number | string | null;
  created_at?: unknown;
  edited_at?: unknown;
}

/** Eski media shifrlash kalitlari (faqat o'qish uchun). */
export interface MediaKeysRow {
  enc: string;
  key_b64: string;
  iv_b64: string;
  cs: number | string;
}

export interface LegacyOtpRow {
  id: number | string;
  phone: string;
  code: string | number;
  expires_at: unknown;
  used?: number | boolean;
  created_at?: unknown;
}

export interface ReactionCount {
  emoji: string;
  count: number;
}

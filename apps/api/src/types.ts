import type { ChatType, ID, MediaKind, MessageKind, NotificationType } from '@50gram/shared';

/** Worker muhiti. Barcha qiymatlar Cloudflare environment orqali keladi (process.env yo'q). */
export interface Env {
  APP_NAME: string;
  VERSION: string;
  TIDB_URL: string;
  TIDB_USERNAME?: string;
  TIDB_PASSWORD?: string;
  JWT_SECRET: string;
  SMS_WEBHOOK_URL?: string;
  SMS_WEBHOOK_TOKEN?: string;
  ALLOW_DEMO_OTP?: string;
  MEDIA_PUBLIC_BASE_URL?: string;
  INTERNAL_SECRET?: string;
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

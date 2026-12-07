/**
 * MySQL / TiDB Cloud dialekti — src/db/schema.ts (PostgreSQL) ning bire-bir ko'chirmasi.
 * Jadval va ustun nomlari AYNAN bir xil, shuning uchun so'rovlar kodi o'zgarmaydi.
 *
 * Farqlar (TiDB Serverless HTTP drayveri xususiyatlari):
 *   • text PK            → varchar(36)
 *   • timestamptz        → timestamp(3) (UTC)
 *   • jsonb              → json
 *   • serial             → int autoincrement (BIGINT emas: HTTP drayver satr qaytaradi)
 *   • doublePrecision    → double
 *   • boolean            → tinyint(1)
 *   • foreign key YO'Q   (TiDB Serverless masshtablanuvchanligi uchun, eski sxema kabi)
 */
import {
  mysqlTable,
  varchar,
  text,
  int,
  bigint,
  boolean,
  double,
  json,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/mysql-core";
import { newId } from "@/lib/crypto";

const uid = () => newId();

/* ------------------------------------------------------------------ */
/*  Foydalanuvchilar                                                   */
/* ------------------------------------------------------------------ */

export const users = mysqlTable(
  "ng_users",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    username: varchar("username", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    phoneVerified: boolean("phone_verified").notNull().default(false),
    migrated: boolean("migrated").notNull().default(false),
    owner: boolean("owner").notNull().default(false),
    email: varchar("email", { length: 190 }),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    avatarUrl: varchar("avatar_url", { length: 1024 }),
    coverUrl: varchar("cover_url", { length: 1024 }),
    bio: varchar("bio", { length: 500 }),
    city: varchar("city", { length: 80 }),
    verified: boolean("verified").notNull().default(false),
    premium: boolean("premium").notNull().default(false),
    status: varchar("status", { length: 16 }).notNull().default("offline"),
    lastSeen: timestamp("last_seen", { mode: "date" }),
    avatarUpdatedAt: timestamp("avatar_updated_at", { mode: "date" }),
    settings: json("settings").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ngx_users_username_idx").on(t.username), uniqueIndex("ngx_users_phone_idx").on(t.phone), index("ngx_users_city_idx").on(t.city)],
);

export const sessions = mysqlTable(
  "ng_sessions",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    userId: varchar("user_id", { length: 36 }).notNull(),
    device: varchar("device", { length: 255 }),
    region: varchar("region", { length: 120 }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  },
  (t) => [index("ngx_sessions_user_idx").on(t.userId, t.createdAt), index("ngx_sessions_user_expires").on(t.userId, t.expiresAt)],
);

export const authCodes = mysqlTable(
  "ng_auth_codes",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    phone: varchar("phone", { length: 32 }).notNull(),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    purpose: varchar("purpose", { length: 16 }).notNull().default("login"),
    channel: varchar("channel", { length: 16 }).notNull().default("in-app"),
    attempts: int("attempts").notNull().default(0),
    consumed: boolean("consumed").notNull().default(false),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_auth_codes_phone_idx").on(t.phone, t.createdAt)],
);

export const contacts = mysqlTable(
  "ng_contacts",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    userId: varchar("user_id", { length: 36 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    name: varchar("name", { length: 160 }),
    source: varchar("source", { length: 16 }).notNull().default("manual"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ngx_contacts_user_phone_idx").on(t.userId, t.phone), index("ngx_contacts_phone_idx").on(t.phone)],
);

export const follows = mysqlTable(
  "ng_follows",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    followerId: varchar("follower_id", { length: 36 }).notNull(),
    followingId: varchar("following_id", { length: 36 }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ngx_follows_pair_idx").on(t.followerId, t.followingId), index("ngx_follows_target_idx").on(t.followingId)],
);

/* ------------------------------------------------------------------ */
/*  Yozishmalar                                                        */
/* ------------------------------------------------------------------ */

export const chats = mysqlTable(
  "ng_chats",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    type: varchar("type", { length: 12 }).notNull().default("direct"),
    title: varchar("title", { length: 200 }),
    avatarUrl: varchar("avatar_url", { length: 1024 }),
    about: varchar("about", { length: 500 }),
    ownerId: varchar("owner_id", { length: 36 }),
    membersCount: int("members_count").notNull().default(1),
    isPublic: boolean("is_public").notNull().default(false),
    lastMessageAt: timestamp("last_message_at", { mode: "date" }),
    lastMessageId: varchar("last_message_id", { length: 36 }),
    lastMessagePreview: varchar("last_message_preview", { length: 200 }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_chats_last_idx").on(t.lastMessageAt), index("ngx_chats_type_created").on(t.type, t.createdAt), index("ngx_chats_owner_created").on(t.ownerId, t.createdAt)],
);

export const chatMembers = mysqlTable(
  "ng_chat_members",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    chatId: varchar("chat_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    role: varchar("role", { length: 12 }).notNull().default("member"),
    pinned: boolean("pinned").notNull().default(false),
    muted: boolean("muted").notNull().default(false),
    hidden: boolean("hidden").notNull().default(false),
    lastReadAt: timestamp("last_read_at", { mode: "date" }),
    typingUntil: timestamp("typing_until", { mode: "date" }),
    joinedAt: timestamp("joined_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ngx_chat_members_pair_idx").on(t.chatId, t.userId), index("ngx_chat_members_user_idx").on(t.userId), index("ngx_chat_members_user_read").on(t.userId, t.lastReadAt)],
);

export const messages = mysqlTable(
  "ng_messages",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    chatId: varchar("chat_id", { length: 36 }).notNull(),
    senderId: varchar("sender_id", { length: 36 }).notNull(),
    kind: varchar("kind", { length: 12 }).notNull().default("text"),
    body: text("body"),
    mediaUrl: varchar("media_url", { length: 1024 }),
    replyToId: varchar("reply_to_id", { length: 36 }),
    forwardedFrom: varchar("forwarded_from", { length: 160 }),
    clientMessageId: varchar("client_message_id", { length: 80 }),
    views: int("views").notNull().default(0),
    edited: boolean("edited").notNull().default(false),
    deleted: boolean("deleted").notNull().default(false),
    blockHeight: int("block_height"),
    blockHash: varchar("block_hash", { length: 64 }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_messages_chat_idx").on(t.chatId, t.createdAt, t.id), index("ngx_messages_chat_id").on(t.chatId, t.id), index("ngx_messages_sender_idx").on(t.senderId, t.createdAt), index("ngx_messages_reply_idx").on(t.replyToId), uniqueIndex("ngx_messages_client_dedupe").on(t.chatId, t.senderId, t.clientMessageId)],
);

export const reactions = mysqlTable(
  "ng_reactions",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    messageId: varchar("message_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    emoji: varchar("emoji", { length: 32 }).notNull().default("❤"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ngx_reactions_pair_idx").on(t.messageId, t.userId, t.emoji), index("ngx_reactions_msg_idx").on(t.messageId)],
);

/* ------------------------------------------------------------------ */
/*  Feed / Shorts / Stories                                            */
/* ------------------------------------------------------------------ */

export const posts = mysqlTable(
  "ng_posts",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    authorId: varchar("author_id", { length: 36 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull().default("feed"),
    title: varchar("title", { length: 200 }),
    caption: text("caption"),
    mediaUrl: varchar("media_url", { length: 1024 }).notNull(),
    thumbUrl: varchar("thumb_url", { length: 1024 }),
    mediaType: varchar("media_type", { length: 12 }).notNull().default("image"),
    location: varchar("location", { length: 200 }),
    music: varchar("music", { length: 200 }),
    hashtags: json("hashtags").$type<string[]>(),
    durationSec: int("duration_sec"),
    views: int("views").notNull().default(0),
    likesCount: int("likes_count").notNull().default(0),
    commentsCount: int("comments_count").notNull().default(0),
    sharesCount: int("shares_count").notNull().default(0),
    viewers: json("viewers").$type<string[]>(),
    blockHash: varchar("block_hash", { length: 64 }),
    deleted: boolean("deleted").notNull().default(false),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_posts_kind_idx").on(t.kind, t.createdAt), index("ngx_posts_author_idx").on(t.authorId, t.createdAt)],
);

export const postReactions = mysqlTable(
  "ng_post_reactions",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    postId: varchar("post_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    emoji: varchar("emoji", { length: 32 }).notNull().default("❤"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ngx_post_reactions_triple").on(t.postId, t.userId, t.emoji), index("ngx_post_reactions_post").on(t.postId)],
);

export const comments = mysqlTable(
  "ng_comments",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    postId: varchar("post_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    body: text("body").notNull(),
    likesCount: int("likes_count").notNull().default(0),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_comments_post_idx").on(t.postId, t.createdAt)],
);

export const likes = mysqlTable(
  "ng_likes",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    userId: varchar("user_id", { length: 36 }).notNull(),
    targetId: varchar("target_id", { length: 36 }).notNull(),
    targetType: varchar("target_type", { length: 12 }).notNull().default("post"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ngx_likes_pair_idx").on(t.userId, t.targetId, t.targetType), index("ngx_likes_target_idx").on(t.targetId)],
);

export const userBlocks = mysqlTable(
  "ng_blocks",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    userId: varchar("user_id", { length: 36 }).notNull(),
    blockedId: varchar("blocked_id", { length: 36 }).notNull(),
    reason: varchar("reason", { length: 200 }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ngx_blocks_pair").on(t.userId, t.blockedId), index("ngx_blocks_user").on(t.userId), index("ngx_blocks_reverse").on(t.blockedId, t.userId)],
);

export const notifications = mysqlTable(
  "ng_notifications",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    userId: varchar("user_id", { length: 36 }).notNull(),
    type: varchar("type", { length: 24 }).notNull().default("message"),
    title: varchar("title", { length: 200 }).notNull(),
    body: varchar("body", { length: 500 }),
    refId: varchar("ref_id", { length: 36 }),
    read: boolean("read").notNull().default(false),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_notifications_user_idx").on(t.userId, t.createdAt)],
);

/**
 * Web Push obunalari (kiruvchi qo'ng'iroq/xabar bildirishnomalari uchun).
 * Bir foydalanuvchida bir nechta qurilma bo'lishi mumkin — har biri alohida qator.
 * endpoint'dan sha256 → id (UNIQUE endpoint prefiksi muammosiz ishlashi uchun).
 */
export const pushSubscriptions = mysqlTable(
  "ng_push_subscriptions",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    endpoint: varchar("endpoint", { length: 1024 }).notNull(),
    p256dh: varchar("p256dh", { length: 255 }),
    auth: varchar("auth", { length: 255 }),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_push_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ */
/*  WebMesh ledger                                                     */
/* ------------------------------------------------------------------ */

export const blocks = mysqlTable(
  "wm_blocks",
  {
    height: int("height").autoincrement().primaryKey(),
    hash: varchar("hash", { length: 64 }).notNull(),
    prevHash: varchar("prev_hash", { length: 64 }).notNull(),
    txHash: varchar("tx_hash", { length: 64 }).notNull(),
    merkleRoot: varchar("merkle_root", { length: 64 }).notNull(),
    shardId: varchar("shard_id", { length: 24 }).notNull(),
    nodeId: varchar("node_id", { length: 48 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull().default("chat"),
    refId: varchar("ref_id", { length: 36 }),
    txCount: int("tx_count").notNull().default(1),
    sizeBytes: int("size_bytes").notNull().default(0),
    latencyMs: int("latency_ms").notNull().default(0),
    sealedAt: timestamp("sealed_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_blocks_hash_idx").on(t.hash), index("ngx_blocks_shard_idx").on(t.shardId, t.height)],
);

export const nodes = mysqlTable(
  "wm_nodes",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    region: varchar("region", { length: 80 }).notNull(),
    city: varchar("city", { length: 80 }).notNull(),
    country: varchar("country", { length: 8 }).notNull().default("UZ"),
    provider: varchar("provider", { length: 24 }).notNull().default("cloudflare"),
    role: varchar("role", { length: 16 }).notNull().default("relay"),
    status: varchar("status", { length: 16 }).notNull().default("healthy"),
    loadPct: double("load_pct").notNull().default(0),
    capacityUsers: int("capacity_users").notNull().default(250),
    usersServed: int("users_served").notNull().default(0),
    shards: json("shards").$type<string[]>(),
    latencyMs: int("latency_ms").notNull().default(12),
    uptimePct: double("uptime_pct").notNull().default(99.98),
    x: double("x").notNull().default(0.5),
    y: double("y").notNull().default(0.5),
    lastPing: timestamp("last_ping", { mode: "date" }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_nodes_status_idx").on(t.status)],
);

export const networkMeta = mysqlTable("wm_network_meta", {
  id: int("id").primaryKey().default(1),
  simulatedUsers: int("simulated_users").notNull().default(0),
  simulatedCalls: int("simulated_calls").notNull().default(0),
  epoch: int("epoch").notNull().default(1),
  consensus: varchar("consensus", { length: 80 }).notNull().default("WebMesh BFT · v3"),
  version: varchar("version", { length: 40 }).notNull().default("50gram/1.1.0"),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  MediaGrid TURN / WebRTC                                            */
/* ------------------------------------------------------------------ */

export const turnNodes = mysqlTable(
  "turn_nodes",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    host: varchar("host", { length: 190 }).notNull(),
    port: int("port").notNull().default(3478),
    transport: varchar("transport", { length: 8 }).notNull().default("turn"),
    protocol: varchar("protocol", { length: 8 }).notNull().default("udp"),
    region: varchar("region", { length: 80 }).notNull(),
    city: varchar("city", { length: 80 }).notNull(),
    country: varchar("country", { length: 8 }).notNull().default("UZ"),
    zone: varchar("zone", { length: 32 }).notNull().default("uz-east"),
    provider: varchar("provider", { length: 24 }).notNull().default("cloudflare"),
    status: varchar("status", { length: 16 }).notNull().default("online"),
    score: double("score").notNull().default(100),
    failures: int("failures").notNull().default(0),
    softLimit: int("soft_limit").notNull().default(320),
    hardLimit: int("hard_limit").notNull().default(420),
    loadPct: double("load_pct").notNull().default(0),
    capacityConcurrent: int("capacity_concurrent").notNull().default(400),
    activeSessions: int("active_sessions").notNull().default(0),
    peakSessions: int("peak_sessions").notNull().default(0),
    bitrateKbps: int("bitrate_kbps").notNull().default(0),
    rttMs: int("rtt_ms").notNull().default(18),
    lossPct: double("loss_pct").notNull().default(0),
    ewmaRttMs: double("ewma_rtt_ms").notNull().default(0),
    ewmaLossPct: double("ewma_loss_pct").notNull().default(0),
    priority: int("priority").notNull().default(10),
    secretRef: varchar("secret_ref", { length: 64 }).notNull().default("MEDIAGRID_TURN_SECRET"),
    x: double("x").notNull().default(0.5),
    y: double("y").notNull().default(0.5),
    lastFailureAt: timestamp("last_failure_at", { mode: "date" }),
    lastPing: timestamp("last_ping", { mode: "date" }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_turn_status_idx").on(t.status, t.score)],
);

export const rtcSessions = mysqlTable(
  "rtc_sessions",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    chatId: varchar("chat_id", { length: 36 }),
    kind: varchar("kind", { length: 12 }).notNull().default("video"),
    callerId: varchar("caller_id", { length: 36 }).notNull(),
    calleeId: varchar("callee_id", { length: 36 }),
    status: varchar("status", { length: 12 }).notNull().default("ringing"),
    relayId: varchar("relay_id", { length: 36 }),
    candidateType: varchar("candidate_type", { length: 16 }),
    iceState: varchar("ice_state", { length: 16 }).notNull().default("new"),
    connState: varchar("conn_state", { length: 16 }).notNull().default("new"),
    bytesSent: bigint("bytes_sent", { mode: "number" }).notNull().default(0),
    bytesRecv: bigint("bytes_recv", { mode: "number" }).notNull().default(0),
    avgRttMs: int("avg_rtt_ms").notNull().default(0),
    avgLossPct: double("avg_loss_pct").notNull().default(0),
    avgJitterMs: double("avg_jitter_ms").notNull().default(0),
    peakKbps: int("peak_kbps").notNull().default(0),
    avgFps: double("avg_fps").notNull().default(0),
    heals: int("heals").notNull().default(0),
    restarts: int("restarts").notNull().default(0),
    reconnects: int("reconnects").notNull().default(0),
    freezes: int("freezes").notNull().default(0),
    policyLevel: varchar("policy_level", { length: 4 }).notNull().default("L0"),
    lastAdvice: json("last_advice").$type<Record<string, unknown>>(),
    relayHistory: json("relay_history").$type<string[]>(),
    resyncToken: varchar("resync_token", { length: 64 }),
    quality: int("quality").notNull().default(100),
    startedAt: timestamp("started_at", { mode: "date" }).notNull().defaultNow(),
    answeredAt: timestamp("answered_at", { mode: "date" }),
    endedAt: timestamp("ended_at", { mode: "date" }),
    endedReason: varchar("ended_reason", { length: 120 }),
    blockHash: varchar("block_hash", { length: 64 }),
  },
  (t) => [index("ngx_rtc_sessions_callee_idx").on(t.calleeId, t.status), index("ngx_rtc_sessions_started_idx").on(t.startedAt)],
);

export const rtcEvents = mysqlTable(
  "rtc_events",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    callId: varchar("call_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }),
    type: varchar("type", { length: 16 }).notNull().default("stats"),
    payload: json("payload").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_rtc_events_call_idx").on(t.callId, t.createdAt)],
);

export const rtcSignals = mysqlTable(
  "rtc_signals",
  {
    id: int("id").autoincrement().primaryKey(),
    callId: varchar("call_id", { length: 36 }).notNull(),
    fromUserId: varchar("user_id", { length: 36 }),
    toUserId: varchar("to_user_id", { length: 36 }),
    kind: varchar("kind", { length: 20 }).notNull(),
    payload: json("payload").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("ngx_rtc_signals_call_idx").on(t.callId, t.id), index("ngx_rtc_signals_created_idx").on(t.createdAt)],
);

/* ------------------------------------------------------------------ */
/*  Spider Mesh — storage control plane (TASK 2)                       */
/*  TiDB'da FAQAT metadata: binary media saqlanmaydi (master-prompt    */
/*  8-bq). Bosh nusxalar R2'da, chunk manifesti shu yerda.             */
/* ------------------------------------------------------------------ */

/** Saqlash obyektlari — media/attachment manifesti (bosh nusxa R2'da). */
export const storageObjects = mysqlTable(
  "ng_storage_objects",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    ownerId: varchar("owner_id", { length: 36 }).notNull(),
    objectType: varchar("object_type", { length: 24 }).notNull(),
    mimeType: varchar("mime_type", { length: 120 }).notNull(),
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    encryption: varchar("encryption", { length: 24 }).notNull().default("aes-256-gcm"),
    keyEnvelope: text("key_envelope"),
    r2Key: varchar("r2_key", { length: 512 }),
    r2State: varchar("r2_state", { length: 24 }).notNull().default("present"),
    retentionClass: varchar("retention_class", { length: 24 }).notNull().default("standard"),
    replicationTarget: int("replication_target").notNull().default(0),
    verifiedReplicas: int("verified_replicas").notNull().default(0),
    status: varchar("status", { length: 24 }).notNull().default("uploading"),
    lastAccessedAt: timestamp("last_accessed_at", { mode: "date" }),
    deleteAfter: timestamp("delete_after", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ngx_storage_hash_owner").on(t.ownerId, t.contentHash),
    index("ngx_storage_state_access").on(t.r2State, t.lastAccessedAt),
    index("ngx_storage_retention_delete").on(t.retentionClass, t.deleteAfter),
  ],
);

/** Chunk manifesti — har bir shifrlangan bo'lakning intervali va hash'i. */
export const storageChunks = mysqlTable(
  "ng_storage_chunks",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    objectId: varchar("object_id", { length: 36 }).notNull(),
    chunkIndex: int("chunk_index").notNull(),
    byteStart: bigint("byte_start", { mode: "number" }).notNull(),
    byteEnd: bigint("byte_end", { mode: "number" }).notNull(),
    byteSize: int("byte_size").notNull(),
    cipherHash: varchar("cipher_hash", { length: 64 }).notNull(),
    nonce: varchar("nonce", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ngx_chunks_object_index").on(t.objectId, t.chunkIndex),
    index("ngx_chunks_hash").on(t.cipherHash),
  ],
);

/** Qurilma kesh tugunlari — rozilik asosida (default: O'CHIRILGAN). */
export const meshNodes = mysqlTable(
  "ng_mesh_nodes",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    userId: varchar("user_id", { length: 36 }).notNull(),
    deviceId: varchar("device_id", { length: 80 }).notNull(),
    publicKey: text("public_key").notNull(),
    platform: varchar("platform", { length: 24 }).notNull(),
    enabled: boolean("enabled").notNull().default(false),
    wifiOnly: boolean("wifi_only").notNull().default(true),
    chargingOnly: boolean("charging_only").notNull().default(true),
    quotaBytes: bigint("quota_bytes", { mode: "number" }).notNull(),
    usedBytes: bigint("used_bytes", { mode: "number" }).notNull().default(0),
    reliabilityScore: int("reliability_score").notNull().default(50),
    lastSeenAt: timestamp("last_seen_at", { mode: "date" }),
    disabledAt: timestamp("disabled_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ngx_mesh_node_device").on(t.userId, t.deviceId),
    index("ngx_mesh_node_available").on(t.enabled, t.lastSeenAt, t.reliabilityScore),
  ],
);

/** Chunk replikalari — "assigned" emas, "verified" hisoblanadi (TASK 11). */
export const meshReplicas = mysqlTable(
  "ng_mesh_replicas",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(uid),
    chunkId: varchar("chunk_id", { length: 36 }).notNull(),
    nodeId: varchar("node_id", { length: 36 }).notNull(),
    state: varchar("state", { length: 24 }).notNull().default("assigned"),
    verifiedAt: timestamp("verified_at", { mode: "date" }),
    lastConfirmedAt: timestamp("last_confirmed_at", { mode: "date" }),
    failureCount: int("failure_count").notNull().default(0),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ngx_replica_chunk_node").on(t.chunkId, t.nodeId),
    index("ngx_replica_node_state").on(t.nodeId, t.state),
    index("ngx_replica_chunk_state").on(t.chunkId, t.state),
  ],
);

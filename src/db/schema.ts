import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  jsonb,
  serial,
  doublePrecision,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { randomUUID } from "node:crypto";

const uid = () => randomUUID();

/* ------------------------------------------------------------------ */
/*  Foydalanuvchilar                                                   */
/* ------------------------------------------------------------------ */

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    username: text("username").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    phoneVerified: boolean("phone_verified").notNull().default(false),
    migrated: boolean("migrated").notNull().default(false),
    email: text("email"),
    passwordHash: text("password_hash").notNull(),
    avatarUrl: text("avatar_url"),
    coverUrl: text("cover_url"),
    bio: text("bio"),
    city: text("city"),
    verified: boolean("verified").notNull().default(false),
    premium: boolean("premium").notNull().default(false),
    owner: boolean("owner").notNull().default(false),
    status: text("status").notNull().default("offline"), // online | away | offline
    lastSeen: timestamp("last_seen", { withTimezone: true }).defaultNow(),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_username_idx").on(t.username), uniqueIndex("users_phone_idx").on(t.phone)],
);

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey().$defaultFn(uid),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  device: text("device"),
  region: text("region"),
});

export const authCodes = pgTable(
  "auth_codes",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    phone: text("phone").notNull(),
    codeHash: text("code_hash").notNull(),
    purpose: text("purpose").notNull().default("login"), // login | register
    channel: text("channel").notNull().default("in-app"),
    attempts: integer("attempts").notNull().default(0),
    consumed: boolean("consumed").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("auth_codes_phone_idx").on(t.phone, t.createdAt)],
);

export const contacts = pgTable(
  "contacts",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    phone: text("phone").notNull(),
    name: text("name"),
    source: text("source").notNull().default("manual"), // device | manual | vcard | csv
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contacts_user_phone_idx").on(t.userId, t.phone), index("contacts_phone_idx").on(t.phone)],
);

export const follows = pgTable(
  "follows",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    followerId: text("follower_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    followingId: text("following_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("follows_pair_idx").on(t.followerId, t.followingId)],
);

/* ------------------------------------------------------------------ */
/*  Chatlar (Telegram qismi)                                           */
/* ------------------------------------------------------------------ */

export const chats = pgTable("chats", {
  id: text("id").primaryKey().$defaultFn(uid),
  type: text("type").notNull().default("direct"), // direct | group | channel
  title: text("title"),
  avatarUrl: text("avatar_url"),
  about: text("about"),
  ownerId: text("owner_id").references(() => users.id, { onDelete: "set null" }),
  membersCount: integer("members_count").notNull().default(1),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const chatMembers = pgTable(
  "chat_members",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"), // owner | admin | member
    pinned: boolean("pinned").notNull().default(false),
    muted: boolean("muted").notNull().default(false),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).defaultNow(),
    typingUntil: timestamp("typing_until", { withTimezone: true }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("chat_members_pair_idx").on(t.chatId, t.userId),
    index("chat_members_user_idx").on(t.userId),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    senderId: text("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("text"), // text | image | video | voice | sticker | poll | system
    body: text("body"),
    mediaUrl: text("media_url"),
    replyToId: text("reply_to_id"),
    forwardedFrom: text("forwarded_from"),
    views: integer("views").notNull().default(0),
    edited: boolean("edited").notNull().default(false),
    deleted: boolean("deleted").notNull().default(false),
    blockHeight: integer("block_height"),
    blockHash: text("block_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_chat_idx").on(t.chatId, t.createdAt)],
);

export const reactions = pgTable(
  "reactions",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull().default("❤"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reactions_pair_idx").on(t.messageId, t.userId, t.emoji)],
);

/* ------------------------------------------------------------------ */
/*  Feed / Shorts / Stories (Instagram + TikTok qismi)                 */
/* ------------------------------------------------------------------ */

export const posts = pgTable(
  "posts",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("feed"), // feed | short | story
    caption: text("caption"),
    mediaUrl: text("media_url").notNull(),
    thumbUrl: text("thumb_url"),
    mediaType: text("media_type").notNull().default("image"), // image | video
    location: text("location"),
    music: text("music"),
    hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
    durationSec: integer("duration_sec"),
    views: integer("views").notNull().default(0),
    likesCount: integer("likes_count").notNull().default(0),
    commentsCount: integer("comments_count").notNull().default(0),
    sharesCount: integer("shares_count").notNull().default(0),
    viewers: jsonb("viewers").$type<string[]>().notNull().default([]),
    blockHash: text("block_hash"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("posts_kind_idx").on(t.kind, t.createdAt)],
);

export const comments = pgTable(
  "comments",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    postId: text("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    likesCount: integer("likes_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comments_post_idx").on(t.postId, t.createdAt)],
);

export const likes = pgTable(
  "likes",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetId: text("target_id").notNull(),
    targetType: text("target_type").notNull().default("post"), // post | comment
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("likes_pair_idx").on(t.userId, t.targetId, t.targetType)],
);

/* ------------------------------------------------------------------ */
/*  Bildirishnomalar                                                   */
/* ------------------------------------------------------------------ */

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull().default("message"),
    title: text("title").notNull(),
    body: text("body"),
    refId: text("ref_id"),
    read: boolean("read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/*  O'rgimchak to'ri — tarqoq ledger (blockchain-like)                 */
/* ------------------------------------------------------------------ */

export const blocks = pgTable(
  "blocks",
  {
    height: serial("height").primaryKey(),
    hash: text("hash").notNull(),
    prevHash: text("prev_hash").notNull(),
    txHash: text("tx_hash").notNull(),
    merkleRoot: text("merkle_root").notNull(),
    shardId: text("shard_id").notNull(),
    nodeId: text("node_id").notNull(),
    kind: text("kind").notNull().default("chat"),
    refId: text("ref_id"),
    txCount: integer("tx_count").notNull().default(1),
    sizeBytes: integer("size_bytes").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    sealedAt: timestamp("sealed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("blocks_hash_idx").on(t.hash)],
);

export const nodes = pgTable("nodes", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  region: text("region").notNull(),
  city: text("city").notNull(),
  country: text("country").notNull().default("UZ"),
  provider: text("provider").notNull().default("cloudflare"), // cloudflare | tidb | github
  role: text("role").notNull().default("relay"), // core | relay | edge | storage
  status: text("status").notNull().default("healthy"), // healthy | syncing | drained
  loadPct: doublePrecision("load_pct").notNull().default(0),
  capacityUsers: integer("capacity_users").notNull().default(250),
  usersServed: integer("users_served").notNull().default(0),
  shards: jsonb("shards").$type<string[]>().notNull().default([]),
  latencyMs: integer("latency_ms").notNull().default(12),
  uptimePct: doublePrecision("uptime_pct").notNull().default(99.98),
  x: doublePrecision("x").notNull().default(0.5),
  y: doublePrecision("y").notNull().default(0.5),
  lastPing: timestamp("last_ping", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  MediaGrid — ichki TURN / WebRTC uzatish markazi                    */
/* ------------------------------------------------------------------ */

export const turnNodes = pgTable("turn_nodes", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  host: text("host").notNull(),
  port: integer("port").notNull().default(3478),
  transport: text("transport").notNull().default("turn"), // turn | turns | stun
  protocol: text("protocol").notNull().default("udp"), // udp | tcp | tls
  region: text("region").notNull(),
  city: text("city").notNull(),
  country: text("country").notNull().default("UZ"),
  provider: text("provider").notNull().default("cloudflare"),
  status: text("status").notNull().default("online"), // online | draining | offline
  loadPct: doublePrecision("load_pct").notNull().default(0),
  capacityConcurrent: integer("capacity_concurrent").notNull().default(400),
  activeSessions: integer("active_sessions").notNull().default(0),
  bitrateKbps: integer("bitrate_kbps").notNull().default(0),
  rttMs: integer("rtt_ms").notNull().default(18),
  lossPct: doublePrecision("loss_pct").notNull().default(0),
  priority: integer("priority").notNull().default(10),
  secretRef: text("secret_ref").notNull().default("MEDIAGRID_TURN_SECRET"),
  zone: text("zone").notNull().default("uz-east"),
  score: doublePrecision("score").notNull().default(100),
  failures: integer("failures").notNull().default(0),
  softLimit: integer("soft_limit").notNull().default(320),
  hardLimit: integer("hard_limit").notNull().default(420),
  peakSessions: integer("peak_sessions").notNull().default(0),
  ewmaRttMs: doublePrecision("ewma_rtt_ms").notNull().default(0),
  ewmaLossPct: doublePrecision("ewma_loss_pct").notNull().default(0),
  lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
  x: doublePrecision("x").notNull().default(0.5),
  y: doublePrecision("y").notNull().default(0.5),
  lastPing: timestamp("last_ping", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rtcSessions = pgTable(
  "rtc_sessions",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    chatId: text("chat_id"),
    kind: text("kind").notNull().default("video"), // audio | video | group | loopback
    callerId: text("caller_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    calleeId: text("callee_id").references(() => users.id, { onDelete: "set null" }),
    status: text("status").notNull().default("ringing"), // ringing | active | ended | missed | failed
    relayId: text("relay_id"),
    candidateType: text("candidate_type"),
    iceState: text("ice_state").notNull().default("new"),
    connState: text("conn_state").notNull().default("new"),
    bytesSent: integer("bytes_sent").notNull().default(0),
    bytesRecv: integer("bytes_recv").notNull().default(0),
    avgRttMs: integer("avg_rtt_ms").notNull().default(0),
    avgLossPct: doublePrecision("avg_loss_pct").notNull().default(0),
    avgJitterMs: doublePrecision("avg_jitter_ms").notNull().default(0),
    peakKbps: integer("peak_kbps").notNull().default(0),
    avgFps: doublePrecision("avg_fps").notNull().default(0),
    heals: integer("heals").notNull().default(0),
    restarts: integer("restarts").notNull().default(0),
    reconnects: integer("reconnects").notNull().default(0),
    freezes: integer("freezes").notNull().default(0),
    policyLevel: text("policy_level").notNull().default("L0"),
    lastAdvice: jsonb("last_advice").$type<Record<string, unknown>>().notNull().default({}),
    relayHistory: jsonb("relay_history").$type<string[]>().notNull().default([]),
    resyncToken: text("resync_token"),
    quality: integer("quality").notNull().default(100),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endedReason: text("ended_reason"),
    blockHash: text("block_hash"),
  },
  (t) => [index("rtc_sessions_callee_idx").on(t.calleeId, t.status)],
);

export const rtcEvents = pgTable(
  "rtc_events",
  {
    id: text("id").primaryKey().$defaultFn(uid),
    callId: text("call_id").notNull(),
    userId: text("user_id"),
    type: text("type").notNull().default("stats"), // stats | ice | heal | error | switch | relay
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rtc_events_call_idx").on(t.callId, t.createdAt)],
);

export const rtcSignals = pgTable(
  "rtc_signals",
  {
    id: serial("id").primaryKey(),
    callId: text("call_id").notNull(),
    fromUserId: text("user_id"),
    toUserId: text("to_user_id"),
    kind: text("kind").notNull(), // ring | offer | answer | ice | accept | reject | hangup | restart
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rtc_signals_call_idx").on(t.callId, t.id)],
);

export const networkMeta = pgTable("network_meta", {
  id: integer("id").primaryKey().default(1),
  simulatedUsers: integer("simulated_users").notNull().default(0),
  simulatedCalls: integer("simulated_calls").notNull().default(0),
  epoch: integer("epoch").notNull().default(1),
  consensus: text("consensus").notNull().default("WebMesh BFT · v3"),
  version: text("version").notNull().default("50gram/1.0.0"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 50gram — MySQL/TiDB Cloud dialekti (production: TiDB Cloud Serverless).
 * docs/tidb-schema.sql bilan BIRE-BIR mos (jadval va ustun nomlari aynan bir xil).
 *
 * Farqlar (PostgreSQL'ga nisbatan):
 *   • serial            → int autoincrement (drizzle $returningId() orqali id olinadi)
 *   • jsonb             → json
 *   • timestamptz       → datetime(3) (UTC)
 *   • boolean           → tinyint(1) (drizzle 0/1'ni boolean'ga o'zi o'giradi)
 *   • ilike             → like (utf8mb4_unicode_ci case-insensitive)
 */
import {
  boolean,
  datetime,
  index,
  int,
  json,
  longtext,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable(
  "users",
  {
    id: int("id").autoincrement().primaryKey(),
    username: varchar("username", { length: 40 }).notNull(),
    name: varchar("name", { length: 90 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    bio: varchar("bio", { length: 180 }).default("").notNull(),
    emoji: varchar("emoji", { length: 8 }).default("🙂").notNull(),
    avatarColor: varchar("avatar_color", { length: 16 }).default("#3b82f6").notNull(),
    avatarUrl: text("avatar_url"),
    verified: boolean("verified").default(false).notNull(),
    lastSeenAt: datetime("last_seen_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
    createdAt: datetime("created_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  },
  (table) => [uniqueIndex("users_username_uq").on(table.username)],
);

export const userSettings = mysqlTable("user_settings", {
  userId: int("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  theme: varchar("theme", { length: 16 }).default("dark").notNull(),
  accent: varchar("accent", { length: 24 }).default("moviy").notNull(),
  wallpaper: varchar("wallpaper", { length: 32 }).default("tungi").notNull(),
  fontSize: int("font_size").default(15).notNull(),
  density: varchar("density", { length: 16 }).default("qulay").notNull(),
  bubbleRadius: int("bubble_radius").default(18).notNull(),
  animations: boolean("animations").default(true).notNull(),
  compactSidebar: boolean("compact_sidebar").default(false).notNull(),
  sounds: boolean("sounds").default(true).notNull(),
  notifyMessages: boolean("notify_messages").default(true).notNull(),
  notifyCalls: boolean("notify_calls").default(true).notNull(),
  notifyLive: boolean("notify_live").default(true).notNull(),
  readReceipts: boolean("read_receipts").default(true).notNull(),
  showLastSeen: varchar("show_last_seen", { length: 24 }).default("hamma").notNull(),
  whoCanCall: varchar("who_can_call", { length: 24 }).default("hamma").notNull(),
  whoCanMessage: varchar("who_can_message", { length: 24 }).default("hamma").notNull(),
  autoDownload: boolean("auto_download").default(true).notNull(),
  saveToGallery: boolean("save_to_gallery").default(false).notNull(),
  twoStep: boolean("two_step").default(false).notNull(),
  translations: boolean("translations").default(true).notNull(),
  streamQuality: varchar("stream_quality", { length: 16 }).default("1080p").notNull(),
  streamNotify: boolean("stream_notify").default(true).notNull(),
  streamRecord: boolean("stream_record").default(false).notNull(),
  language: varchar("language", { length: 8 }).default("uz").notNull(),
  updatedAt: datetime("updated_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
});

export const chats = mysqlTable(
  "chats",
  {
    id: int("id").autoincrement().primaryKey(),
    kind: varchar("kind", { length: 16 }).notNull(), // dm | guruh | kanal | saqlangan | xizmat
    title: varchar("title", { length: 140 }).notNull(),
    username: varchar("username", { length: 48 }),
    description: text("description").default("").notNull(),
    emoji: varchar("emoji", { length: 8 }).default("💬").notNull(),
    avatarColor: varchar("avatar_color", { length: 16 }).default("#3b82f6").notNull(),
    avatarUrl: text("avatar_url"),
    coverUrl: text("cover_url"),
    ownerId: int("owner_id").references(() => users.id, { onDelete: "set null" }),
    folder: varchar("folder", { length: 24 }).default("asosiy").notNull(),
    verified: boolean("verified").default(false).notNull(),
    isLive: boolean("is_live").default(false).notNull(),
    liveTitle: varchar("live_title", { length: 160 }),
    createdAt: datetime("created_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  },
  (table) => [index("chats_kind_idx").on(table.kind)],
);

export const chatMembers = mysqlTable(
  "chat_members",
  {
    id: int("id").autoincrement().primaryKey(),
    chatId: int("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    userId: int("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 16 }).default("azo").notNull(), // egasi | admin | azo
    pinned: boolean("pinned").default(false).notNull(),
    muted: boolean("muted").default(false).notNull(),
    archived: boolean("archived").default(false).notNull(),
    lastReadAt: datetime("last_read_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
    joinedAt: datetime("joined_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  },
  (table) => [
    uniqueIndex("chat_members_uq").on(table.chatId, table.userId),
    index("chat_members_user_idx").on(table.userId),
  ],
);

export const messages = mysqlTable(
  "messages",
  {
    id: int("id").autoincrement().primaryKey(),
    chatId: int("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    senderId: int("sender_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").default("").notNull(),
    kind: varchar("kind", { length: 16 }).default("matn").notNull(), // matn | rasm | fayl | ovoz | kvitansiya | tizim | sorovnoma
    mediaUrl: longtext("media_url"),
    fileName: varchar("file_name", { length: 160 }),
    fileSize: varchar("file_size", { length: 40 }),
    meta: json("meta").$type<Record<string, string | number | boolean> | null>(),
    replyToId: int("reply_to_id"),
    forwardedFrom: varchar("forwarded_from", { length: 140 }),
    editedAt: datetime("edited_at", { fsp: 3 }),
    deleted: boolean("deleted").default(false).notNull(),
    createdAt: datetime("created_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  },
  (table) => [
    index("messages_chat_created_idx").on(table.chatId, table.createdAt),
    // Inkremental polling/sync asosiy indeksi: chat bo'yicha id kursori
    index("messages_chat_id_idx").on(table.chatId, table.id),
  ],
);

export const reactions = mysqlTable(
  "reactions",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: int("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: varchar("emoji", { length: 8 }).notNull(),
    createdAt: datetime("created_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  },
  (table) => [uniqueIndex("reactions_uq").on(table.messageId, table.userId, table.emoji)],
);

export const calls = mysqlTable("calls", {
  id: int("id").autoincrement().primaryKey(),
  chatId: int("chat_id")
    .notNull()
    .references(() => chats.id, { onDelete: "cascade" }),
  initiatorId: int("initiator_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 12 }).default("video").notNull(), // video | ovoz
  status: varchar("status", { length: 16 }).default("jiringlamoqda").notNull(), // jiringlamoqda | davom | tugadi | rad | o_tkazildi
  duration: int("duration").default(0).notNull(),
  startedAt: datetime("started_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  answeredAt: datetime("answered_at", { fsp: 3 }),
  endedAt: datetime("ended_at", { fsp: 3 }),
});

export const callParticipants = mysqlTable(
  "call_participants",
  {
    id: int("id").autoincrement().primaryKey(),
    callId: int("call_id")
      .notNull()
      .references(() => calls.id, { onDelete: "cascade" }),
    userId: int("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 16 }).default("taklif").notNull(), // taklif | qoshildi | chiqdi
    joinedAt: datetime("joined_at", { fsp: 3 }),
  },
  (table) => [uniqueIndex("call_participants_uq").on(table.callId, table.userId)],
);

export const liveStreams = mysqlTable(
  "live_streams",
  {
    id: int("id").autoincrement().primaryKey(),
    slug: varchar("slug", { length: 40 }).notNull(),
    chatId: int("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    hostId: int("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 160 }).notNull(),
    description: text("description").default("").notNull(),
    coverUrl: text("cover_url"),
    status: varchar("status", { length: 16 }).default("jonli").notNull(), // jonli | tugadi | reja
    quality: varchar("quality", { length: 16 }).default("1080p").notNull(),
    peakViewers: int("peak_viewers").default(0).notNull(),
    startedAt: datetime("started_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
    endedAt: datetime("ended_at", { fsp: 3 }),
  },
  (table) => [uniqueIndex("live_streams_slug_uq").on(table.slug)],
);

export const liveViewers = mysqlTable(
  "live_viewers",
  {
    id: int("id").autoincrement().primaryKey(),
    streamId: int("stream_id")
      .notNull()
      .references(() => liveStreams.id, { onDelete: "cascade" }),
    userId: int("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    joinedAt: datetime("joined_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  },
  (table) => [uniqueIndex("live_viewers_uq").on(table.streamId, table.userId)],
);

export const contacts = mysqlTable(
  "contacts",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    contactId: int("contact_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: datetime("created_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  },
  (table) => [uniqueIndex("contacts_uq").on(table.userId, table.contactId)],
);

export type User = typeof users.$inferSelect;
export type UserSettings = typeof userSettings.$inferSelect;
export type Chat = typeof chats.$inferSelect;
export type ChatMember = typeof chatMembers.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Reaction = typeof reactions.$inferSelect;
export type Call = typeof calls.$inferSelect;
export type LiveStream = typeof liveStreams.$inferSelect;

/** Seed jarayoni lock holati (HTTP drayverda get_lock ishlamaydi — sessiyalar izolyatsiya qilingan). */
export const seedState = mysqlTable("seed_state", {
  id: int("id").primaryKey(),
  status: varchar("status", { length: 16 }).default("jarayonda").notNull(), // jarayonda | mukammal
  updatedAt: datetime("updated_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
});

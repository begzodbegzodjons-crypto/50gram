/**
 * 50gram — WebRTC signalizatsiyasi jadvali (qo'ng'iroq va jonli efir uchun).
 * Signal almashinuvi: offer / answer / ICE candidate / hello — TiDB orqali
 * polling (Cloudflare bepul rejada Durable Objects yo'q, shu sababli DB signal).
 */
import { index, int, mediumtext, mysqlTable, varchar, datetime } from "drizzle-orm/mysql-core";

export const rtcSignals = mysqlTable(
  "rtc_signals",
  {
    id: int("id").autoincrement().primaryKey(),
    scope: varchar("scope", { length: 12 }).notNull(), // qongiroq | jonli
    scopeId: int("scope_id").notNull(),
    fromUserId: int("from_user_id").notNull(),
    toUserId: int("to_user_id").notNull(),
    kind: varchar("kind", { length: 12 }).notNull(), // hello | offer | answer | ice | bye
    payload: mediumtext("payload").notNull(),
    createdAt: datetime("created_at", { fsp: 3 }).$defaultFn(() => new Date()).notNull(),
  },
  (table) => [index("rtc_signals_lookup").on(table.scope, table.scopeId, table.toUserId, table.id)],
);

export type RtcSignal = typeof rtcSignals.$inferSelect;

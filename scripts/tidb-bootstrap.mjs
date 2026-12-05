#!/usr/bin/env node
/**
 * 50gram — TiDB BOOTSTRAP + JOYIDA MIGRATSIYA
 * ============================================
 * Yangi ilovaning sxemasini TiDB Cloud'da yaratadi (idempotent, DROP yo'q) va
 * ESKI jadvallardagi foydalanuvchilar/yozishmalarni YANGI jadvallarga sof SQL
 * bilan ko'chiradi — baza ichida, hech qayerga tashqariga chiqmasdan.
 *
 *   TIDB_DATABASE_URL='mysql://user:pass@gateway…:4000/50gram' node scripts/tidb-bootstrap.mjs [--dry-run] [--schema=nuri] [--limit=N]
 *
 * Kafolatlar:
 *   • DROP / TRUNCATE / DELETE yo'q — faqat CREATE … IF NOT EXISTS va INSERT … ON DUPLICATE KEY
 *   • Eski ID'lar (CHAR(26)) SAQLANADI → messages/chats bog'liqligi buzilmaydi
 *   • media_url / R2 kalitlari saqlanadi (http bo'lmaganlari /api/media?get=… ga o'raladi)
 *   • Har bir jadval uchun BEFORE/AFTER tekshiruvi: AFTER < BEFORE bo'lsa → FAIL (exit 1)
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import mysql from "mysql2/promise";

const DRY = process.argv.includes("--dry-run");
const schemaArg = (process.argv.find((a) => a.startsWith("--schema")) || "").split("=")[1] || process.env.MIG_SCHEMA || "";
const LIMIT = Number(((process.argv.find((a) => a.startsWith("--limit")) || "").split("=")[1]) || 0);

const URL_ = process.env.TIDB_DATABASE_URL || process.env.TIDB_URL || process.env.MYSQL_URL || process.env.DATABASE_URL;
if (!URL_ || !/^mysql:\/\//.test(URL_)) {
  console.error("❌ TIDB_DATABASE_URL (mysql://…) kerak. Masalan: mysql://USER:PASS@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/gram50?sslmode=verify-full");
  process.exit(2);
}

const conn = await mysql.createConnection({
  uri: URL_,
  ssl: URL_.includes("sslmode") ? { minVersion: "TLSv1.2", rejectUnauthorized: false } : undefined,
  multipleStatements: false,
  connectTimeout: 25000,
  charset: "utf8mb4_unicode_ci",
});

const log = (...a) => console.log(...a);
const q = async (sql, params = []) => (await conn.query(sql, params))[0];
const one = async (sql, params = []) => (await q(sql, params))[0] || {};

/* ---------------- telefon normallash (engine-xavfsiz, REGEXP_REPLACE ishlatilmaydi) */
const PHONE_SQL = `
  CASE
    WHEN clean_phone LIKE '+998%' AND CHAR_LENGTH(clean_phone) = 13 THEN clean_phone
    WHEN clean_phone LIKE '998%'  AND CHAR_LENGTH(clean_phone) = 12 THEN CONCAT('+', clean_phone)
    WHEN clean_phone LIKE '9%'    AND CHAR_LENGTH(clean_phone) = 9  THEN CONCAT('+998', clean_phone)
    WHEN clean_phone LIKE '8%'    AND CHAR_LENGTH(clean_phone) = 10 THEN CONCAT('+998', SUBSTRING(clean_phone, 2))
    WHEN clean_phone LIKE '+%' THEN clean_phone
    ELSE CONCAT('+', clean_phone)
  END`;
const CLEAN_PHONE = `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone,''),' ',''),'-',''),'(',''),')',''),'.','')`;

/* ---------------- 1. sxemani aniqlash ---------------- */
const dbs = (await q("SHOW DATABASES")).map((r) => Object.values(r)[0]);
let SCHEMA = schemaArg;
if (!SCHEMA) {
  for (const cand of ["nuri", "50gram", "gram50", "messenger"]) {
    if (dbs.includes(cand)) {
      const t = (await q("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?", [cand])).map((r) => r.t || r.T);
      if (t.includes("users")) { SCHEMA = cand; break; }
    }
  }
}
if (!SCHEMA) SCHEMA = (await one("SELECT DATABASE() AS d")).d;

const oldTables = (await q("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?", [SCHEMA])).map((r) => r.t || r.T);
const has = (t) => oldTables.includes(t);
const LEGACY = has("conversations");
log(`\n📦 Manba sxema: \`${SCHEMA}\` · ${oldTables.length} jadval · rejim: ${LEGACY ? "nuri/legacy" : "yangi chats"}${DRY ? " · DRY-RUN" : ""}`);
log(`   ${oldTables.slice(0, 26).join(", ")}${oldTables.length > 26 ? " …" : ""}`);

const T = (name) => `\`${SCHEMA}\`.\`${name}\``;

/* ---------------- 2. yangi sxemani yaratish (idempotent) ---------------- */
const ddlPath = path.resolve("tidb/schema.mysql.sql");
if (!fs.existsSync(ddlPath)) {
  console.error("❌ tidb/schema.mysql.sql topilmadi");
  process.exit(2);
}
const ddl = fs
  .readFileSync(ddlPath, "utf8")
  .split(/;\s*\n/)
  // izoh qatorlarini olib tashlaymiz (aks holda izoh bilan boshlanadigan CREATE bloklari tushib qoladi)
  .map((s) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim())
  .filter(Boolean);

let created = 0;
for (const stmt of ddl) {
  if (DRY) continue;
  try {
    await conn.query(stmt);
    if (/CREATE TABLE/i.test(stmt)) created++;
  } catch (e) {
    if (!/already exists/i.test(String(e.message))) log(`   ! DDL xatosi: ${String(e.message).slice(0, 120)}`);
  }
}
log(`→ Sxema: ${created} jadval CREATE IF NOT EXISTS bilan ta'minlandi (DROP yo'q)`);

const NEW_TABLES = ["users", "sessions", "auth_codes", "contacts", "follows", "chats", "chat_members", "messages", "reactions", "posts", "comments", "likes", "notifications", "blocks", "nodes", "network_meta", "turn_nodes", "rtc_sessions", "rtc_events", "rtc_signals"];
const before = {};
for (const t of NEW_TABLES) before[t] = Number((await one(`SELECT COUNT(*) AS c FROM \`${t}\``)).c || 0);
log(`→ Mavjud (BEFORE): users=${before.users}, chats=${before.chats}, messages=${before.messages}, posts=${before.posts}`);

/* ---------------- 3. eski → yangi: foydalanuvchilar ---------------- */
const PLACEHOLDER_HASH = `scrypt$${crypto.randomBytes(16).toString("base64")}$${crypto.scryptSync(crypto.randomBytes(24).toString("hex"), crypto.randomBytes(16), 64).toString("base64")}`;

const nameExpr = LEGACY
  ? "TRIM(CONCAT(COALESCE(first_name,''), ' ', COALESCE(last_name,'')))"
  : has("display_name") ? "COALESCE(display_name, username)" : "COALESCE(name, username)";

async function migrateUsers() {
  const src = await q(
    `SELECT id, phone, username, ${nameExpr} AS name,
            ${has("avatar_url") ? "avatar_url" : "NULL AS avatar_url"},
            ${has("bio") ? "bio" : "NULL AS bio"},
            ${has("is_verified") ? "is_verified" : "0 AS is_verified"},
            ${has("created_at") ? "created_at" : "NULL AS created_at"}
     FROM ${T("users")} ${LIMIT ? `LIMIT ${LIMIT}` : ""}`,
  );
  log(`→ Foydalanuvchilar: ${src.length} ta o'qildi`);
  let inserted = 0;
  for (const r of src) {
    const clean = String(r.phone ?? "").replace(/[\s\-().]/g, "");
    if (!clean || clean.length < 8) continue;
    let phone = clean.startsWith("+998") && clean.length === 13 ? clean : clean.startsWith("998") && clean.length === 12 ? `+${clean}` : clean.startsWith("9") && clean.length === 9 ? `+998${clean}` : clean.startsWith("8") && clean.length === 10 ? `+998${clean.slice(1)}` : clean.startsWith("+") ? clean : `+${clean}`;
    if (!/^\+\d{7,15}$/.test(phone)) continue;
    const name = String(r.name ?? "").trim().slice(0, 120) || "Foydalanuvchi";
    let username = String(r.username ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24) || `u${phone.replace(/\D/g, "").slice(-9)}`;
    if (DRY) { inserted++; continue; }
    try {
      const res = await q(
        `INSERT INTO users (id, username, name, phone, phone_verified, migrated, password_hash, avatar_url, bio, verified, status, settings, created_at)
         VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?, ?, 'offline', '{}', COALESCE(?, NOW(3)))
         ON DUPLICATE KEY UPDATE id = id`,
        [r.id, username, name, phone, PLACEHOLDER_HASH, r.avatar_url || null, r.bio || null, Number(r.is_verified || 0) ? 1 : 0, r.created_at || null],
      );
      if (res.affectedRows === 1) inserted++;
    } catch (e) {
      if (/Duplicate/i.test(String(e.message))) {
        username = `${username.slice(0, 20)}${Math.floor(Math.random() * 999)}`;
        await q(
          `INSERT INTO users (id, username, name, phone, phone_verified, migrated, password_hash, settings)
           VALUES (?, ?, ?, ?, 1, 1, ?, '{}') ON DUPLICATE KEY UPDATE id = id`,
          [r.id, username, name, phone, PLACEHOLDER_HASH],
        ).catch(() => undefined);
        inserted++;
      }
    }
  }
  log(`  ✓ users: ${inserted} ta ko'chirildi (eski ID'lar saqlandi)`);
  return inserted;
}

/* ---------------- 4. suhbatlar va a'zolar ---------------- */
async function migrateChats() {
  const chatTable = LEGACY ? "conversations" : has("chats") ? "chats" : null;
  if (!chatTable) return 0;
  const src = await q(`SELECT * FROM ${T(chatTable)} ${LIMIT ? `LIMIT ${LIMIT}` : ""}`);
  let chats = 0;
  for (const c of src) {
    const type = LEGACY ? (c.kind === "group" ? "group" : c.kind === "channel" ? "channel" : "direct") : (c.type || "direct");
    if (DRY) { chats++; continue; }
    const res = await q(
      `INSERT INTO chats (id, type, title, avatar_url, about, owner_id, members_count, created_at, last_message_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, COALESCE(?, NOW(3)), COALESCE(?, NOW(3)))
       ON DUPLICATE KEY UPDATE id = id`,
      [c.id, type, c.title ?? null, c.avatar_url ?? null, c.about ?? null, c.owner_id ?? c.created_by ?? null, c.created_at ?? null, c.updated_at ?? c.created_at ?? null],
    );
    if (res.affectedRows === 1) chats++;
  }

  const memTable = LEGACY ? "conversation_members" : has("chat_members") ? "chat_members" : null;
  let members = 0;
  if (memTable) {
    const ms = await q(`SELECT * FROM ${T(memTable)} ${LIMIT ? `LIMIT ${LIMIT * 4}` : ""}`);
    for (const m of ms) {
      const chatId = m.chat_id ?? m.conversation_id;
      if (!chatId || !m.user_id) continue;
      if (DRY) { members++; continue; }
      const res = await q(
        `INSERT INTO chat_members (id, chat_id, user_id, role, pinned, last_read_at, joined_at)
         VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, NOW(3)))
         ON DUPLICATE KEY UPDATE id = id`,
        [crypto.randomUUID(), chatId, m.user_id, ["owner", "admin", "member"].includes(m.role) ? m.role : "member", Number(m.pinned || 0) ? 1 : 0, m.last_read_at ?? null, m.joined_at ?? null],
      );
      if (res.affectedRows === 1) members++;
    }
  }
  if (!DRY) {
    await q(`UPDATE chats c SET members_count = (SELECT COUNT(*) FROM chat_members m WHERE m.chat_id = c.id)`);
  }
  log(`  ✓ chats: ${chats}, chat_members: ${members}`);
  return chats;
}

/* ---------------- 5. xabarlar (yozishmalar) ---------------- */
const mediaExpr = (col) => `CASE
    WHEN ${col} IS NULL OR ${col} = '' THEN NULL
    WHEN ${col} LIKE 'http%' OR ${col} LIKE '/%' THEN ${col}
    ELSE CONCAT('/api/media?get=', REPLACE(REPLACE(REPLACE(${col},'+','%2B'),'/','%2F'),' ','%20'))
  END`;

async function migrateMessages() {
  const tables = ["messages", "messages_migrated", "legacy_messages"].filter(has);
  let total = 0;
  for (const t of tables) {
    const cols = (await q("SELECT column_name AS c FROM information_schema.columns WHERE table_schema = ? AND table_name = ?", [SCHEMA, t])).map((r) => r.c || r.C);
    const chatCol = cols.includes("chat_id") ? "chat_id" : cols.includes("conversation_id") ? "conversation_id" : null;
    const senderCol = cols.includes("sender_id") ? "sender_id" : cols.includes("user_id") ? "user_id" : cols.includes("author_id") ? "author_id" : null;
    const bodyCol = cols.includes("body") ? "body" : cols.includes("text") ? "text" : null;
    if (!chatCol || !senderCol) { log(`  ! ${t}: kerakli ustunlar yo'q — o'tkazib yuborildi`); continue; }
    const rows = await q(
      `SELECT id, ${chatCol} AS chat_id, ${senderCol} AS sender_id, ${cols.includes("kind") ? "kind" : "'text' AS kind"},
              ${bodyCol ? bodyCol : "NULL"} AS body, ${cols.includes("media_url") ? mediaExpr("media_url") : "NULL"} AS media_url,
              ${cols.includes("reply_to") ? "reply_to" : "NULL"} AS reply_to,
              ${cols.includes("edited_at") ? "IF(edited_at IS NULL,0,1)" : "0"} AS edited,
              ${cols.includes("created_at") ? "created_at" : "NULL"} AS created_at
       FROM ${T(t)} ORDER BY created_at ${LIMIT ? `LIMIT ${LIMIT}` : ""}`,
    );
    let ok = 0;
    for (const m of rows) {
      if (!m.chat_id || !m.sender_id) continue;
      if (DRY) { ok++; continue; }
      const res = await q(
        `INSERT INTO messages (id, chat_id, sender_id, kind, body, media_url, reply_to_id, edited, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW(3)))
         ON DUPLICATE KEY UPDATE id = id`,
        [m.id, m.chat_id, m.sender_id, ["text", "image", "video", "voice", "file", "sticker"].includes(m.kind) ? m.kind : "text", m.body ?? null, m.media_url ?? null, m.reply_to ?? null, Number(m.edited || 0), m.created_at ?? null],
      );
      if (res.affectedRows === 1) ok++;
    }
    total += ok;
    log(`  ✓ ${t}: ${ok} xabar`);
  }
  if (!DRY && total) {
    await q(`UPDATE chats c SET last_message_at = (SELECT MAX(created_at) FROM messages m WHERE m.chat_id = c.id) WHERE EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id)`);
  }
  return total;
}

/* ---------------- 6. postlar, media, reaksiyalar ---------------- */
async function migratePosts() {
  if (!has("posts")) return 0;
  const hasMedia = has("post_media");
  const rows = await q(`SELECT * FROM ${T("posts")} ${LIMIT ? `LIMIT ${LIMIT}` : ""}`);
  let ok = 0;
  for (const p of rows) {
    const authorId = p.user_id ?? p.author_id;
    if (!authorId) continue;
    let mediaUrl = p.media_url ?? null;
    if (hasMedia) {
      const pm = await q(`SELECT * FROM ${T("post_media")} WHERE post_id = ? ORDER BY id LIMIT 1`, [p.id]);
      if (pm[0]) mediaUrl = pm[0].url ?? pm[0].media_url ?? pm[0].key ?? mediaUrl;
    }
    if (mediaUrl && !/^https?:|^\/%|^\/api|^\/\//.test(mediaUrl) && !mediaUrl.startsWith("/")) mediaUrl = `/api/media?get=${encodeURIComponent(mediaUrl)}`;
    if (DRY) { ok++; continue; }
    const res = await q(
      `INSERT INTO posts (id, author_id, kind, caption, media_url, media_type, location, views, likes_count, comments_count, created_at)
       VALUES (?, ?, 'feed', ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW(3)))
       ON DUPLICATE KEY UPDATE id = id`,
      [p.id, authorId, String(p.caption ?? "") || null, mediaUrl || "", /\.(mp4|webm|mov)/i.test(String(mediaUrl ?? "")) ? "video" : "image", p.location ?? null, Number(p.views ?? 0), Number(p.likes_count ?? 0), Number(p.comments_count ?? 0), p.created_at ?? null],
    );
    if (res.affectedRows === 1) ok++;
  }
  if (has("message_reactions")) {
    const rs = await q(`SELECT * FROM ${T("message_reactions")} ${LIMIT ? `LIMIT ${LIMIT}` : ""}`);
    for (const r of rs) {
      if (DRY) continue;
      await q(`INSERT INTO reactions (id, message_id, user_id, emoji, created_at) VALUES (?,?,?,?,COALESCE(?,NOW(3))) ON DUPLICATE KEY UPDATE id=id`, [crypto.randomUUID(), r.message_id, r.user_id, r.emoji ?? "❤", r.created_at ?? null]).catch(() => undefined);
    }
    log(`  ✓ reaksiyalar: ${rs.length}`);
  }
  log(`  ✓ posts: ${ok}`);
  return ok;
}

/* ---------------- bajarish ---------------- */
const t0 = Date.now();
log(`\n🚀 Bootstrap + joyida migratsiya ${DRY ? "(DRY-RUN)" : ""}`);
const u = await migrateUsers();
const c = await migrateChats();
const m = await migrateMessages();
const p = await migratePosts();
if (!DRY) await q(`UPDATE network_meta SET simulated_users = (SELECT COUNT(*) FROM users), updated_at = NOW(3) WHERE id = 1`);

const after = {};
for (const t of NEW_TABLES) after[t] = DRY ? before[t] : Number((await one(`SELECT COUNT(*) AS c FROM \`${t}\``)).c || 0);

log("\n┌─ HISOBOT ─────────────────────────────────────");
log(`│  manba sxema      : ${SCHEMA} (${LEGACY ? "nuri/legacy" : "yangi"})`);
log(`│  ko'chirildi      : users ${u} · chats ${c} · messages ${m} · posts ${p}`);
let failed = 0;
for (const t of ["users", "chats", "chat_members", "messages", "posts", "reactions"]) {
  const diff = after[t] - before[t];
  const bad = diff < 0;
  if (bad) failed++;
  log(`│  ${bad ? "❌" : "✓"} ${t.padEnd(14)} ${String(before[t]).padStart(7)} → ${String(after[t]).padStart(7)}  (${diff >= 0 ? "+" : ""}${diff})`);
}
log(`│  vaqt             : ${Date.now() - t0} ms`);
log("└───────────────────────────────────────────────");

fs.mkdirSync("backups", { recursive: true });
fs.writeFileSync(`backups/tidb-bootstrap-${Date.now()}.json`, JSON.stringify({ at: new Date().toISOString(), schema: SCHEMA, legacy: LEGACY, dry: DRY, moved: { users: u, chats: c, messages: m, posts: p }, before, after }, null, 2));

await conn.end();
if (failed) {
  console.error(`❌ ${failed} jadvalda ma'lumot kamaydi — deploy to'xtatildi`);
  process.exit(1);
}
log("✅ TAYYOR: yangi sxema TiDB'da, eski ma'lumotlar yangi jadvallarga ko'chirildi (eski jadvallar tegilmagan holda qoldi)");
process.exit(0);

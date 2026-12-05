#!/usr/bin/env node
/**
 * 50gram — TiDB Cloud (MySQL) → PostgreSQL migratori
 * ====================================================
 * Eski dasturdagi foydalanuvchilar, suhbatlar va Yozishmalarni YANGI ilovaning
 * Postgres bazasiga ko'chiradi. Eski TiDB bazasiga HECH NARSa YozILMAYDI (read-only).
 *
 * Qo'llab-quvvatlanadigan eski sxemalar (avtomatik aniqlanadi):
 *   A) nuri.*        : users(first_name,last_name,username,phone), conversations,
 *                      conversation_members, messages, posts
 *   B) root (yangi)  : users(display_name), chats, chat_members, messages,
 *                      message_reactions, posts, post_media
 *
 * Ishlatish:
 *   TIDB_DATABASE_URL='mysql://user:pass@gateway01...:4000/50gram' \
 *   DATABASE_URL='postgresql://...' node scripts/import-tidb.mjs [--dry-run] [--limit N] [--schema nuri]
 *
 * Kafolatlar:
 *   - TiDB'da faqat SELECT (sessiya READ ONLY)
 *   - Postgres'da ON CONFLICT DO NOTHING → takroriy ishga tushirish xavfsiz
 *   - media_url / R2 kalitlari O'ZGARMAYDI (havolalar joyida qoladi)
 *   - telefonlar +998 formatiga normallashadi (eski qoida bilan bir xil)
 */
import crypto from "node:crypto";
import fs from "node:fs";
import mysql from "mysql2/promise";
import pg from "pg";

const DRY = process.argv.includes("--dry-run");
const limitArg = Number((process.argv.find((a) => a.startsWith("--limit")) || "").split("=")[1] ?? process.env.MIG_LIMIT ?? 0);
const schemaArg = (process.argv.find((a) => a.startsWith("--schema")) || "").split("=")[1] || process.env.MIG_SCHEMA || "";

const TIDB_URL = process.env.TIDB_DATABASE_URL || process.env.TIDB_URL || process.env.TIDB_DSN;
const TARGET = process.env.DATABASE_URL;
if (!TIDB_URL) {
  console.error("❌ TIDB_DATABASE_URL (mysql://…) o'rnatilmagan — eski baza manbasi kerak.");
  process.exit(2);
}
if (!TARGET) {
  console.error("❌ DATABASE_URL (postgresql://…) o'rnatilmagan — yangi baza manzili kerak.");
  process.exit(2);
}

const uid = () => crypto.randomUUID();
/** Eski R2 kalitlari (avatar/…, chat/…) saqlanadi, lekin yangi ilova orqali ochiladi. */
function toMediaUrl(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("/")) return s;
  return `/api/media?get=${encodeURIComponent(s)}`;
}
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const sharedPasswordHash = `scrypt$${crypto.randomBytes(16).toString("base64")}$${crypto.scryptSync(crypto.randomBytes(24).toString("hex"), crypto.randomBytes(16), 64).toString("base64")}`;

function normalizePhone(raw) {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("998")) d = `+${d}`;
  else if (d.length === 9 && d.startsWith("9")) d = `+998${d}`;
  else if (d.length === 10 && d.startsWith("8")) d = `+998${d.slice(1)}`;
  else if (!d.startsWith("+")) d = `+${d}`;
  return /^\+\d{7,15}$/.test(d) ? d : null;
}

const source = await mysql.createConnection({
  uri: TIDB_URL,
  ssl: { minVersion: "TLSv1.2", rejectUnauthorized: false },
  connectionLimit: 1,
  connectTimeout: 20000,
});
await source.query("SET SESSION TRANSACTION READ ONLY").catch(() => undefined);
const target = new pg.Pool({ connectionString: TARGET, max: 6 });

const stats = { users: 0, usersSkipped: 0, chats: 0, members: 0, messages: 0, posts: 0, media: 0, reactions: 0, errors: 0 };

async function tables(schema) {
  const [rows] = await source.query(
    `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name`,
    [schema],
  );
  return rows.map((r) => r.t || r.T);
}

async function detectSchema() {
  if (schemaArg) return schemaArg;
  const [dbs] = await source.query("SHOW DATABASES");
  const names = dbs.map((r) => Object.values(r)[0]);
  for (const cand of ["nuri", "50gram", "gram50", "messenger"]) {
    if (names.includes(cand)) {
      const t = await tables(cand);
      if (t.includes("users")) return cand;
    }
  }
  for (const n of names) {
    if (["information_schema", "mysql", "performance_schema", "sys", "test"].includes(n)) continue;
    const t = await tables(n);
    if (t.includes("users") && (t.includes("messages") || t.includes("conversations"))) return n;
  }
  throw new Error("users/messages jadvali bo'lgan sxema topilmadi");
}

const SCHEMA = await detectSchema();
const TABLES = await tables(SCHEMA);
console.log(`\n📦 Manba: TiDB sxemasi "${SCHEMA}" · ${TABLES.length} jadval`);
console.log(`   jadvallar: ${TABLES.slice(0, 24).join(", ")}${TABLES.length > 24 ? " …" : ""}`);
const has = (t) => TABLES.includes(t);
const legacy = has("conversations"); // nuri sxemasi
console.log(`   rejim: ${legacy ? "A) nuri.* (eski)" : "B) yangi chats/messages"}${DRY ? " · DRY-RUN" : ""}`);

async function select(sql, params = []) {
  const [rows] = await source.query(sql, params);
  return rows;
}

/* ---------------- 1. Foydalanuvchilar ---------------- */
async function migrateUsers() {
  const cols = legacy
    ? "id, phone, username, first_name, last_name, created_at"
    : "id, phone, username, display_name, avatar_url, bio, is_verified, created_at";
  const rows = await select(`SELECT ${cols} FROM \`${SCHEMA}\`.users ${limitArg ? `LIMIT ${limitArg}` : ""}`);
  console.log(`→ Foydalanuvchilar: ${rows.length} ta o'qildi`);
  let done = 0;
  for (const r of rows) {
    const phone = normalizePhone(r.phone);
    const name = legacy ? `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() : (r.display_name ?? "").trim();
    if (!phone || name.length < 2) { stats.usersSkipped++; continue; }
    const username = String(r.username ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "") || `u${phone.replace(/\D/g, "").slice(-9)}`;
    if (DRY) { stats.users++; continue; }
    try {
      const res = await target.query(
        `INSERT INTO users (id, username, name, phone, phone_verified, migrated, password_hash, avatar_url, bio, verified, status, settings, created_at)
         VALUES ($1,$2,$3,$4,true,true,$5,$6,$7,$8,'offline','{}'::jsonb, coalesce($9, now()))
         ON CONFLICT (phone) DO NOTHING`,
        [uid(), username, name, phone, sharedPasswordHash, r.avatar_url ?? null, r.bio ?? null, Boolean(r.is_verified), r.created_at ? new Date(r.created_at) : null],
      );
      if (res.rowCount) done++; else stats.usersSkipped++;
    } catch (e) {
      if (String(e.message).includes("username")) {
        await target.query(
          `INSERT INTO users (id, username, name, phone, phone_verified, migrated, password_hash, settings)
           VALUES ($1,$2,$3,$4,true,true,$5,'{}'::jsonb) ON CONFLICT (phone) DO NOTHING`,
          [uid(), `${username}${Math.floor(Math.random() * 999)}`, name, phone, sharedPasswordHash],
        ).catch(() => stats.errors++);
        done++;
      } else stats.errors++;
    }
  }
  stats.users = done || stats.users;
  console.log(`  ✓ ${stats.users} foydalanuvchi ko'chirildi (${stats.usersSkipped} o'tkazib yuborildi)`);
}

/* ---------------- 2. Suhbatlar va a'zolar ---------------- */
async function phoneToId() {
  const rows = await target.query(`SELECT phone, id FROM users WHERE phone IS NOT NULL`);
  return new Map(rows.rows.map((r) => [r.phone, r.id]));
}
async function legacyIdToPhone(map) {
  const rows = legacy
    ? await select(`SELECT id, phone FROM \`${SCHEMA}\`.users`)
    : await select(`SELECT id, phone FROM \`${SCHEMA}\`.users`);
  for (const r of rows) map.set(r.id, normalizePhone(r.phone));
  return map;
}

async function migrateChats(byPhone) {
  const idToPhone = await legacyIdToPhone(new Map());
  const resolve = (legacyUserId) => byPhone.get(idToPhone.get(legacyUserId));

  let chats = [];
  if (legacy) {
    chats = await select(`SELECT id, kind, title, created_at FROM \`${SCHEMA}\`.conversations ${limitArg ? `LIMIT ${limitArg}` : ""}`).catch(() => []);
    if (!chats.length) chats = await select(`SELECT id, title, created_at FROM \`${SCHEMA}\`.conversations`);
  } else if (has("chats")) {
    chats = await select(`SELECT id, type, title, avatar_url, owner_id, created_at FROM \`${SCHEMA}\`.chats ${limitArg ? `LIMIT ${limitArg}` : ""}`);
  }
  console.log(`→ Suhbatlar: ${chats.length} ta`);

  for (const c of chats) {
    const type = legacy ? (c.kind === "group" ? "group" : c.kind === "channel" ? "channel" : "direct") : (c.type || "direct");
    if (DRY) { stats.chats++; continue; }
    const res = await target.query(
      `INSERT INTO chats (id, type, title, avatar_url, owner_id, members_count, created_at, last_message_at)
       VALUES ($1,$2,$3,$4,$5,1,coalesce($6, now()), coalesce($6, now())) ON CONFLICT (id) DO NOTHING`,
      [c.id, type, c.title ?? null, c.avatar_url ?? null, resolve(c.owner_id) ?? null, c.created_at ? new Date(c.created_at) : null],
    );
    if (res.rowCount) stats.chats++;
  }

  const memberTable = legacy ? "conversation_members" : "chat_members";
  if (has(memberTable)) {
    const members = await select(`SELECT * FROM \`${SCHEMA}\`.${memberTable} ${limitArg ? `LIMIT ${limitArg * 4}` : ""}`);
    console.log(`→ A'zolar: ${members.length} ta`);
    for (const m of members) {
      const chatId = m.chat_id ?? m.conversation_id;
      const userId = resolve(m.user_id);
      if (!chatId || !userId) continue;
      if (DRY) { stats.members++; continue; }
      const res = await target.query(
        `INSERT INTO chat_members (id, chat_id, user_id, role, pinned, last_read_at, joined_at)
         VALUES ($1,$2,$3,$4,$5,$6, coalesce($7, now())) ON CONFLICT (chat_id, user_id) DO NOTHING`,
        [uid(), chatId, userId, m.role === "owner" ? "owner" : m.role === "admin" ? "admin" : "member", Boolean(m.pinned), m.last_read_at ? new Date(m.last_read_at) : null, m.joined_at ? new Date(m.joined_at) : null],
      );
      if (res.rowCount) stats.members++;
    }
    if (!DRY) await target.query(`UPDATE chats c SET members_count = (SELECT count(*)::int FROM chat_members m WHERE m.chat_id = c.id)`);
    console.log(`  ✓ ${stats.chats} suhbat, ${stats.members} a'zo`);
  }
  return { idToPhone, resolve };
}

/* ---------------- 3. Xabarlar (yozishmalar) ---------------- */
async function migrateMessages(resolve) {
  const legacyTables = ["messages", "messages_migrated", "legacy_messages"];
  for (const t of legacyTables) {
    if (!has(t)) continue;
    const rows = await select(
      `SELECT * FROM \`${SCHEMA}\`.${t} ORDER BY created_at ${limitArg ? `LIMIT ${limitArg}` : ""}`,
    );
    console.log(`→ Xabarlar (${t}): ${rows.length} ta`);
    let ok = 0;
    for (const m of rows) {
      const chatId = m.chat_id ?? m.conversation_id;
      const senderId = resolve(m.sender_id ?? m.user_id ?? m.author_id);
      if (!chatId || !senderId) { stats.errors++; continue; }
      if (DRY) { ok++; continue; }
      try {
        const res = await target.query(
          `INSERT INTO messages (id, chat_id, sender_id, kind, body, media_url, reply_to_id, edited, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8, coalesce($9, now())) ON CONFLICT (id) DO NOTHING`,
          [
            m.id,
            chatId,
            senderId,
            ["text", "image", "video", "voice", "file"].includes(m.kind) ? m.kind : "text",
            String(m.body ?? m.text ?? "") || null,
            toMediaUrl(m.media_url),
            m.reply_to ?? null,
            Boolean(m.edited_at),
            m.created_at ? new Date(m.created_at) : null,
          ],
        );
        if (res.rowCount) ok++;
      } catch { stats.errors++; }
    }
    stats.messages += ok;
    console.log(`  ✓ ${t}: ${ok} xabar`);
  }

  if (has("message_reactions")) {
    const rs = await select(`SELECT * FROM \`${SCHEMA}\`.message_reactions`);
    for (const r of rs) {
      if (DRY) { stats.reactions++; continue; }
      await target
        .query(`INSERT INTO reactions (id, message_id, user_id, emoji, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [
          uid(), r.message_id, r.user_id, r.emoji, r.created_at ? new Date(r.created_at) : new Date(),
        ])
        .catch(() => stats.errors++);
      stats.reactions++;
    }
    console.log(`  ✓ ${stats.reactions} reaksiya`);
  }
}

/* ---------------- 4. Postlar va media ---------------- */
async function migratePosts(resolve) {
  if (!has("posts")) return;
  const rows = await select(`SELECT * FROM \`${SCHEMA}\`.posts ${limitArg ? `LIMIT ${limitArg}` : ""}`);
  console.log(`→ Postlar: ${rows.length} ta`);
  for (const p of rows) {
    const authorId = resolve(p.user_id ?? p.author_id);
    if (!authorId) { stats.errors++; continue; }
    let mediaUrl = toMediaUrl(p.media_url);
    if (has("post_media")) {
      const pm = await select(`SELECT * FROM \`${SCHEMA}\`.post_media WHERE post_id = ? ORDER BY id LIMIT 1`, [p.id]);
      if (pm[0]) mediaUrl = toMediaUrl(pm[0].url ?? pm[0].media_url ?? pm[0].key) ?? mediaUrl;
      stats.media += pm.length;
    }
    if (DRY) { stats.posts++; continue; }
    await target
      .query(
        `INSERT INTO posts (id, author_id, kind, caption, media_url, media_type, location, views, likes_count, comments_count, created_at)
         VALUES ($1,$2,'feed',$3,$4,$5,$6,0,0,0, coalesce($7, now())) ON CONFLICT (id) DO NOTHING`,
        [p.id, authorId, String(p.caption ?? "") || null, mediaUrl, String(mediaUrl ?? "").match(/\.(mp4|webm|mov)/i) ? "video" : "image", p.location ?? null, p.created_at ? new Date(p.created_at) : null],
      )
      .catch(() => stats.errors++);
    stats.posts++;
  }
  console.log(`  ✓ ${stats.posts} post (${stats.media} media yozuvi)`);
}

/* ---------------- bajarish ---------------- */
const t0 = Date.now();
console.log(`\n🚀 Migratsiya boshlandi ${DRY ? "(DRY-RUN — hech narsa yozilmaydi)" : ""}`);
await migrateUsers();
const byPhone = await phoneToId();
const { resolve } = await migrateChats(byPhone);
await migrateMessages(resolve);
await migratePosts(resolve);

if (!DRY) {
  await target.query(`UPDATE chats c SET last_message_at = (SELECT max(created_at) FROM messages m WHERE m.chat_id = c.id) WHERE last_message_at IS NULL`);
  await target.query(`UPDATE network_meta SET simulated_users = (SELECT count(*)::int FROM users) WHERE id = 1`).catch(() => undefined);
}

const after = await target.query(`SELECT (SELECT count(*) FROM users) u, (SELECT count(*) FROM users WHERE migrated) m, (SELECT count(*) FROM chats) c, (SELECT count(*) FROM messages) msg, (SELECT count(*) FROM posts) p`);
fs.mkdirSync("backups", { recursive: true });
fs.writeFileSync(`backups/tidb-migration-${Date.now()}.json`, JSON.stringify({ at: new Date().toISOString(), schema: SCHEMA, legacy, dry: DRY, stats, after: after.rows[0] }, null, 2));

console.log("\n┌─ MIGRATSIYA HISOBOTI ─────────────────────────");
console.log(`│  manba sxema   : ${SCHEMA} (${legacy ? "nuri/legacy" : "yangi"})`);
console.log(`│  foydalanuvchi : ${stats.users} (o'tkazib yuborildi: ${stats.usersSkipped})`);
console.log(`│  suhbat / a'zo : ${stats.chats} / ${stats.members}`);
console.log(`│  xabar         : ${stats.messages}`);
console.log(`│  post / media  : ${stats.posts} / ${stats.media}`);
console.log(`│  reaksiya      : ${stats.reactions}`);
console.log(`│  xatolar       : ${stats.errors}`);
console.log(`│  yangi baza    : ${JSON.stringify(after.rows[0])}`);
console.log(`└─ ${Date.now() - t0} ms ${DRY ? "(dry-run)" : ""}`);

await source.end();
await target.end();
process.exit(stats.errors > 100 ? 1 : 0);

#!/usr/bin/env node
/**
 * 50gram — LEGACY MIGRATOR
 * Avvalgi dasturdagi foydalanuvchilar va yozishmalarni TiDB Cloud / PostgreSQL'ga
 * ko'chiradi. Idempotent: telefon bo'yicha ON CONFLICT DO NOTHING.
 *
 * Formatlar (NDJSON yoki JSON massiv):
 *   users.ndjson     {"phone":"+998901234567","name":"Aziza Karimova","username":"aziza","city":"Toshkent","bio":"...","created_at":"2024-03-01T10:00:00Z"}
 *   messages.ndjson  {"from":"+998901234567","to":"+998917654321","text":"Salom!","created_at":"2024-05-02T12:00:00Z"}
 *
 * Ishlatish:
 *   DATABASE_URL='postgresql://...' node scripts/import-legacy.mjs --users ./dump/users.ndjson --messages ./dump/messages.ndjson
 *   ... --dry-run                (faqat hisoblaydi, yozmaydi)
 *   ... --limit 5000             (birinchi 5000 yozuv)
 */
import fs from "node:fs";
import readline from "node:readline";
import crypto from "node:crypto";
import pg from "pg";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith("--") ? a.concat([[v.slice(2), arr[i + 1] && !arr[i + 1].startsWith("--") ? arr[i + 1] : true]]) : a), []),
);
const DRY = Boolean(args["dry-run"]);
const LIMIT = Number(args.limit ?? 0);

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL o'rnatilmagan (TiDB Cloud DSN yoki lokal PostgreSQL).");
  process.exit(1);
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 8 });
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const uid = () => crypto.randomUUID();

function normalizePhone(raw) {
  let p = String(raw ?? "").replace(/[^\d+]/g, "");
  if (!p) return null;
  if (p.startsWith("8") && p.length === 10) p = `+998${p.slice(1)}`;
  if (p.startsWith("9") && p.length === 9) p = `+998${p}`;
  if (!p.startsWith("+")) p = `+${p}`;
  return /^\+\d{7,15}$/.test(p) ? p : null;
}

async function* readRecords(file) {
  if (!file || !fs.existsSync(file)) return;
  const rl = readline.createInterface({ input: fs.createReadStream(file) });
  let buffer = "";
  for await (const line of rl) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith("[") || t.endsWith("]") || t.endsWith(",")) buffer += t.replace(/,$/, "");
    else buffer = t;
    try {
      const parsed = JSON.parse(buffer.startsWith("[") ? buffer : `[${buffer}]`);
      for (const r of Array.isArray(parsed) ? parsed : [parsed]) yield r;
      buffer = "";
    } catch {
      /* ko'p qatorli JSON — keyingi qatorni kutamiz */
    }
  }
}

const stats = { users: 0, usersSkipped: 0, chats: 0, messages: 0, errors: 0 };

async function importUsers(file) {
  if (!file) return;
  console.log(`→ Foydalanuvchilar: ${file}`);
  const passwordHash = `scrypt$${crypto.randomBytes(16).toString("base64")}$${crypto.scryptSync(crypto.randomBytes(24).toString("hex"), crypto.randomBytes(16), 64).toString("base64")}`;
  for await (const r of readRecords(file)) {
    if (LIMIT && stats.users >= LIMIT) break;
    const phone = normalizePhone(r.phone ?? r.tel ?? r.msisdn);
    const name = String(r.name ?? r.full_name ?? "").trim();
    if (!phone || name.length < 2) { stats.usersSkipped++; continue; }
    const username = String(r.username ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "") || `u${phone.replace(/\D/g, "").slice(-9)}`;
    if (DRY) { stats.users++; continue; }
    try {
      const res = await pool.query(
        `INSERT INTO users (id, username, name, phone, phone_verified, migrated, email, password_hash, avatar_url, bio, city, verified, premium, status, settings, created_at)
         VALUES ($1,$2,$3,$4,true,true,$5,$6,$7,$8,$9,$10,$11,'offline','{}'::jsonb, coalesce($12, now()))
         ON CONFLICT (phone) DO NOTHING`,
        [uid(), username, name, phone, r.email ?? null, passwordHash, r.avatar ?? r.avatar_url ?? null, r.bio ?? null, r.city ?? null, Boolean(r.verified), Boolean(r.premium), r.created_at ? new Date(r.created_at) : null],
      );
      if (res.rowCount) stats.users++; else stats.usersSkipped++;
    } catch (e) {
      if (String(e.message).includes("users_username_idx")) {
        await pool.query(
          `INSERT INTO users (id, username, name, phone, phone_verified, migrated, password_hash, settings)
           VALUES ($1,$2,$3,$4,true,true,$5,'{}'::jsonb) ON CONFLICT (phone) DO NOTHING`,
          [uid(), `${username}${Math.floor(Math.random() * 999)}`, name, phone, passwordHash],
        ).catch(() => stats.errors++);
        stats.users++;
      } else stats.errors++;
    }
  }
  console.log(`  ✓ ${stats.users} foydalanuvchi (${stats.usersSkipped} o'tkazib yuborildi)`);
}

const chatCache = new Map();
async function ensureDirectChat(aId, bId) {
  const key = [aId, bId].sort().join("|");
  if (chatCache.has(key)) return chatCache.get(key);
  const found = await pool.query(
    `SELECT c.id FROM chats c
       JOIN chat_members m1 ON m1.chat_id = c.id AND m1.user_id = $1
       JOIN chat_members m2 ON m2.chat_id = c.id AND m2.user_id = $2
      WHERE c.type = 'direct' LIMIT 1`,
    [aId, bId],
  );
  if (found.rows[0]) { chatCache.set(key, found.rows[0].id); return found.rows[0].id; }
  const id = uid();
  await pool.query(`INSERT INTO chats (id, type, owner_id, members_count, created_at, last_message_at) VALUES ($1,'direct',$2,2,now(),now())`, [id, aId]);
  await pool.query(`INSERT INTO chat_members (id, chat_id, user_id, role) VALUES ($1,$2,$3,'owner'),($4,$2,$5,'member')`, [uid(), id, aId, uid(), bId]);
  stats.chats++;
  chatCache.set(key, id);
  return id;
}

async function importMessages(file) {
  if (!file) return;
  console.log(`→ Yozishmalar: ${file}`);
  let count = 0;
  for await (const r of readRecords(file)) {
    if (LIMIT && count >= LIMIT) break;
    const fromPhone = normalizePhone(r.from ?? r.sender ?? r.from_phone);
    const toPhone = normalizePhone(r.to ?? r.recipient ?? r.to_phone);
    const text = String(r.text ?? r.body ?? "").trim();
    if (!fromPhone || !toPhone) { stats.errors++; continue; }
    const u = await pool.query(`SELECT id, phone FROM users WHERE phone = ANY($1::text[])`, [[fromPhone, toPhone]]);
    const byPhone = new Map(u.rows.map((x) => [x.phone, x.id]));
    const aId = byPhone.get(fromPhone);
    const bId = byPhone.get(toPhone);
    if (!aId || !bId) { stats.errors++; continue; }
    if (DRY) { count++; continue; }
    try {
      const chatId = await ensureDirectChat(aId, bId);
      await pool.query(
        `INSERT INTO messages (id, chat_id, sender_id, kind, body, created_at) VALUES ($1,$2,$3,$4,$5,$6)`,
        [uid(), chatId, aId, r.kind ?? (text ? "text" : "system"), text || null, r.created_at ? new Date(r.created_at) : new Date()],
      );
      count++;
    } catch {
      stats.errors++;
    }
  }
  stats.messages = count;
  console.log(`  ✓ ${count} xabar, ${stats.chats} chat (${stats.errors} xato)`);
}

const t0 = Date.now();
console.log(`50gram LEGACY MIGRATOR ${DRY ? "(dry-run)" : ""}`);
await importUsers(args.users);
await importMessages(args.messages);

if (!DRY) {
  await pool.query(`UPDATE chats c SET last_message_at = (SELECT max(created_at) FROM messages m WHERE m.chat_id = c.id) WHERE last_message_at IS NULL`);
  const totals = await pool.query(`SELECT (SELECT count(*) FROM users) u, (SELECT count(*) FROM users WHERE migrated) m, (SELECT count(*) FROM chats) c, (SELECT count(*) FROM messages) msg`);
  console.log("\nBazadagi yakuniy holat:", totals.rows[0]);
}
console.log(`\nStatistika: ${JSON.stringify(stats)} · ${Date.now() - t0} ms`);
await pool.end();
process.exit(stats.errors > 50 ? 1 : 0);

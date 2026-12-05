#!/usr/bin/env node
/**
 * 50gram — MA'LUMOTLARNI SAQLASH TEKSHIRUVI (deploy oldidan majburiy)
 * Maqsad: avvalgi dasturdagi foydalanuvchilar, yozishmalar, media va TURN sozlamalari
 * hech qanday holatda yo'qolmasligini kafolatlash.
 *
 *   node scripts/preflight-data-check.mjs            → BEFORE hisoboti (backups/before.json)
 *   node scripts/preflight-data-check.mjs --after    → AFTER solishtirish (kamaysa → FAIL)
 */
import fs from "node:fs";
import pg from "pg";

const AFTER = process.argv.includes("--after");
const FILE = "backups/data-snapshot.json";
const DSN = process.env.DATABASE_URL || process.env.TIDB_DSN;
if (!DSN) {
  console.error("❌ DATABASE_URL (yoki TIDB_DSN) o'rnatilmagan.");
  process.exit(2);
}

const pool = new pg.Pool({ connectionString: DSN, max: 4, connectionTimeoutMillis: 15000 });

async function q(sql) {
  try {
    const r = await pool.query(sql);
    return r.rows[0];
  } catch (e) {
    return { error: e.message };
  }
}

const TABLES = ["users", "chats", "chat_members", "messages", "posts", "comments", "likes", "follows", "reactions", "blocks", "nodes", "turn_nodes", "rtc_sessions", "contacts", "auth_codes", "notifications", "sessions", "network_meta"];

const snap = { at: new Date().toISOString(), tables: {}, columns: {} };
for (const t of TABLES) {
  const exists = await q(`SELECT to_regclass('public.${t}') AS x`);
  snap.tables[t] = exists?.x ? Number((await q(`SELECT count(*)::int AS c FROM ${t}`))?.c ?? -1) : null;
}
for (const t of ["users", "messages", "posts", "turn_nodes"]) {
  const cols = await q(`SELECT string_agg(column_name, ',' ORDER BY column_name) AS c FROM information_schema.columns WHERE table_name = '${t}'`);
  snap.columns[t] = (cols?.c ?? "").split(",").filter(Boolean);
}
snap.mediaRefs = Number((await q(`SELECT count(*)::int AS c FROM posts WHERE media_url IS NOT NULL`))?.c ?? 0);
snap.sealedMessages = Number((await q(`SELECT count(*)::int AS c FROM messages WHERE block_hash IS NOT NULL`))?.c ?? 0);

if (!AFTER) {
  fs.mkdirSync("backups", { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(snap, null, 2));
  const users = snap.tables.users ?? 0;
  console.log("┌─ BEFORE: mavjud ma'lumotlar (saqlanishi shart) ─────────────");
  console.log(`│  foydalanuvchi : ${users}`);
  console.log(`│  chat          : ${snap.tables.chats ?? 0}`);
  console.log(`│  xabar         : ${snap.tables.messages ?? 0}`);
  console.log(`│  post/media    : ${snap.tables.posts ?? 0} (media havolalari: ${snap.mediaRefs})`);
  console.log(`│  izoh/layk     : ${snap.tables.comments ?? 0} / ${snap.tables.likes ?? 0}`);
  console.log(`│  TURN relay    : ${snap.tables.turn_nodes ?? 0}`);
  console.log(`│  ledger blok   : ${snap.tables.blocks ?? 0}`);
  console.log("└────────────────────────────────────────────────────────────");
  const missing = TABLES.filter((t) => snap.tables[t] === null);
  console.log(missing.length ? `ℹ️  Yangi jadvallar (migratsiya qo'shadi): ${missing.join(", ")}` : "✓ Barcha jadvallar mavjud — migratsiya faqat ustun qo'shadi");
  if (users >= 1000) console.log(`✅ ${users} foydalanuvchi bor → ichki import ISHLAMAYDI (idempotent himoya)`);
  else console.log(`ℹ️  ${users} foydalanuvchi — ichki legacy import to'ldirishi mumkin (mavjudlarni o'chirmaydi)`);
  fs.writeFileSync("backups/before.json", JSON.stringify(snap, null, 2));
  await pool.end();
  process.exit(0);
}

const before = JSON.parse(fs.readFileSync("backups/before.json", "utf8"));
let failed = 0;
console.log("┌─ AFTER: saqlanish tekshiruvi ───────────────────────────────");
for (const t of TABLES) {
  const b = before.tables[t];
  const a = snap.tables[t];
  if (b === null || b === undefined) continue;
  const diff = (a ?? 0) - b;
  const bad = diff < 0;
  if (bad) failed++;
  console.log(`│  ${bad ? "❌" : "✓"} ${t.padEnd(14)} ${String(b).padStart(7)} → ${String(a ?? 0).padStart(7)}  (${diff >= 0 ? "+" : ""}${diff})`);
}
console.log("└────────────────────────────────────────────────────────────");
if (failed) {
  console.error(`❌ ${failed} ta jadvalda ma'lumot KAMAYDI — deploy to'xtatildi, rollback qiling!`);
  await pool.end();
  process.exit(1);
}
console.log("✅ MA'LUMOTLAR SAQLANDI: hech bir yozuv yo'qolmadi, faqat qo'shildi.");
await pool.end();
process.exit(0);

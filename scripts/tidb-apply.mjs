#!/usr/bin/env node
/**
 * TiDB Cloud Serverless'ga DDL qo'llash (HTTP API — runner'da mysql klient kerak emas).
 *
 * Rejimlar:
 *   node scripts/tidb-apply.mjs            → jadvallarni yaratish (IF NOT EXISTS)
 *   node scripts/tidb-apply.mjs --wipe     → AVVAL barcha jadvallarni DROP, so'ng yaratish
 *
 * Muhit: TIDB_DATABASE_URL (mysql://user:pass@host:4000/dbname?ssl=true)
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const dsn = process.env.TIDB_DATABASE_URL || process.env.DATABASE_URL;

if (!dsn || dsn.startsWith("postgres")) {
  console.error("TIDB_DATABASE_URL (mysql://...) talab qilinadi");
  process.exit(1);
}

const { connect } = await import("@tidbcloud/serverless");
const client = connect({ url: dsn });

const wipe = process.argv.includes("--wipe");

// Eski jadvallar ro'yxati kerak emas: --wipe dinamik topib o'chiradi

async function exec(sql) {
  const res = await client.execute(sql);
  return res;
}

if (wipe) {
  // HTTP drayver har so'rovda alohida sessiya ochadi → SET FOREIGN_KEY_CHECKS
  // o'tmaydi. Shuning uchun jadvallar FK bog'liqlik tartibida o'chiriladi:
  // bolalar → ota-jadvallar (users eng oxirida).
  const DROP_ORDER = [
    "contacts",
    "live_viewers",
    "live_streams",
    "call_participants",
    "calls",
    "reactions",
    "messages",
    "chat_members",
    "user_settings",
    "chats",
    "users",
  ];
  const existingRows = await exec("show tables");
  const existing = Array.isArray(existingRows)
    ? existingRows.map((row) => String(Object.values(row)[0]))
    : [];
  const existingSet = new Set(existing);
  const ordered = DROP_ORDER.filter((t) => existingSet.has(t));
  const leftovers = existing.filter((t) => !DROP_ORDER.includes(t));
  console.log(`WIPE: ${existing.length} ta jadval (${ordered.length} tartibli + ${leftovers.length} qoldiq)`);
  for (const table of [...leftovers, ...ordered]) {
    try {
      await exec(`DROP TABLE IF EXISTS \`${table}\``);
      console.log("  dropped:", table);
    } catch (e) {
      console.log("  skip:", table, "-", String(e.message).slice(0, 90));
    }
  }
}

const ddl = readFileSync(join(here, "..", "docs", "tidb-schema.sql"), "utf8");
const statements = ddl
  .split(/;\s*\n/)
  .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
  .filter((s) => s.length > 0 && !s.startsWith("--"));

console.log(`${statements.length} ta DDL so'rovi bajariladi...`);
for (const statement of statements) {
  try {
    await exec(statement);
    console.log("  ok:", statement.slice(0, 60).replace(/\s+/g, " "));
  } catch (e) {
    // Idempotentlik: mavjud indeks/jadval xatolari o'tkazib yuboriladi
    const msg = String(e?.message ?? e);
    if (/already exists|duplicate key|Duplicate column|Duplicate index/i.test(msg)) {
      console.log("  skip (allaqachon mavjud):", statement.slice(0, 60).replace(/\s+/g, " "));
      continue;
    }
    throw e;
  }
}

const rows = await exec("show tables");
console.log("Jadvallar:", JSON.stringify(rows));
console.log("TiDB sxema tayyor.");

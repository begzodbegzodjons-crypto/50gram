#!/usr/bin/env node
/**
 * XAVFSIZ TiDB migratsiya — faqat IDPOTENT DDL.
 * tidb/schema.mysql.sql ichidagi CREATE TABLE IF NOT EXISTS / CREATE INDEX
 * bayonlarini ketma-ket qo'llaydi. DROP/ALTER/DELETE YO'Q — production
 * ma'lumotlari hech qachon kamaymaydi (docs/MIGRATION.md qoidasi).
 *
 * Ishlatish: TIDB_DATABASE_URL='mysql://…' node scripts/tidb-migrate-safe.mjs
 */
import { readFileSync } from "node:fs";
import { connect } from "@tidbcloud/serverless";

const url = process.env.TIDB_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
if (!url) {
  console.error("TIDB_DATABASE_URL (mysql://…) kerak");
  process.exit(1);
}
if (url.startsWith("postgres")) {
  console.error("TIDB_DATABASE_URL mysql:// bo'lishi kerak — TiDB postgres protokolini qo'llab-quvvatlamaydi");
  process.exit(1);
}

const ddlPath = new URL("../tidb/schema.mysql.sql", import.meta.url);
const raw = readFileSync(ddlPath, "utf8");

// Bayonlarni ajratish: qator oxiridagi ';' bo'yicha, -- commentlar tashqari
const statements = [];
let buf = [];
for (const line of raw.split("\n")) {
  const t = line.trim();
  if (t.startsWith("--")) continue;
  if (!t) continue;
  buf.push(line);
  if (t.endsWith(";")) {
    const stmt = buf.join("\n").trim().replace(/;$/, "").trim();
    buf = [];
    // SET NAMES — HTTP drayverda har chaqiruv alohida sessiya, no-foyda
    if (stmt && !/^SET\s/i.test(stmt)) statements.push(stmt);
  }
}
if (buf.length) {
  console.error("DIQQAT: yopilmagan bayon qoldi (" + buf.length + " qator) — fayl tuzilishini tekshiring");
  process.exit(1);
}

const conn = connect({ url });
await conn.execute("SELECT 1"); // ulanish tekshiruvi

let applied = 0;
for (const stmt of statements) {
  try {
    await conn.execute(stmt);
    applied++;
  } catch (e) {
    const msg = String(e?.message ?? e);
    // IF NOT EXISTS holatidagi mavjud jadval — normal (idempotent)
    if (/already exists/i.test(msg)) continue;
    console.error("XATO:", msg.slice(0, 200), "\n  bayon:", stmt.slice(0, 120).replace(/\n/g, " "));
    process.exit(1);
  }
}

const t = await conn.execute("SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = DATABASE()");
const count = Array.isArray(t) ? t[0]?.c : t?.rows?.[0]?.c;
console.log(`TAYYOR: ${applied}/${statements.length} DDL bayon qo'llandi (idempotent), jadvallar soni: ${count}`);

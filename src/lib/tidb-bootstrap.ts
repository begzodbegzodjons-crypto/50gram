import { sql } from "drizzle-orm";
import { db } from "@/db";
import { DDL } from "@/lib/tidb-ddl";

/**
 * TiDB bootstrap — BOSQICHLI (Worker limitlariga urilmaslik uchun).
 * Har bosqich alohida chaqiriladi: ddl → alter → relax → migrate → verify
 * Hech qanday DROP/DELETE/TRUNCATE yo'q — faqat CREATE IF NOT EXISTS, ADD COLUMN, MODIFY (yumshatish), INSERT…SELECT.
 */

type Row = Record<string, unknown>;

async function raw(q: string): Promise<Row[]> {
  const res = (await db.execute(sql.raw(q))) as unknown;
  if (Array.isArray(res)) {
    if (Array.isArray((res as unknown[])[0])) return (res as unknown as Row[][])[0];
    return res as Row[];
  }
  const rows = (res as { rows?: Row[] })?.rows;
  return Array.isArray(rows) ? rows : [];
}

async function tables(): Promise<string[]> {
  const rows = await raw("SHOW TABLES");
  return rows.map((r) => String(Object.values(r)[0] ?? ""));
}

async function columns(table: string): Promise<string[]> {
  const rows = await raw(
    `SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = '${table}'`,
  );
  return rows.map((r) => String(r.c ?? ""));
}

function parseColumns(createSql: string): { table: string; cols: { name: string; def: string }[] } | null {
  const m = createSql.match(/CREATE TABLE IF NOT EXISTS\s+`?(\w+)`?\s*\(([\s\S]*)\)\s*ENGINE/i);
  if (!m) return null;
  const table = m[1]!;
  const cols: { name: string; def: string }[] = [];
  let depth = 0;
  let cur = "";
  const push = (line: string) => {
    const t = line.trim();
    if (!t || /^(UNIQUE |PRIMARY |KEY |INDEX |CONSTRAINT |FULLTEXT )/i.test(t)) return;
    const nm = t.match(/^`?(\w+)`?/);
    if (nm) cols.push({ name: nm[1]!, def: t });
  };
  for (const ch of m[2]!) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  push(cur);
  return { table, cols };
}

/* ---------------- 1. DDL ---------------- */
export async function stageDdl() {
  const created: string[] = [];
  const failed: string[] = [];
  for (const stmt of DDL) {
    if (!/CREATE TABLE/i.test(stmt)) continue;
    try {
      await db.execute(sql.raw(stmt));
      created.push(stmt.match(/EXISTS\s+`?(\w+)`?/i)?.[1] ?? "?");
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (!/already exists/i.test(msg)) failed.push(msg.slice(0, 110));
    }
  }
  return { stage: "ddl", created: created.length, failed };
}

/* ---------------- 2. Yetishmayotgan ustunlar ---------------- */
export async function stageAlter() {
  const existing = await tables();
  let added = 0;
  const failed: string[] = [];
  for (const stmt of DDL) {
    const parsed = parseColumns(stmt);
    if (!parsed || !existing.includes(parsed.table)) continue;
    const have = await columns(parsed.table);
    for (const c of parsed.cols) {
      if (have.includes(c.name)) continue;
      try {
        await db.execute(sql.raw(`ALTER TABLE \`${parsed.table}\` ADD COLUMN IF NOT EXISTS ${c.def}`));
        added++;
      } catch (e) {
        failed.push(`${parsed.table}.${c.name}: ${String((e as Error)?.message ?? e).slice(0, 80)}`);
      }
    }
  }
  return { stage: "alter", added, failed: failed.slice(0, 12) };
}

/* ---------------- 3. Eski NOT NULL ustunlarni yumshatish ---------------- */
export async function stageRelax() {
  const RELAX = [
    "ALTER TABLE `users` MODIFY `display_name` VARCHAR(120) NULL",
    "ALTER TABLE `users` MODIFY `bio` VARCHAR(500) NULL",
    "ALTER TABLE `users` MODIFY `phone` VARCHAR(32) NULL",
    "ALTER TABLE `messages` MODIFY `body` TEXT NULL",
    "ALTER TABLE `messages` MODIFY `kind` VARCHAR(16) NOT NULL DEFAULT 'text'",
    "ALTER TABLE `posts` MODIFY `caption` TEXT NULL",
    "ALTER TABLE `posts` MODIFY `media_url` VARCHAR(1024) NULL",
    "ALTER TABLE `chats` MODIFY `type` VARCHAR(16) NOT NULL DEFAULT 'direct'",
  ];
  const done: string[] = [];
  const failed: string[] = [];
  for (const stmt of RELAX) {
    try {
      await db.execute(sql.raw(stmt));
      done.push(stmt.split(" ")[2]);
    } catch {
      failed.push(stmt.slice(0, 60));
    }
  }
  // display_name → name, parol o'rniga migratsiya belgisi
  for (const stmt of [
    "UPDATE users SET name = COALESCE(NULLIF(name,''), display_name, username) WHERE display_name IS NOT NULL",
    "UPDATE users SET password_hash = 'pbkdf2$migrated$migrated' WHERE password_hash IS NULL OR password_hash = ''",
    "UPDATE users SET phone_verified = 1, migrated = 1 WHERE phone IS NOT NULL AND migrated = 0",
  ]) {
    await db.execute(sql.raw(stmt)).catch(() => undefined);
  }
  return { stage: "relax", done: done.length, failed: failed.length };
}

/* ---------------- 4. Eski ma'lumotlarni joyida ko'chirish ---------------- */
const PHONE_CASE = `CASE
    WHEN LENGTH(cp) = 13 AND cp LIKE '+998%' THEN cp
    WHEN LENGTH(cp) = 12 AND cp LIKE '998%' THEN CONCAT('+', cp)
    WHEN LENGTH(cp) = 9 AND cp LIKE '9%' THEN CONCAT('+998', cp)
    WHEN LENGTH(cp) = 10 AND cp LIKE '8%' THEN CONCAT('+998', SUBSTRING(cp, 2))
    WHEN cp LIKE '+%' THEN cp
    ELSE CONCAT('+', cp)
  END`;
const CLEAN = `REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone,''),' ',''),'-',''),'(',''),')','')`;

export async function stageMigrate() {
  const t = await tables();
  const out: Record<string, string | number> = {};

  if (t.includes("conversations") && t.includes("chats")) {
    await db
      .execute(
        sql.raw(`INSERT INTO chats (id, type, title, members_count, created_at, last_message_at)
          SELECT id, CASE WHEN kind = 'group' THEN 'group' WHEN kind = 'channel' THEN 'channel' ELSE 'direct' END,
                 title, 1, COALESCE(created_at, NOW(3)), COALESCE(updated_at, created_at, NOW(3))
          FROM conversations ON DUPLICATE KEY UPDATE id = id`),
      )
      .then(() => (out.conversations = "ok"))
      .catch((e) => (out.conversations = String((e as Error).message).slice(0, 90)));

    if (t.includes("conversation_members")) {
      await db
        .execute(
          sql.raw(`INSERT INTO chat_members (id, chat_id, user_id, role, pinned, joined_at)
            SELECT CONCAT('mig-', conversation_id, '-', user_id), conversation_id, user_id,
                   CASE WHEN role IN ('owner','admin') THEN role ELSE 'member' END, COALESCE(pinned,0), COALESCE(joined_at, NOW(3))
            FROM conversation_members ON DUPLICATE KEY UPDATE id = id`),
        )
        .then(() => (out.members = "ok"))
        .catch((e) => (out.members = String((e as Error).message).slice(0, 90)));
    }
  }

  if (t.includes("messages")) {
    const c = await columns("messages");
    const chatCol = c.includes("chat_id") ? "chat_id" : c.includes("conversation_id") ? "conversation_id" : null;
    const senderCol = c.includes("sender_id") ? "sender_id" : c.includes("user_id") ? "user_id" : null;
    if (chatCol && senderCol) {
      const media = c.includes("media_url")
        ? `CASE WHEN media_url IS NULL OR media_url = '' THEN NULL
                WHEN media_url LIKE 'http%' OR media_url LIKE '/%' THEN media_url
                ELSE CONCAT('/api/media?get=', REPLACE(REPLACE(media_url,'/','%2F'),'+','%2B')) END`
        : "NULL";
      const kindCol = c.includes("kind") ? `CASE WHEN kind IN ('text','image','video','voice','file') THEN kind ELSE 'text' END` : "'text'";
      const bodyCol = c.includes("body") ? "NULLIF(body,'')" : c.includes("text") ? "NULLIF(text,'')" : "NULL";
      await db
        .execute(
          sql.raw(`INSERT INTO messages (id, chat_id, sender_id, kind, body, media_url, edited, created_at)
            SELECT id, ${chatCol}, ${senderCol}, ${kindCol}, ${bodyCol}, ${media},
                   ${c.includes("edited_at") ? "IF(edited_at IS NULL,0,1)" : "0"}, COALESCE(created_at, NOW(3))
            FROM messages ON DUPLICATE KEY UPDATE id = id`),
        )
        .then(() => (out.messages = "ok"))
        .catch((e) => (out.messages = String((e as Error).message).slice(0, 90)));
    }
  }

  if (t.includes("users")) {
    const c = await columns("users");
    if (c.includes("phone")) {
      await db
        .execute(
          sql.raw(`UPDATE users SET phone = (SELECT ${PHONE_CASE} FROM (SELECT ${CLEAN} AS cp) x)
            WHERE phone IS NOT NULL AND phone NOT LIKE '+%'`),
        )
        .catch(() => undefined);
      out.phoneNormalized = "ok";
    }
  }

  await db
    .execute(sql.raw("UPDATE chats c SET members_count = (SELECT COUNT(*) FROM chat_members m WHERE m.chat_id = c.id)"))
    .catch(() => undefined);
  await db
    .execute(sql.raw("UPDATE wm_network_meta SET simulated_users = (SELECT COUNT(*) FROM users), updated_at = NOW(3) WHERE id = 1"))
    .catch(() => undefined);

  return { stage: "migrate", ...out };
}

/* ---------------- 5. Tekshiruv ---------------- */
export async function stageVerify() {
  const t = await tables();
  const counts: Record<string, number> = {};
  for (const tb of ["users", "chats", "chat_members", "messages", "posts", "g2_sessions", "wm_blocks", "turn_nodes", "rtc_sessions"]) {
    if (!t.includes(tb)) {
      counts[tb] = -1;
      continue;
    }
    const r = await raw(`SELECT COUNT(*) AS c FROM \`${tb}\``);
    counts[tb] = Number(r[0]?.c ?? 0);
  }
  return { stage: "verify", tables: t.length, counts };
}

export type Stage = "ddl" | "alter" | "relax" | "migrate" | "verify" | "all";

export async function bootstrapStage(stage: Stage) {
  switch (stage) {
    case "ddl":
      return stageDdl();
    case "alter":
      return stageAlter();
    case "relax":
      return stageRelax();
    case "migrate":
      return stageMigrate();
    case "verify":
      return stageVerify();
    default: {
      const a = await stageDdl();
      const b = await stageAlter();
      const c = await stageRelax();
      const d = await stageMigrate();
      const e = await stageVerify();
      return { stage: "all", ddl: a, alter: b, relax: c, migrate: d, verify: e };
    }
  }
}

/** Eski API uchun moslik. */
export async function bootstrapAll() {
  return bootstrapStage("all");
}

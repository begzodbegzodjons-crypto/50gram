import { sql } from "drizzle-orm";
import { db } from "@/db";
import { DDL } from "@/lib/tidb-ddl";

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
  const body = m[2]!;
  const cols: { name: string; def: string }[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of body) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      const line = cur.trim();
      cur = "";
      if (line && !/^(UNIQUE |PRIMARY |KEY |INDEX |CONSTRAINT |FULLTEXT )/i.test(line)) {
        const nm = line.match(/^`?(\w+)`?/);
        if (nm) cols.push({ name: nm[1]!, def: line });
      }
      continue;
    }
    cur += ch;
  }
  const last = cur.trim();
  if (last && !/^(UNIQUE |PRIMARY |KEY |INDEX |CONSTRAINT )/i.test(last)) {
    const nm = last.match(/^`?(\w+)`?/);
    if (nm) cols.push({ name: nm[1]!, def: last });
  }
  return { table, cols };
}

/** 1-qadam: yangi sxemani yaratish + mavjud jadvallarga yetishmayotgan ustunlarni qo'shish. */
export async function bootstrapSchema() {
  const created: string[] = [];
  const failed: string[] = [];
  for (const stmt of DDL) {
    try {
      await db.execute(sql.raw(stmt));
      if (/CREATE TABLE/i.test(stmt)) created.push(stmt.match(/EXISTS\s+`?(\w+)`?/i)?.[1] ?? "?");
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (!/already exists/i.test(msg)) failed.push(msg.slice(0, 120));
    }
  }
  // Mavjud (eski) jadvallarda yetishmayotgan ustunlarni qo'shish — ALTER hech narsani o'chirmaydi
  const existing = await tables();
  let added = 0;
  const alterFailed: string[] = [];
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
        alterFailed.push(`${parsed.table}.${c.name}: ${String((e as Error)?.message ?? e).slice(0, 90)}`);
      }
    }
  }
  // Eski jadvallarning NOT NULL ustunlarini yumshatish (ma'lumot o'chmaydi, faqat cheklab bo'shatiladi)
  const RELAX = [
    "ALTER TABLE `users` MODIFY `display_name` VARCHAR(120) NULL",
    "ALTER TABLE `users` MODIFY `bio` VARCHAR(500) NULL",
    "ALTER TABLE `messages` MODIFY `body` TEXT NULL",
    "ALTER TABLE `messages` MODIFY `kind` VARCHAR(16) NOT NULL DEFAULT 'text'",
    "ALTER TABLE `posts` MODIFY `caption` TEXT NULL",
    "ALTER TABLE `posts` MODIFY `media_url` VARCHAR(1024) NULL",
    "ALTER TABLE `chats` MODIFY `type` VARCHAR(16) NOT NULL DEFAULT 'direct'",
  ];
  for (const stmt of RELAX) await db.execute(sql.raw(stmt)).catch(() => undefined);

  // display_name → name (eski sxemadan ko'chma)
  await db
    .execute(sql.raw(`UPDATE users SET name = COALESCE(NULLIF(name,''), display_name, username) WHERE display_name IS NOT NULL`))
    .catch(() => undefined);
  await db
    .execute(sql.raw(`UPDATE users SET password_hash = 'pbkdf2$migrated$migrated' WHERE password_hash IS NULL OR password_hash = ''`))
    .catch(() => undefined);

  return { ok: failed.length === 0, created: created.length, columnsAdded: added, failed, alterFailed };
}

const PHONE_CASE = `CASE
    WHEN LENGTH(clean_phone) = 13 AND clean_phone LIKE '+998%' THEN clean_phone
    WHEN LENGTH(clean_phone) = 12 AND clean_phone LIKE '998%' THEN CONCAT('+', clean_phone)
    WHEN LENGTH(clean_phone) = 9 AND clean_phone LIKE '9%' THEN CONCAT('+998', clean_phone)
    WHEN LENGTH(clean_phone) = 10 AND clean_phone LIKE '8%' THEN CONCAT('+998', SUBSTRING(clean_phone, 2))
    WHEN clean_phone LIKE '+%' THEN clean_phone
    ELSE CONCAT('+', clean_phone)
  END`;

/** 2-qadam: eski jadvallardan ma'lumotlarni JOYIDA ko'chirish (faqat INSERT … SELECT). */
export async function migrateInPlace() {
  const t = await tables();
  const report: Record<string, number | string> = {};

  const srcUsers = t.includes("users") ? "users" : null;
  if (srcUsers) {
    const c = await columns(srcUsers);
    const nameExpr = c.includes("first_name")
      ? "TRIM(CONCAT(COALESCE(first_name,''), ' ', COALESCE(last_name,'')))"
      : c.includes("display_name")
        ? "COALESCE(display_name, username)"
        : "COALESCE(name, username)";
    const clean = "REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone,''),' ',''),'-',''),'(',''),')','')";
    const q = `INSERT INTO users_new_tmp_skip SELECT 1`;
    void q;
    // eski users → yangi users (ustunlar mos kelmasa, o'z joyida qoldiriladi)
    const needs = ["phone_verified", "migrated", "settings"];
    const missing = needs.filter((n) => !c.includes(n));
    if (missing.length === 0) {
      report.users = "allaqachon yangi sxemada";
    } else {
      const avatar = c.includes("avatar_url") ? "avatar_url" : "NULL";
      const bio = c.includes("bio") ? "bio" : "NULL";
      const verified = c.includes("is_verified") ? "COALESCE(is_verified,0)" : "0";
      const created = c.includes("created_at") ? "created_at" : "NOW(3)";
      await db.execute(
        sql.raw(`INSERT INTO users (id, username, name, phone, phone_verified, migrated, password_hash, avatar_url, bio, verified, status, settings, created_at)
          SELECT id, username, ${nameExpr},
                 (SELECT ${PHONE_CASE} FROM (SELECT ${clean} AS clean_phone) x),
                 1, 1, 'pbkdf2$migrated$migrated', ${avatar}, ${bio}, ${verified}, 'offline', '{}', ${created}
          FROM \`${srcUsers}\` AS src ON DUPLICATE KEY UPDATE id = id`),
      ).catch((e) => { report.usersError = String((e as Error).message).slice(0, 160); });
    }
  }

  // conversations → chats
  if (t.includes("conversations")) {
    await db.execute(
      sql.raw(`INSERT INTO chats (id, type, title, members_count, created_at, last_message_at)
        SELECT id, CASE WHEN kind = 'group' THEN 'group' WHEN kind = 'channel' THEN 'channel' ELSE 'direct' END,
               title, 1, COALESCE(created_at, NOW(3)), COALESCE(updated_at, created_at, NOW(3))
        FROM conversations ON DUPLICATE KEY UPDATE id = id`),
    ).catch((e) => { report.chatsError = String((e as Error).message).slice(0, 160); });
    if (t.includes("conversation_members")) {
      await db.execute(
        sql.raw(`INSERT INTO chat_members (id, chat_id, user_id, role, pinned, joined_at)
          SELECT CONCAT('mig-', conversation_id, '-', user_id), conversation_id, user_id,
                 CASE WHEN role IN ('owner','admin') THEN role ELSE 'member' END, COALESCE(pinned,0), COALESCE(joined_at, NOW(3))
          FROM conversation_members ON DUPLICATE KEY UPDATE id = id`),
      ).catch((e) => { report.membersError = String((e as Error).message).slice(0, 160); });
    }
  }

  // messages (eski conversation_id bo'lsa ham)
  if (t.includes("messages")) {
    const c = await columns("messages");
    const chatCol = c.includes("chat_id") ? "chat_id" : c.includes("conversation_id") ? "conversation_id" : null;
    const senderCol = c.includes("sender_id") ? "sender_id" : c.includes("user_id") ? "user_id" : null;
    const bodyCol = c.includes("body") ? "body" : c.includes("text") ? "text" : null;
    if (chatCol && senderCol) {
      const media = c.includes("media_url")
        ? `CASE WHEN media_url IS NULL OR media_url = '' THEN NULL
                WHEN media_url LIKE 'http%' OR media_url LIKE '/%' THEN media_url
                ELSE CONCAT('/api/media?get=', REPLACE(REPLACE(media_url,'/','%2F'),'+','%2B')) END`
        : "NULL";
      await db.execute(
        sql.raw(`INSERT INTO messages (id, chat_id, sender_id, kind, body, media_url, edited, created_at)
          SELECT id, ${chatCol}, ${senderCol},
                 CASE WHEN kind IN ('text','image','video','voice','file') THEN kind ELSE 'text' END,
                 ${bodyCol ? `NULLIF(${bodyCol}, '')` : "NULL"}, ${media},
                 ${c.includes("edited_at") ? "IF(edited_at IS NULL,0,1)" : "0"},
                 COALESCE(created_at, NOW(3))
          FROM messages ON DUPLICATE KEY UPDATE id = id`),
      ).catch((e) => { report.messagesError = String((e as Error).message).slice(0, 160); });
    }
  }

  const counts: Record<string, number> = {};
  for (const tb of ["users", "chats", "chat_members", "messages", "posts"]) {
    if (!t.includes(tb) && !["users", "chats", "chat_members", "messages", "posts"].includes(tb)) continue;
    const r = await raw(`SELECT COUNT(*) AS c FROM \`${tb}\``).catch(() => [] as Row[]);
    counts[tb] = Number(r[0]?.c ?? 0);
  }
  await db.execute(sql.raw("UPDATE network_meta SET simulated_users = (SELECT COUNT(*) FROM users), updated_at = NOW(3) WHERE id = 1")).catch(() => undefined);

  return { report, counts };
}

export async function bootstrapAll() {
  const schema = await bootstrapSchema();
  let data: unknown = null;
  let dataError: string | null = null;
  try {
    data = await migrateInPlace();
  } catch (e) {
    dataError = String((e as Error)?.message ?? e).slice(0, 200);
  }
  return { schema, data, dataError };
}

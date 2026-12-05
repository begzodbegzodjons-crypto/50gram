import { sql } from "drizzle-orm";
import { db } from "@/db";
import { DDL } from "@/lib/tidb-ddl";
import { newId } from "@/lib/crypto";

/**
 * TiDB bootstrap — BOSQICHLI (Worker limitlariga urilmaslik uchun).
 * ddl → alter → relax → migrate → verify → inspect
 *
 * Muhim: eski jonli jadvallar (users, chats, messages, posts…) bigint id + epoch-ms
 * vaqt formatida. Shuning uchun YANGI ilova jadvallari `ng_` prefiksi bilan ajratilgan
 * va ma'lumotlar tur almashtirib (CAST / FROM_UNIXTIME) ko'chiriladi.
 * Hech qanday DROP / DELETE / TRUNCATE yo'q.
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

type Col = { c: string; t: string; n: string; d: string | null; e: string };

async function cols(table: string): Promise<Col[]> {
  const rows = await raw(
    `SELECT column_name AS c, column_type AS t, is_nullable AS n, column_default AS d, extra AS e
     FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = '${table}' ORDER BY ordinal_position`,
  );
  return rows.map((r) => ({ c: String(r.c ?? ""), t: String(r.t ?? ""), n: String(r.n ?? ""), d: r.d == null ? null : String(r.d), e: String(r.e ?? "") }));
}

function has(c: Col[], name: string) {
  return c.some((x) => x.c === name);
}

/** bigint epoch-ms/datetime ustunni DATETIME(3) ga aylantirish ifodasi. */
function tsExpr(c: Col[], name: string, fallback = "NOW(3)") {
  if (!has(c, name)) return fallback;
  const col = c.find((x) => x.c === name)!;
  if (/int/i.test(col.t)) {
    return `CASE WHEN \`${name}\` IS NULL OR \`${name}\` = 0 THEN ${fallback}
                 WHEN \`${name}\` > 100000000000 THEN FROM_UNIXTIME(\`${name}\` / 1000)
                 ELSE FROM_UNIXTIME(\`${name}\`) END`;
  }
  return `COALESCE(\`${name}\`, ${fallback})`;
}

const PHONE_CLEAN = `REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone,''),' ',''),'-',''),'(',''),')','')`;
const PHONE_NORM = `CASE
    WHEN LENGTH(${PHONE_CLEAN}) = 13 AND ${PHONE_CLEAN} LIKE '+998%' THEN ${PHONE_CLEAN}
    WHEN LENGTH(${PHONE_CLEAN}) = 12 AND ${PHONE_CLEAN} LIKE '998%' THEN CONCAT('+', ${PHONE_CLEAN})
    WHEN LENGTH(${PHONE_CLEAN}) = 9 AND ${PHONE_CLEAN} LIKE '9%' THEN CONCAT('+998', ${PHONE_CLEAN})
    WHEN LENGTH(${PHONE_CLEAN}) = 10 AND ${PHONE_CLEAN} LIKE '8%' THEN CONCAT('+998', SUBSTRING(${PHONE_CLEAN}, 2))
    WHEN ${PHONE_CLEAN} LIKE '+%' THEN ${PHONE_CLEAN}
    ELSE CONCAT('+', ${PHONE_CLEAN})
  END`;

function parseColumns(createSql: string): { table: string; cols: { name: string; def: string }[] } | null {
  const m = createSql.match(/CREATE TABLE IF NOT EXISTS\s+`?(\w+)`?\s*\(([\s\S]*)\)\s*ENGINE/i);
  if (!m) return null;
  const out: { name: string; def: string }[] = [];
  let depth = 0;
  let cur = "";
  const push = (line: string) => {
    const t = line.trim();
    if (!t || /^(UNIQUE |PRIMARY |KEY |INDEX |CONSTRAINT |FULLTEXT )/i.test(t)) return;
    const nm = t.match(/^`?(\w+)`?/);
    if (nm) out.push({ name: nm[1]!, def: t });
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
  return { table: m[1]!, cols: out };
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
  return { stage: "ddl", created: created.length, failed: failed.slice(0, 6) };
}

/* ---------------- 2. Yetishmayotgan ustunlar ---------------- */
export async function stageAlter() {
  const existing = await tables();
  let added = 0;
  const failed: string[] = [];
  for (const stmt of DDL) {
    const parsed = parseColumns(stmt);
    if (!parsed || !existing.includes(parsed.table)) continue;
    const have = (await cols(parsed.table)).map((x) => x.c);
    for (const c of parsed.cols) {
      if (have.includes(c.name)) continue;
      try {
        await db.execute(sql.raw(`ALTER TABLE \`${parsed.table}\` ADD COLUMN IF NOT EXISTS ${c.def}`));
        added++;
      } catch (e) {
        failed.push(`${parsed.table}.${c.name}: ${String((e as Error)?.message ?? e).slice(0, 70)}`);
      }
    }
  }
  return { stage: "alter", added, failed: failed.slice(0, 8) };
}

/* ---------------- 3. NOT NULL yumshatish ---------------- */
export async function stageRelax() {
  let relaxed = 0;
  for (const tb of ["ng_users", "ng_messages", "ng_posts", "ng_chats", "ng_chat_members", "users", "messages", "posts", "chats"]) {
    const t = await tables();
    if (!t.includes(tb)) continue;
    const list = await cols(tb);
    for (const c of list) {
      if (c.n === "NO" && c.d === null && !/auto_increment/i.test(c.e) && c.c !== "id") {
        await db.execute(sql.raw(`ALTER TABLE \`${tb}\` MODIFY \`${c.c}\` ${c.t} NULL`)).catch(() => undefined);
        relaxed++;
      }
    }
  }
  return { stage: "relax", relaxed };
}

/* ---------------- 4. Eski → yangi (tur almashtirib) ---------------- */
export async function stageMigrate() {
  const t = await tables();
  const out: Record<string, string | number> = {};

  // 4.1 users → ng_users
  if (t.includes("users") && t.includes("ng_users")) {
    const c = await cols("users");
    const nameExpr = has(c, "first_name")
      ? "NULLIF(TRIM(CONCAT(COALESCE(first_name,''), ' ', COALESCE(last_name,''))), '')"
      : has(c, "display_name")
        ? "COALESCE(NULLIF(display_name,''), username)"
        : has(c, "name")
          ? "COALESCE(NULLIF(name,''), username)"
          : "username";
    const avatar = has(c, "avatar_url") ? "avatar_url" : has(c, "avatar") && /text|varchar/i.test(String(c.find((x) => x.c === "avatar")?.t)) && false ? "avatar" : "NULL";
    const bio = has(c, "bio") ? "bio" : "NULL";
    const created = tsExpr(c, "created_at");
    const lastSeen = has(c, "last_seen") ? tsExpr(c, "last_seen", "NULL") : "NULL";
    const prefs = has(c, "prefs") ? "COALESCE(NULLIF(prefs,''), '{}')" : "'{}'";
    try {
      await db.execute(
        sql.raw(`INSERT INTO ng_users
            (id, username, name, phone, phone_verified, migrated, password_hash, avatar_url, bio, status, settings, created_at, last_seen)
          SELECT CAST(id AS CHAR),
                 COALESCE(NULLIF(username,''), CONCAT('u', SUBSTRING(REPLACE(${PHONE_NORM},'+',''), -9))),
                 COALESCE(${nameExpr}, CONCAT('Foydalanuvchi ', CAST(id AS CHAR))),
                 ${PHONE_NORM}, 1, 1, 'pbkdf2$migrated$migrated', ${avatar}, ${bio}, 'offline', ${prefs}, ${created}, ${lastSeen}
          FROM users
          ON DUPLICATE KEY UPDATE id = ng_users.id`),
      );
      out.ng_users = "ok";
    } catch (e) {
      out.ng_users = String((e as Error & { cause?: { sqlMessage?: string } })?.cause?.sqlMessage ?? (e as Error).message).slice(0, 160);
    }
  }

  // 4.2 conversations/chats → ng_chats
  const chatSrc = t.includes("conversations") ? "conversations" : t.includes("chats") ? "chats" : null;
  if (chatSrc && t.includes("ng_chats")) {
    const c = await cols(chatSrc);
    const typeExpr = has(c, "kind")
      ? "CASE WHEN kind = 'group' THEN 'group' WHEN kind = 'channel' THEN 'channel' ELSE 'direct' END"
      : has(c, "type")
        ? "COALESCE(type,'direct')"
        : "'direct'";
    const title = has(c, "title") ? "title" : "NULL";
    try {
      await db.execute(
        sql.raw(`INSERT INTO ng_chats (id, type, title, members_count, created_at, last_message_at)
          SELECT CAST(id AS CHAR), ${typeExpr}, ${title}, 1, ${tsExpr(c, "created_at")}, ${tsExpr(c, has(c, "updated_at") ? "updated_at" : "created_at")}
          FROM \`${chatSrc}\` ON DUPLICATE KEY UPDATE id = ng_chats.id`),
      );
      out.ng_chats = "ok";
    } catch (e) {
      out.ng_chats = String((e as Error & { cause?: { sqlMessage?: string } })?.cause?.sqlMessage ?? (e as Error).message).slice(0, 160);
    }
  }

  // 4.3 conversation_members/chat_members → ng_chat_members
  const memSrc = t.includes("conversation_members") ? "conversation_members" : t.includes("chat_members") ? "chat_members" : null;
  if (memSrc && t.includes("ng_chat_members")) {
    const c = await cols(memSrc);
    const chatCol = has(c, "conversation_id") ? "conversation_id" : "chat_id";
    const role = has(c, "role") ? "CASE WHEN role IN ('owner','admin') THEN role ELSE 'member' END" : "'member'";
    const pinned = has(c, "pinned") ? "COALESCE(pinned,0)" : "0";
    const lastRead = has(c, "last_read_at") ? tsExpr(c, "last_read_at", "NULL") : "NULL";
    try {
      await db.execute(
        sql.raw(`INSERT INTO ng_chat_members (id, chat_id, user_id, role, pinned, last_read_at, joined_at)
          SELECT SUBSTRING(SHA2(CONCAT('mig-', CAST(${chatCol} AS CHAR), '-', CAST(user_id AS CHAR)), 256), 1, 32), CAST(${chatCol} AS CHAR), CAST(user_id AS CHAR),
                 ${role}, ${pinned}, ${lastRead}, ${tsExpr(c, "joined_at")}
          FROM \`${memSrc}\` ON DUPLICATE KEY UPDATE id = ng_chat_members.id`),
      );
      out.ng_chat_members = "ok";
    } catch (e) {
      out.ng_chat_members = String((e as Error & { cause?: { sqlMessage?: string } })?.cause?.sqlMessage ?? (e as Error).message).slice(0, 160);
    }
  }

  // 4.4 messages → ng_messages
  if (t.includes("messages") && t.includes("ng_messages")) {
    const c = await cols("messages");
    const chatCol = has(c, "chat_id") ? "chat_id" : has(c, "conversation_id") ? "conversation_id" : null;
    const senderCol = has(c, "sender_id") ? "sender_id" : has(c, "user_id") ? "user_id" : has(c, "author_id") ? "author_id" : null;
    const bodyCol = has(c, "body") ? "NULLIF(body,'')" : has(c, "text") ? "NULLIF(text,'')" : "NULL";
    const kind = has(c, "kind") ? "CASE WHEN kind IN ('text','image','video','voice','file') THEN kind ELSE 'text' END" : "'text'";
    const media = has(c, "media_url")
      ? `CASE WHEN media_url IS NULL OR media_url = '' THEN NULL
              WHEN media_url LIKE 'http%' OR media_url LIKE '/%' THEN media_url
              ELSE CONCAT('/api/media?get=', REPLACE(REPLACE(media_url,'/','%2F'),'+','%2B')) END`
      : "NULL";
    const reply = has(c, "reply_to") ? "CAST(reply_to AS CHAR)" : "NULL";
    if (chatCol && senderCol) {
      try {
        await db.execute(
          sql.raw(`INSERT INTO ng_messages (id, chat_id, sender_id, kind, body, media_url, reply_to_id, edited, created_at)
            SELECT CAST(id AS CHAR), CAST(${chatCol} AS CHAR), CAST(${senderCol} AS CHAR), ${kind}, ${bodyCol}, ${media}, ${reply},
                   ${has(c, "edited_at") ? "IF(edited_at IS NULL,0,1)" : "0"}, ${tsExpr(c, "created_at")}
            FROM messages ON DUPLICATE KEY UPDATE id = ng_messages.id`),
        );
        out.ng_messages = "ok";
      } catch (e) {
        out.ng_messages = String((e as Error & { cause?: { sqlMessage?: string } })?.cause?.sqlMessage ?? (e as Error).message).slice(0, 160);
      }
    }
  }

  // 4.5 posts → ng_posts
  if (t.includes("posts") && t.includes("ng_posts")) {
    const c = await cols("posts");
    const author = has(c, "user_id") ? "user_id" : has(c, "author_id") ? "author_id" : null;
    if (author) {
      try {
        await db.execute(
          sql.raw(`INSERT INTO ng_posts (id, author_id, kind, caption, media_url, media_type, location, created_at)
            SELECT CAST(p.id AS CHAR), CAST(${author} AS CHAR), 'feed', NULLIF(caption,''),
                   COALESCE((SELECT pm.url FROM post_media pm WHERE pm.post_id = p.id ORDER BY pm.id LIMIT 1), ''),
                   'image', ${has(c, "location") ? "location" : "NULL"}, ${tsExpr(c, "created_at")}
            FROM posts p ON DUPLICATE KEY UPDATE id = ng_posts.id`),
        ).catch(async () => {
          await db.execute(
            sql.raw(`INSERT INTO ng_posts (id, author_id, kind, caption, media_url, media_type, location, created_at)
              SELECT CAST(id AS CHAR), CAST(${author} AS CHAR), 'feed', NULLIF(caption,''), '', 'image',
                     ${has(c, "location") ? "location" : "NULL"}, ${tsExpr(c, "created_at")}
              FROM posts ON DUPLICATE KEY UPDATE id = ng_posts.id`),
          );
        });
        out.ng_posts = "ok";
      } catch (e) {
        out.ng_posts = String((e as Error & { cause?: { sqlMessage?: string } })?.cause?.sqlMessage ?? (e as Error).message).slice(0, 160);
      }
    }
  }

  // 4.6 reels → ng_posts (kind='short') — eski qisqa videolar yangi ilovaga keladi
  if (t.includes("reels")) {
    const c = await cols("reels");
    const author = has(c, "user_id") ? "user_id" : has(c, "author_id") ? "author_id" : null;
    const video = has(c, "video_url") ? "video_url" : has(c, "url") ? "url" : has(c, "media_url") ? "media_url" : null;
    const thumb = has(c, "thumb_url") ? "thumb_url" : has(c, "poster_url") ? "poster_url" : has(c, "poster") ? "poster" : null;
    const caption = has(c, "caption") ? "caption" : has(c, "title") ? "title" : has(c, "description") ? "description" : null;
    const music = has(c, "music") ? "music" : has(c, "audio_title") ? "audio_title" : has(c, "sound") ? "sound" : null;
    const dur = has(c, "duration_sec") ? "duration_sec" : has(c, "duration") ? "duration" : null;
    const wrap = (col: string) => `CASE WHEN ${col} IS NULL OR ${col} = '' THEN NULL WHEN ${col} LIKE 'http%' OR ${col} LIKE '/%' THEN ${col} ELSE CONCAT('/api/media?get=', REPLACE(REPLACE(${col},'/','%2F'),'+','%2B')) END`;
    if (author && video) {
      try {
        await db.execute(
          sql.raw(`INSERT INTO ng_posts (id, author_id, kind, caption, media_url, thumb_url, media_type, music, duration_sec, views, likes_count, comments_count, created_at)
            SELECT CAST(id AS CHAR), CAST(${author} AS CHAR), 'short', ${caption ? `NULLIF(${caption},'')` : "NULL"},
                   ${wrap(video)}, ${thumb ? wrap(thumb) : "NULL"}, 'video',
                   ${music ? `NULLIF(${music},'')` : "NULL"}, ${dur ? `COALESCE(${dur},15)` : "15"},
                   COALESCE(views,0), COALESCE(likes_count,0), COALESCE(comments_count,0), ${tsExpr(c, "created_at")}
            FROM reels ON DUPLICATE KEY UPDATE id = ng_posts.id`),
        );
        out.reels = "ok";
      } catch (e) {
        out.reels = String((e as Error & { cause?: { sqlMessage?: string } })?.cause?.sqlMessage ?? (e as Error).message).slice(0, 160);
      }
    }
    if (t.includes("reel_comments")) {
      const cc = await cols("reel_comments");
      const cAuthor = has(cc, "user_id") ? "user_id" : has(cc, "author_id") ? "author_id" : null;
      const cBody = has(cc, "body") ? "body" : has(cc, "text") ? "text" : has(cc, "comment") ? "comment" : null;
      const cPost = has(cc, "reel_id") ? "reel_id" : has(cc, "post_id") ? "post_id" : null;
      if (cAuthor && cBody && cPost) {
        await db
          .execute(
            sql.raw(`INSERT INTO ng_comments (id, post_id, user_id, body, likes_count, created_at)
              SELECT CAST(id AS CHAR), CAST(${cPost} AS CHAR), CAST(${cAuthor} AS CHAR), NULLIF(${cBody},''), 0, ${tsExpr(cc, "created_at")}
              FROM reel_comments ON DUPLICATE KEY UPDATE id = ng_comments.id`),
          )
          .then(() => (out.reel_comments = "ok"))
          .catch((e) => (out.reel_comments = String((e as Error).message).slice(0, 120)));
      }
    }
  }

  // hisoblagichlarni yangilash
  await db.execute(sql.raw("UPDATE ng_chats c SET members_count = (SELECT COUNT(*) FROM ng_chat_members m WHERE m.chat_id = c.id)")).catch(() => undefined);
  await db.execute(sql.raw("UPDATE ng_chats c SET last_message_at = (SELECT MAX(created_at) FROM ng_messages m WHERE m.chat_id = c.id) WHERE EXISTS (SELECT 1 FROM ng_messages m WHERE m.chat_id = c.id)")).catch(() => undefined);
  await db.execute(sql.raw("UPDATE wm_network_meta SET simulated_users = (SELECT COUNT(*) FROM ng_users), updated_at = NOW(3) WHERE id = 1")).catch(() => undefined);

  return { stage: "migrate", ...out };
}

/* ---------------- 5. Tekshiruv ---------------- */
export async function stageVerify() {
  const t = await tables();
  const counts: Record<string, number> = {};
  for (const tb of ["users", "ng_users", "chats", "ng_chats", "ng_chat_members", "messages", "ng_messages", "ng_posts", "ng_sessions", "wm_blocks", "turn_nodes", "rtc_sessions"]) {
    if (!t.includes(tb)) {
      counts[tb] = -1;
      continue;
    }
    const r = await raw(`SELECT COUNT(*) AS c FROM \`${tb}\``);
    counts[tb] = Number(r[0]?.c ?? 0);
  }
  return { stage: "verify", tables: t.length, counts };
}

/* ---------------- 6. Diagnostika ---------------- */
export async function stageInspect() {
  const out: Record<string, unknown> = {};
  for (const tb of ["users", "messages", "conversations", "conversation_members", "chats", "posts"]) {
    out[tb] = (await cols(tb)).slice(0, 18).map((c) => `${c.c}:${c.t}${c.n === "NO" ? " NOT NULL" : ""}`);
  }
  const probe: Record<string, string> = {};
  const attempts: [string, () => Promise<unknown>][] = [
    ["count_no_limit", () => raw("SELECT COUNT(*) AS c FROM wm_blocks")],
    ["inline_limit", () => raw("SELECT * FROM wm_blocks ORDER BY height DESC LIMIT 1")],
    ["drizzle_limit", () => db.execute(sql`SELECT * FROM wm_blocks ORDER BY height DESC LIMIT 1`)],
    ["drizzle_param_limit", () => db.execute(sql`SELECT * FROM wm_blocks ORDER BY height DESC LIMIT ${1}`)],
    ["select_users_limit", () => raw("SELECT id FROM ng_users LIMIT 2")],
  ];
  for (const [name, fn] of attempts) {
    try {
      await fn();
      probe[name] = "ok";
    } catch (e) {
      const err = e as Error & { cause?: unknown };
      probe[name] = String((err?.cause as { sqlMessage?: string })?.sqlMessage ?? err?.message ?? e).slice(0, 150);
    }
  }
  const testId = newId();
  try {
    await db.execute(sql.raw(`INSERT INTO ng_users (id, username, name, phone, password_hash) VALUES ('${testId}', 'probe_${testId.slice(-6)}', 'Probe', '+998900000000', 'pbkdf2$x$x')`));
    probe.insert = "ok";
    await db.execute(sql.raw(`DELETE FROM ng_users WHERE id = '${testId}'`)).catch(() => undefined);
  } catch (e) {
    probe.insert = String((e as Error & { cause?: { sqlMessage?: string } })?.cause?.sqlMessage ?? (e as Error).message).slice(0, 220);
  }
  return { stage: "inspect", probe, columns: out };
}

export type Stage = "ddl" | "alter" | "relax" | "migrate" | "verify" | "inspect" | "seal" | "all";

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
    case "inspect":
      return stageInspect();
    case "seal": {
      const { flushBlockQueue } = await import("@/lib/ledger");
      return { stage: "seal", ...(await flushBlockQueue(500)) };
    }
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

export async function bootstrapAll() {
  return bootstrapStage("all");
}

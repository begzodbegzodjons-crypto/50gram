import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";

/**
 * IDEMPOTENT MA'LUMOTLAR BAZASI MIGRATSIYASI (production TiDB).
 *   POST /api/admin/migrate?key=<MIGRATE_KEY>
 *
 * Kod Drizzle sxemasi bilan sinxron bo'lishi uchun:
 *  1. Yetishmayotgan JADVALLAR yaratiladi (rtc_signals, user_settings, contacts, seed_state...)
 *  2. Yetishmayotgan USTUNLAR qo'shiladi (chats.folder, chats.is_live, messages.meta...)
 *  3. Yetishmayotgan INDEKSLAR qo'shiladi (messages_chat_id_idx ...)
 * Har doim xavfsiz qayta ishga tushiriladi — kerakli o'zgarishlarni topib, qolganini o'tkazib yuboradi.
 */

type ColumnSpec = { table: string; column: string; ddl: string };
type IndexSpec = { table: string; index: string; ddl: string };
type TableSpec = { table: string; ddl: string };

const TABLES: TableSpec[] = [
  {
    table: "rtc_signals",
    ddl: `create table rtc_signals (
      id int autoincrement primary key,
      scope varchar(12) not null,
      scope_id int not null,
      from_user_id int not null,
      to_user_id int not null,
      kind varchar(12) not null,
      payload mediumtext not null,
      created_at datetime(3) not null default current_timestamp(3),
      index rtc_signals_lookup (scope, scope_id, to_user_id, id)
    )`,
  },
  {
    table: "seed_state",
    ddl: `create table seed_state (
      id int autoincrement primary key,
      version varchar(40) not null,
      applied_at datetime(3) not null default current_timestamp(3),
      unique key seed_state_version_uq (version)
    )`,
  },
];

const COLUMNS: ColumnSpec[] = [
  { table: "chats", column: "username", ddl: "add column username varchar(48) null" },
  { table: "chats", column: "cover_url", ddl: "add column cover_url text null" },
  { table: "chats", column: "folder", ddl: "add column folder varchar(24) not null default 'asosiy'" },
  { table: "chats", column: "verified", ddl: "add column verified tinyint(1) not null default 0" },
  { table: "chats", column: "is_live", ddl: "add column is_live tinyint(1) not null default 0" },
  { table: "chats", column: "live_title", ddl: "add column live_title varchar(160) null" },
  { table: "users", column: "avatar_url", ddl: "add column avatar_url text null" },
  { table: "users", column: "verified", ddl: "add column verified tinyint(1) not null default 0" },
  { table: "messages", column: "meta", ddl: "add column meta json null" },
  { table: "messages", column: "reply_to_id", ddl: "add column reply_to_id int null" },
  { table: "messages", column: "forwarded_from", ddl: "add column forwarded_from varchar(140) null" },
  { table: "messages", column: "edited_at", ddl: "add column edited_at datetime(3) null" },
  { table: "messages", column: "file_name", ddl: "add column file_name varchar(160) null" },
  { table: "messages", column: "file_size", ddl: "add column file_size varchar(40) null" },
  { table: "chat_members", column: "pinned", ddl: "add column pinned tinyint(1) not null default 0" },
  { table: "chat_members", column: "muted", ddl: "add column muted tinyint(1) not null default 0" },
  { table: "chat_members", column: "archived", ddl: "add column archived tinyint(1) not null default 0" },
  { table: "live_streams", column: "description", ddl: "add column description text null" },
  { table: "live_streams", column: "cover_url", ddl: "add column cover_url text null" },
  { table: "live_streams", column: "quality", ddl: "add column quality varchar(16) not null default '1080p'" },
  { table: "live_streams", column: "peak_viewers", ddl: "add column peak_viewers int not null default 0" },
  { table: "live_streams", column: "ended_at", ddl: "add column ended_at datetime(3) null" },
  { table: "calls", column: "duration", ddl: "add column duration int not null default 0" },
  { table: "calls", column: "answered_at", ddl: "add column answered_at datetime(3) null" },
  { table: "calls", column: "ended_at", ddl: "add column ended_at datetime(3) null" },
];

const INDEXES: IndexSpec[] = [
  { table: "messages", index: "messages_chat_id_idx", ddl: "create index messages_chat_id_idx on messages (chat_id, id)" },
  { table: "messages", index: "messages_chat_created_idx", ddl: "create index messages_chat_created_idx on messages (chat_id, created_at)" },
  { table: "calls", index: "calls_started_idx", ddl: "create index calls_started_idx on calls (started_at)" },
  { table: "call_participants", index: "call_participants_user_idx", ddl: "create index call_participants_user_idx on call_participants (user_id)" },
  { table: "chats", index: "chats_kind_title_idx", ddl: "create index chats_kind_title_idx on chats (kind, title)" },
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function scalar(query: ReturnType<typeof sql>): Promise<number> {
  // TiDB Serverless bepul tarifda uzluksiz so'rovlar to'satdan throttling qilishi mumkin —
  // admin vositasi uchun tekin: qayta urinish bilan o'tamiz.
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const result = (await db.execute(query)) as unknown as { rows?: Array<Record<string, unknown>> };
      const row = result.rows?.[0];
      if (!row) return 0;
      const value = Object.values(row)[0];
      return Number(value ?? 0);
    } catch (error) {
      lastError = error;
      await sleep(600 * attempt);
    }
  }
  throw lastError;
}

async function columnExists(table: string, column: string): Promise<boolean> {
  return (
    (await scalar(
      sql`select count(*) as cnt from information_schema.columns where table_schema = database() and table_name = ${table} and column_name = ${column}`,
    )) > 0
  );
}

async function indexExists(table: string, index: string): Promise<boolean> {
  return (
    (await scalar(
      sql`select count(*) as cnt from information_schema.statistics where table_schema = database() and table_name = ${table} and index_name = ${index}`,
    )) > 0
  );
}

async function tableExists(table: string): Promise<boolean> {
  return (
    (await scalar(
      sql`select count(*) as cnt from information_schema.tables where table_schema = database() and table_name = ${table}`,
    )) > 0
  );
}

export async function POST(request: Request) {
  const key = process.env.MIGRATE_KEY ?? "";
  const url = new URL(request.url);
  const provided = url.searchParams.get("key") ?? "";
  if (!key || provided !== key) {
    return NextResponse.json({ ok: false, xato: "Ruxsat yo'q" }, { status: 403 });
  }

  const done: string[] = [];
  const skipped: string[] = [];
  const errors: string[] = [];
  const pause = () => new Promise((resolve) => setTimeout(resolve, 250));

  // FAZALAR: bir invocation'da juda ko'p ketma-ket so'rov TiDB/Workers limitiga
  // borib qoladi — shu sababli migratsiya fazalarga bo'lingan:
  //   ?phase=tables | columns | indexes | cleanup | all (ketma-ket chaqiriladi)
  const phase = url.searchParams.get("phase") ?? "all";
  const runPhase = (name: string) => phase === "all" || phase === name;

  // 1) Yetishmayotgan jadvallar
  if (runPhase("tables"))
  for (const spec of TABLES) {
    await pause();
    try {
      if (await tableExists(spec.table)) {
        skipped.push(`${spec.table} bor`);
      } else {
        await db.execute(sql.raw(spec.ddl));
        done.push(`${spec.table} yaratildi`);
      }
    } catch (error) {
      errors.push(`${spec.table}: ${String((error as Error)?.message ?? error).slice(0, 160)}`);
    }
  }

  // 2) Yetishmayotgan ustunlar
  if (runPhase("columns"))
  for (const spec of COLUMNS) {
    await pause();
    try {
      if (!(await tableExists(spec.table))) {
        skipped.push(`${spec.table}.${spec.column} (jadval yo'q)`);
        continue;
      }
      if (await columnExists(spec.table, spec.column)) {
        skipped.push(`${spec.table}.${spec.column} bor`);
      } else {
        await db.execute(sql.raw(`alter table ${spec.table} ${spec.ddl}`));
        done.push(`${spec.table}.${spec.column} qo'shildi`);
      }
    } catch (error) {
      errors.push(`${spec.table}.${spec.column}: ${String((error as Error)?.message ?? error).slice(0, 160)}`);
    }
  }

  // 3) Yetishmayotgan indekslar
  if (runPhase("indexes"))
  for (const spec of INDEXES) {
    await pause();
    try {
      if (await indexExists(spec.table, spec.index)) {
        skipped.push(`${spec.index} bor`);
      } else {
        await db.execute(sql.raw(spec.ddl));
        done.push(`${spec.index} yaratildi`);
      }
    } catch (error) {
      errors.push(`${spec.index}: ${String((error as Error)?.message ?? error).slice(0, 160)}`);
    }
  }

  // 4) Test foydalanuvchilarini tozalash (?phase=cleanup)
  if (runPhase("cleanup")) {
    await pause();
    try {
      const result = (await db.execute(sql`
        select id, username from users
        where username like 'curl\_test\_%'
           or username like 'final\_test\_%'
           or username like 'debug\_final\_%'
           or username like 'aziza\_test\_%'
           or username like 'tek\_test\_%'
           or username like 'oxirgi\_test\_%'
           or username like 'sardortest%'
           or username like 'kamolatest%'
           or username like 'testuser%'
           or username like 'test_%'
           or username like 'zilola_uy%'
           or username like 'aziza99%'
           or username like 'testuser123%'
      `)) as unknown as { rows?: Array<{ id: number; username: string }> };
      const rows = result.rows ?? [];
      const ids = rows.map((row) => Number(row.id));
      // Test xabarlarini tozalash (haqiqiy akkauntlar yuborgan test matnlari)
      await db.execute(sql.raw(`delete from messages where body like '%real-vaqt yetkazish testi%' or body like '%tezlik sinovi%'`));
      if (ids.length > 0) {
        const idList = ids.join(",");
        await db.execute(sql.raw(`delete from messages where sender_id in (${idList})`));
        await db.execute(sql.raw(`delete from rtc_signals where from_user_id in (${idList}) or to_user_id in (${idList})`));
        await db.execute(sql.raw(`delete from users where id in (${idList})`));
        done.push(`${ids.length} test foydalanuvchi o'chirildi: ${rows.map((row) => row.username).join(", ").slice(0, 300)}`);
      } else {
        skipped.push("test foydalanuvchi yo'q");
      }
      // A'zosiz qolgan yetim suhbatlar (throttle tufayli qolgan qoldiqlar)
      await pause();
      await db.execute(sql.raw(`delete from chats where kind in ('dm','saqlangan') and id not in (select chat_id from chat_members)`));
      done.push("yetim suhbatlar tozalandi");
    } catch (error) {
      errors.push(`cleanup: ${String((error as Error)?.message ?? error).slice(0, 200)}`);
    }
  }
  if (phase !== "all") {
    return NextResponse.json({ ok: errors.length === 0, phase, done, skipped, errors }, { headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json(
    { ok: errors.length === 0, done, skipped, errors },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  return POST(request);
}

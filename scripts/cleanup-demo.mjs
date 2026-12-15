#!/usr/bin/env node
/**
 * 50gram · DEMO/TEST ma'lumotlarni TiDB'dan tozalash (HTTP drayver, runner'da mysql klient kerak emas).
 *
 * Rejimlar:
 *   node scripts/cleanup-demo.mjs inventory          → faqat hisobot (hech narsa o'chirmaydi)
 *   node scripts/cleanup-demo.mjs cleanup --yes      → demo/test akkauntlar va ularning ma'lumotlarini O'CHIRADI
 *
 * Muhit: TIDB_DATABASE_URL (mysql://user:pass@host:4000/dbname?ssl=true)
 *
 * Qoidalar:
 *  - DEMO usernames (kodda qattiq belgilangan seed akkauntlari) o'chiriladi.
 *  - TEST patternlariga mos username'lar o'chiriladi (avvalgi smoke-testlar qoldiqlari).
 *  - Haqiqiy foydalanuvchilar (patternlarga mos kelmaydigan) HECH QACHON o'chirilmaydi.
 *  - Loglarda real foydalanuvchilarning username/telefon/ismi CHIQARILMAYDI (repo ommaviy).
 */
import { connect } from "@tidbcloud/serverless";

const dsn = process.env.TIDB_DATABASE_URL || process.env.DATABASE_URL;
if (!dsn || dsn.startsWith("postgres")) {
  console.error("TIDB_DATABASE_URL (mysql://...) talab qilinadi");
  process.exit(1);
}

const mode = (process.argv[2] || "inventory").toLowerCase();
const confirmed = process.argv.includes("--yes");
if (mode === "cleanup" && !confirmed) {
  console.error("Cleanup rejimi tasdiq talab qiladi: node scripts/cleanup-demo.mjs cleanup --yes");
  process.exit(1);
}

const client = connect({ url: dsn });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = 0;

/** Ketma-ket so'rovlar TiDB bepul tarifida throttling bo'lishi mumkin — qayta urinish bilan. */
async function query(sql, opts = {}) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      return await client.execute(sql, opts);
    } catch (e) {
      const msg = String(e?.message ?? e);
      if (/TOO_MANY|throttl|rate|429/i.test(msg) || attempt < 6) {
        if (attempt === 6) throw e;
        await sleep(800 * attempt);
        continue;
      }
      throw e;
    }
  }
}
const pause = () => sleep(320);

/** Demo seed akkauntlari (src/db/seed.ts'dan — endi o'chirilgan) */
const DEMO_USERNAMES = ["ismoil", "behruz", "nodira", "sardor", "dilnoza", "jasur", "kamola", "xodim"];

/** Avvalgi smoke/verification testlarining username patternlari (admin migrate bilan bir xil + qo'shimcha) */
const TEST_PATTERNS = [
  "curl\\_test\\_%",
  "final\\_test\\_%",
  "debug\\_final\\_%",
  "aziza\\_test\\_%",
  "tek\\_test\\_%",
  "oxirgi\\_test\\_%",
  "sardortest%",
  "kamolatest%",
  "testuser%",
  "test\\_%",
  "zilola\\_uy%",
  "aziza99%",
  "testuser123%",
  "smoke\\_%",
  "tahlil\\_%",
  "50gram\\_test%",
  "verify\\_%",
  "nahz\\_%",
  "ozbek\\_test%",
  "sinov%",
  "aziza\\_50gram%",
];

/** Aniq username'lar (noto'g'ri telefon bilan sinov ro'yxatdan o'tish qoldig'i, 0 faollik) */
const EXTRA_DELETE_USERNAMES = ["begzod", "u998900000001", "u998900000002"];

const esc = (s) => String(s).replace(/'/g, "''");
const demoList = DEMO_USERNAMES.map((u) => `'${esc(u)}'`).join(", ");
const extraList = EXTRA_DELETE_USERNAMES.map((u) => `'${esc(u)}'`).join(", ");
const patternList = TEST_PATTERNS.map((p) => `username like '${p}'`).join("\n           or ");

const idListExpr = `(
  select coalesce(group_concat(id), '') from users
  where username in (${demoList}) or username in (${extraList}) or ${patternList}
     or lower(name) like 'sinova%' or lower(name) like 'sinovb%'
)`;

async function scalar(sql) {
  const rows = await query(sql);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return 0;
  return Number(Object.values(row)[0] ?? 0);
}

/** Bitta o'chirish so'rovi + natija logi */
async function del(sql, label) {
  await pause();
  const affected = await query(sql, { fullResult: true });
  const n = Number(affected?.rowsAffected ?? affected?.affectedRows ?? 0);
  console.log(`  - ${label}: ${n} qator`);
  return n;
}

async function main() {
  console.log(`=== 50gram demo cleanup · rejim: ${mode} ===`);

  const total = await scalar("select count(*) from users");
  const demoCount = await scalar(`select count(*) from users where username in (${demoList}) or username in (${extraList})`);
  const testCount = await scalar(`select count(*) from users where not (username in (${demoList}) or username in (${extraList})) and (${patternList})`);
  const chatCount = await scalar("select count(*) from chats");
  const msgCount = await scalar("select count(*) from messages");
  const adCount = await scalar("select count(*) from ads");
  const bcCount = await scalar("select count(*) from broadcasts").catch(() => -1);
  const liveCount = await scalar("select count(*) from live_streams");
  console.log(`users: ${total} (demo/test: ${demoCount + (testCount > 0 ? testCount : 0)}) · chats: ${chatCount} · messages: ${msgCount} · ads: ${adCount} · broadcasts: ${bcCount} · live_streams: ${liveCount}`);

  if (mode === "cleanup") {
    const idsRaw = await scalar(`select length(${idListExpr})`);
    const idsResult = await query(`select coalesce(${idListExpr}, '') as ids`);
    const idsStr = String(Object.values(Array.isArray(idsResult) ? idsResult[0] : {})[0] ?? "");
    const ids = idsStr.split(",").filter(Boolean);
    console.log(`o'chiriladigan foydalanuvchi id'lari: ${ids.length} ta${ids.length ? "" : " — hech narsa qilinmaydi"}`);

    if (ids.length === 0) {
      console.log("Demo/test akkaunt topilmadi — bazada faqat real foydalanuvchilar qolgan.");
    } else {
      // Demo/test username'lar logga chiqariladi (ular o'chiriladi, maxfiylik xavfi yo'q)
      const victims = await query(
        `select username from users where id in (${ids.join(",")}) order by id limit 40`,
      );
      console.log("o'chiriladilar:", victims.map((r) => r.username).join(", "));

      const idSet = ids.join(",");

      // 1) Demo test xabar matnlari (real akkauntlardan ham yuborilgan bo'lishi mumkin)
      console.log("1) Test xabar matnlari:");
      await del(`delete from messages where body like '%real-vaqt yetkazish testi%' or body like '%tezlik sinovi%'`, "test matnli xabarlar");
      // seed qo'yilgan "Saqlangan xabarlar" demo yozuvlari (real egasi qolgan suhbatda)
      await del(`delete from messages where file_name = '50gram-arxitektura.pdf' or body like '%50gram g''oyalari va muhim havolalar%'`, "seed saqlangan xabarlar");

      // 2) O'chiriladigan suhbatlar:
      //    a) demo ishtirokchisi bor dm (jufti demo bo'lgan shaxsiy suhbatlar)
      //    b) demo egasiga tegishli saqlangan/guruh/kanal
      //    c) a'zolari FAQAT demo/test bo'lgan har qanday suhbat
      console.log("2) Demo suhbatlar aniqlanmoqda:");
      const chatRows = await query(`
        select c.id, c.kind, c.title, c.owner_id,
               group_concat(if(m.user_id in (${idSet}), 1, 0)) as memberFlags
        from chats c
        left join chat_members m on m.chat_id = c.id
        group by c.id
        limit 500
      `);
      const chatIds = [];
      for (const row of chatRows) {
        const flags = String(row.memberFlags ?? "");
        const hasDemo = flags.includes("1");
        const hasReal = flags !== "" && flags.split(",").some((f) => f === "0");
        const demoOwned = ids.includes(String(row.owner_id));
        // dm/xizmat: demo ishtirokchi bo'lsa o'chiriladi (jufti demo — suhbat ma'nosiz qoladi)
        if (hasDemo && (row.kind === "dm" || row.kind === "xizmat")) {
          chatIds.push(Number(row.id));
        } else if (hasDemo && !hasReal) {
          // a'zolari FAQAT demo/test bo'lgan har qanday suhbat
          chatIds.push(Number(row.id));
        } else if (demoOwned && (row.kind === "saqlangan" || row.kind === "guruh" || row.kind === "kanal")) {
          // demo egasidagi guruh/kanal/saqlangan: real a'zolar bo'lsa ham o'chiriladi (demo kontent chalg'itmasin)
          chatIds.push(Number(row.id));
        }
      }
      console.log(`  - o'chiriladigan suhbatlar: ${chatIds.length} ta`);
      if (chatIds.length > 0) {
        const chatSet = chatIds.join(",");
        console.log("3) Suhbat ma'lumotlari tozalanmoqda:");
        // rtc_signals'da FK yo'q — chat scope'ini alohida tozalaymiz
        await del(`delete from rtc_signals where (scope = 'chat' and scope_id in (${chatSet}))`, "rtc_signals (chat)");
        // suhbat o'chirilganda messages/chat_members/calls/call_participants/live_streams/live_viewers/reactions CASCADE
        await del(`delete from chats where id in (${chatSet})`, "chats (+messages, calls, live_streams cascade)");
        await del(`delete from chat_moderation where chat_id in (${chatSet})`, "chat_moderation");
      }

      // 4) Qolgan suhbatlardagi demo foydalanuvchi xabarlari (real egasidagi guruhlarda yozgan bo'lsa)
      console.log("4) Qolgan suhbatlardagi demo xabarlari:");
      await del(`delete from messages where sender_id in (${idSet})`, "demo sender xabarlari");

      // 5) Admin panel jadvallari (FK yo'q — qo'lda tozalanadi)
      console.log("5) Admin/moderatsiya yozuvlari:");
      await del(`delete from user_bans where user_id in (${idSet})`, "user_bans");
      await del(`delete from user_warnings where user_id in (${idSet})`, "user_warnings");
      await del(`delete from appeals where user_id in (${idSet})`, "appeals");
      await del(`delete from reports where (target_type = 'user' and target_id in (${idSet})) or reporter_id in (${idSet})`, "reports");
      await del(`delete from broadcast_deliveries where user_id in (${idSet})`, "broadcast_deliveries");
      await del(`delete from ad_views where user_id in (${idSet})`, "ad_views");
      await del(`delete from ad_clicks where user_id in (${idSet})`, "ad_clicks");
      await del(`delete from user_ip_history where user_id in (${idSet})`, "user_ip_history");
      await del(`delete from payments where user_id in (${idSet})`, "payments");
      await del(`delete from reels where user_id in (${idSet})`, "reels");
      await del(`delete from stories where user_id in (${idSet})`, "stories");

      // 6) Sinyallar va foydalanuvchilar (user delete CASCADE: user_settings, chat_members,
      //    reactions, contacts, calls, call_participants, live_streams, live_viewers)
      console.log("6) Foydalanuvchilar:");
      await del(`delete from rtc_signals where from_user_id in (${idSet}) or to_user_id in (${idSet})`, "rtc_signals");
      await del(`delete from users where id in (${idSet})`, "users (+CASCADE)");

      // 7) seed_state yozuvi va jadvali (seed tizimi butunlay olib tashilandi)
      console.log("7) Seed qoldiqlari:");
      await del(`delete from seed_state`, "seed_state yozuvlari").catch(() => console.log("  - seed_state: jadval yo'q, o'tkazildi"));
      await pause();
      await query(`drop table if exists seed_state`).catch(() => {});
      console.log("  - seed_state jadvali o'chirildi (agar mavjud bo'lsa)");

      // 8) Yetim qolgan suhbatlar/xabarlar
      console.log("8) Yetim yozuvlar:");
      await del(`delete from chats where id not in (select chat_id from chat_members)`, "a'zosiz suhbatlar");
      await del(`delete from messages where chat_id not in (select id from chats)`, "suhbatsiz xabarlar");
    }

    // Test reklama/efir qoldiqlari (agar admin panel testlarida yaratilgan bo'lsa)
    console.log("9) Test reklama/efirlar:");
    await del(`delete from ads where lower(name) like '%sinov%' or lower(name) like '%test%' or lower(advertiser_name) like '%sinov%' or lower(advertiser_name) like '%test%'`, "test reklama");
    await del(`delete from ad_views where ad_id not in (select id from ads)`, "reklama ko'rishlari (yetim)");
    await del(`delete from ad_clicks where ad_id not in (select id from ads)`, "reklama kliklari (yetim)");
    await del(`delete from broadcasts where lower(title) like '%sinov%' or lower(title) like '%test%' or lower(body) like '%sinov%' or lower(body) like '%test%'`, "test broadcast").catch(() => console.log("  - broadcast: jadval yo'q"));
    // seed qo'yilgan jonli efirlar (slug'lari seed'dan ma'lum)
    await del(`delete from live_streams where slug in ('50gram-taqdimoti','ai-unumdorlik','taekvondo-texnikasi')`, "seed jonli efirlar");
    await del(`delete from live_streams where host_id not in (select id from users)`, "host'siz efirlar");

    // 10) Test davrida qolgan demo kontent (sinov efiri "11111", test broadcast "Xush kelibsiz!",
    //     seed nomli guruh — egasi eski demo akkaunt (ismoil) bo'lgan va faqat sinov xabarlari qolgan)
    console.log("10) Sinov davri qoldiqlari:");
    await del(`delete from chats where title = '50gram jamoasi'`, "seed nomli test guruh");
    await del(`delete from live_streams where title = '11111' or lower(title) like '%sinov%' or lower(title) like '%test%'`, "sinov jonli efir");
    await del(`delete from broadcasts where title = 'Xush kelibsiz!' and body like '%boshqaruv paneliga ega%'`, "test broadcast (Xush kelibsiz!)").catch(() => console.log("  - broadcast: jadval yo'q"));
    await del(`delete from broadcast_deliveries where broadcast_id not in (select id from broadcasts)`, "broadcast yetkazishlari (yetim)").catch(() => {});
    await del(`delete from live_viewers where stream_id not in (select id from live_streams)`, "efir tomoshabinlari (yetim)");
  }

  // Yakuniy holat
  const users2 = await scalar("select count(*) from users");
  const chats2 = await scalar("select count(*) from chats");
  const msgs2 = await scalar("select count(*) from messages");
  const guruh = await scalar(`select count(*) from chats where kind = 'guruh'`);
  const kanal = await scalar(`select count(*) from chats where kind = 'kanal'`);
  const dm = await scalar(`select count(*) from chats where kind = 'dm'`);
  const saqlangan = await scalar(`select count(*) from chats where kind = 'saqlangan'`);
  const live2 = await scalar("select count(*) from live_streams");
  console.log("--- YAKUNIY HOLAT ---");
  console.log(`users: ${users2} · chats: ${chats2} (dm: ${dm}, saqlangan: ${saqlangan}, guruh: ${guruh}, kanal: ${kanal}) · messages: ${msgs2} · live_streams: ${live2}`);

  if (mode === "inventory") {
    // Demo/testdan tashqari foydalanuvchilar faoliyati (username CHIQARILMAYDI — repo ommaviy)
    const others = await query(
      `select u.id, u.created_at, u.last_seen_at,
              (select count(*) from chat_members m where m.user_id = u.id) as chats,
              (select count(*) from messages s where s.sender_id = u.id) as sent
       from users u
       where not (u.username in (${demoList}) or u.username in (${extraList})) and not (${patternList.replace(/username/g, "u.username")})
       order by u.id limit 30`,
    );
    console.log("--- REAL FOYDALANUVCHILAR (username chiqarilmaydi) ---");
    for (const row of others) {
      console.log(`  id=${row.id} · created=${row.created_at} · last_seen=${row.last_seen_at} · chats=${row.chats} · sent=${row.sent}`);
    }
    // Saqlangan suhbatlardagi xabar tashxisi (kontent chiqarilmaydi — faqat tuzilish)
    const savedMsgs = await query(
      `select m.id, m.kind, char_length(m.body) as bodyLen, m.file_name, m.created_at
       from messages m join chats c on c.id = m.chat_id
       where c.kind = 'saqlangan' order by m.id limit 20`,
    );
    console.log("--- SAQLANGAN SUHBAT XABARLARI (tuzilish ko'rinishida) ---");
    for (const m of savedMsgs) {
      console.log(`  id=${m.id} · kind=${m.kind} · bodyLen=${m.bodyLen} · file=${m.file_name ?? "-"} · created=${m.created_at}`);
    }
  }

  console.log("TAYYOR.");
}

main().catch((e) => {
  console.error("XATO:", String(e?.message ?? e).slice(0, 400));
  process.exit(1);
});

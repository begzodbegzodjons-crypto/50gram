/**
 * System endpointlari: TURN credentiallari, ma'lumotlar diagnostikasi va
 * faqat yangi `g2_*` jadvallarini yaratadigan bootstrap.
 *
 * Eski `nuri` jadvallariga hech qachon DROP/DELETE/TRUNCATE qilinmaydi —
 * faqat o'qish va yangi qator qo'shish.
 */
import { Hono, type Context } from 'hono';
import type { AppNotification, ID, NotificationType, User } from '@50gram/shared';
import { db, execute, queryAll, queryOne, type Database } from '../db';
import { publish } from '../realtime';
import type { AppEnv, Env } from '../types';
import { newId, nowDb, toBool, toIso } from '../utils';

/** Yangi jadvallar faqat mavjud bo'lmaganda yaratiladi (hech qanday o'zgartirish yo'q). */
const NEW_TABLE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS g2_stories (
     id VARCHAR(26) NOT NULL PRIMARY KEY,
     user_id VARCHAR(32) NOT NULL,
     media_url TEXT NOT NULL,
     kind VARCHAR(8) NOT NULL,
     caption TEXT NULL,
     expires_at TIMESTAMP(3) NULL,
     created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
     KEY idx_g2_stories_active (expires_at, created_at, id),
     KEY idx_g2_stories_user (user_id, created_at)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS g2_notifications (
     id VARCHAR(26) NOT NULL PRIMARY KEY,
     user_id VARCHAR(32) NOT NULL,
     actor_id VARCHAR(32) NOT NULL,
     type VARCHAR(24) NOT NULL,
     entity_id VARCHAR(32) NULL,
     body TEXT NOT NULL,
     is_read INT NOT NULL DEFAULT 0,
     created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
     KEY idx_g2_notifications_user_created (user_id, created_at, id),
     KEY idx_g2_notifications_entity (entity_id)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /**
   * Layk holati uchun override sifatida ishlatiladi: eski `nuri.post_likes`
   * qatorlari o'chirilmaydi, "unlike" faqat `state='off'` bilan yoziladi.
   */
  `CREATE TABLE IF NOT EXISTS g2_reactions (
     id VARCHAR(26) NOT NULL PRIMARY KEY,
     user_id VARCHAR(32) NOT NULL,
     entity_type VARCHAR(24) NOT NULL,
     entity_id VARCHAR(32) NOT NULL,
     state VARCHAR(8) NOT NULL DEFAULT 'on',
     emoji VARCHAR(32) NULL,
     created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
     UNIQUE KEY uq_g2_reactions_pair (user_id, entity_type, entity_id),
     KEY idx_g2_reactions_entity (entity_type, entity_id)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // g2_follows ni routes/users.ts o'zi yaratadi (ustunlar: user_id, target_id, active).
  /** Postlarni o'chirmasdan lentadan yashirish uchun (zero-data-loss). */
  `CREATE TABLE IF NOT EXISTS g2_hidden_posts (
     id VARCHAR(26) NOT NULL PRIMARY KEY,
     post_id VARCHAR(32) NOT NULL,
     user_id VARCHAR(32) NOT NULL,
     created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
     UNIQUE KEY uq_g2_hidden_posts_pair (post_id, user_id),
     KEY idx_g2_hidden_posts_post (post_id)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /**
   * Jonli efir holati: eski izohlar/bloklar o'chirilmaydi, ularning ustiga
   * faqat yangi holat yoziladi (comment=removed, block=on/off, viewer=on/off).
   */
  `CREATE TABLE IF NOT EXISTS g2_live_state (
     id VARCHAR(64) NOT NULL PRIMARY KEY,
     user_id VARCHAR(32) NOT NULL,
     entity_type VARCHAR(16) NOT NULL,
     entity_id VARCHAR(64) NOT NULL,
     state VARCHAR(8) NOT NULL,
     created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
     UNIQUE KEY uq_g2_live_state (user_id, entity_type, entity_id),
     KEY idx_g2_live_state_entity (entity_type, entity_id)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /**
   * Ochiq platformalarning videolari faqat embed sifatida saqlanadi: video
   * fayli 50gram serveriga ko'chirilmaydi (muallif huquqi buzilmasligi uchun).
   * Lokal yuklashlar esa eski `nuri.reels` ga yoziladi va R2 da turadi.
   */
  `CREATE TABLE IF NOT EXISTS g2_reel_catalog (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      source VARCHAR(16) NOT NULL,
      source_id VARCHAR(128) NULL,
      video_url VARCHAR(1024) NOT NULL,
      page_url VARCHAR(1024) NULL,
      poster_url VARCHAR(1024) NULL,
      caption TEXT NOT NULL,
      author_name VARCHAR(128) NULL,
      music VARCHAR(200) NULL,
      weight INT NOT NULL DEFAULT 100,
      likes_count BIGINT NOT NULL DEFAULT 0,
      views_count BIGINT NOT NULL DEFAULT 0,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_g2_reel_catalog_trend (weight, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /** Embed reellarning izohlari: eski `nuri.reel_comments` ga aralashmaydi. */
  `CREATE TABLE IF NOT EXISTS g2_reel_comments (
      id VARCHAR(26) NOT NULL PRIMARY KEY,
      reel_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      body TEXT NOT NULL,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_g2_reel_comments_reel (reel_id, created_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /** Hikoya ko'rish holati: faqat yangi qator qo'shish, hech qachon o'chirish yo'q. */
  `CREATE TABLE IF NOT EXISTS g2_story_views (
      id VARCHAR(26) NOT NULL PRIMARY KEY,
      story_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_g2_story_views_pair (story_id, user_id),
      KEY idx_g2_story_views_user (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /**
   * Foydalanuvchilar katalogi avtomatik ko'rsatilmasligi uchun ko'rinish holati.
   * `hidden` — test profilni yashirish, `contact` — izlab topib yozishilgan.
   */
  `CREATE TABLE IF NOT EXISTS g2_user_overrides (
      id VARCHAR(32) NOT NULL PRIMARY KEY,
      viewer_id VARCHAR(32) NOT NULL,
      target_id VARCHAR(32) NOT NULL,
      state VARCHAR(16) NOT NULL,
      reason VARCHAR(64) NULL,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_g2_user_overrides_pair (viewer_id, target_id),
      KEY idx_g2_user_overrides_target (target_id, state)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /**
   * Bo'sh/test suhbatlar barchaga ko'rinib qolmasligi uchun overlay.
   * Eski `nuri` suhbatlari va xabarlariga hech qanday o'zgartirish kiritilmaydi.
   */
  `CREATE TABLE IF NOT EXISTS g2_chat_overrides (
      id VARCHAR(32) NOT NULL PRIMARY KEY,
      chat_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      state VARCHAR(16) NOT NULL,
      reason VARCHAR(64) NULL,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_g2_chat_overrides_pair (chat_id, user_id),
      KEY idx_g2_chat_overrides_user_state (user_id, state),
      KEY idx_g2_chat_overrides_chat (chat_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /**
   * Foydalanuvchi boshiga suhbat sozlamalari: ovozsiz, qadab qo'yilgan,
   * arxivlangan. Hech qanday `nuri` qatori o'chirilmaydi yoki o'zgartirilmaydi.
   */
  `CREATE TABLE IF NOT EXISTS g2_chat_settings (
      id VARCHAR(32) NOT NULL PRIMARY KEY,
      chat_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      muted TINYINT(1) NOT NULL DEFAULT 0,
      pinned TINYINT(1) NOT NULL DEFAULT 0,
      archived TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_g2_chat_settings_pair (chat_id, user_id),
      KEY idx_g2_chat_settings_user (user_id, archived, pinned)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /**
   * v327 — "50 GRAM ZBEKISTON №1" ilovasining yozuvlari (/api/actions):
   * gram_posts (lenta postlari) va gram_messages (suhbat xabarlari) to'plamlari.
   * id = "<collection>:<idempotency_key>" — deterministik PK: klient qayta
   * yuborsa bitta qator yangilanadi (retry dublikati yo'q). value — JSON.
   */
  `CREATE TABLE IF NOT EXISTS g2_gram_records (
      id VARCHAR(192) NOT NULL PRIMARY KEY,
      collection VARCHAR(64) NOT NULL,
      value LONGTEXT NOT NULL,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_g2_gram_records_coll (collection, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

let schemaReady = false;

/**
 * Tekshiruvlar paytida yaratilgan profil va suhbatlar. Hech qanday `nuri` qatori
 * o'chirilmaydi — faqat barcha ko'ruvchilar uchun yashirish holati yoziladi.
 * `viewer_id = '*'` barcha foydalanuvchilarga taalluqlidir.
 */
const KNOWN_TEST_USER_IDS = [
  '1',
  '24',
  '38',
  '979841',
  '1008962',
  '1131',
  '1132',
  '1133',
  '1134',
  '1135',
];
const KNOWN_TEST_CHAT_IDS = ['540001', '540002', '540003', '540004', '570001'];

async function hideKnownTestData(database: Database): Promise<void> {
  // Har bir cold start da 15 ta ketma-ket yozuv yuborish qidiruv va xabarlarni
  // bir necha soniyaga sekinlashtirar edi. Avval faqat mavjudligini tekshiramiz.
  const [userRows, chatRows] = await Promise.all([
    queryAll<{ c: number | string }>(
      database,
      `SELECT COUNT(*) AS c FROM g2_user_overrides
        WHERE viewer_id = '*' AND state = 'hidden'
          AND target_id IN (${KNOWN_TEST_USER_IDS.map(() => '?').join(', ')})`,
      [...KNOWN_TEST_USER_IDS],
    ),
    queryAll<{ c: number | string }>(
      database,
      `SELECT COUNT(*) AS c FROM g2_chat_overrides
        WHERE user_id = '*' AND state = 'hidden'
          AND chat_id IN (${KNOWN_TEST_CHAT_IDS.map(() => '?').join(', ')})`,
      [...KNOWN_TEST_CHAT_IDS],
    ),
  ]);
  const tasks: Promise<void>[] = [];
  if (Number(userRows[0]?.c ?? 0) < KNOWN_TEST_USER_IDS.length) {
    for (const targetId of KNOWN_TEST_USER_IDS) {
      tasks.push(
        execute(
          database,
          `INSERT INTO g2_user_overrides (id, viewer_id, target_id, state, reason, created_at)
           VALUES (?, '*', ?, 'hidden', 'verification-cleanup', ?)
           ON DUPLICATE KEY UPDATE state = 'hidden', reason = VALUES(reason)`,
          [newId(), targetId, nowDb()],
        ).catch(() => undefined),
      );
    }
  }
  if (Number(chatRows[0]?.c ?? 0) < KNOWN_TEST_CHAT_IDS.length) {
    for (const chatId of KNOWN_TEST_CHAT_IDS) {
      tasks.push(
        execute(
          database,
          `INSERT INTO g2_chat_overrides (id, chat_id, user_id, state, reason, created_at)
           VALUES (?, ?, '*', 'hidden', 'verification-cleanup', ?)
           ON DUPLICATE KEY UPDATE state = 'hidden', reason = VALUES(reason)`,
          [newId(), chatId, nowDb()],
        ).catch(() => undefined),
      );
    }
  }
  await Promise.all(tasks);
}

/**
 * Har so'rov o'z promise'ini yaratadi: Cloudflare Workers'da boshqa so'rovda
 * yaratilgan promise'ni kutish xatolik beradi. DDL idempotent bo'lgani uchun
 * faqat tugallanganlik belgisini kesh qilamiz.
 */
export async function ensureNewTables(env: Env): Promise<void> {
  if (schemaReady) return;
  const database = db(env);
  // DDL idempotent: parallel yuborish cold start ni 2-3 soniyadan qisqartiradi.
  await Promise.all(NEW_TABLE_DDL.map((ddl) => execute(database, ddl)));
  await hideKnownTestData(database);
  schemaReady = true;
}

interface CatalogSeed {
  id: string;
  source: string;
  sourceId: string;
  videoUrl: string;
  pageUrl: string;
  posterUrl: string;
  caption: string;
  authorName: string;
  music: string;
  weight: number;
  likes: number;
  views: number;
}

/**
 * O'zbekiston uchun ommaviy platformalardagi qisqa videolar katalogi.
 * Faqat ochiq embed havolalari saqlanadi; video fayllar R2 ga ko'chirilmaydi.
 * Instagram reellari Instagramning o'z `/embed/` havolasi bilan ko'rsatiladi.
 */
function instagramSeed(
  code: string,
  author: string,
  caption: string,
  views: number,
): CatalogSeed {
  return {
    id: `ig_${code}`,
    source: 'instagram',
    sourceId: code,
    videoUrl: `https://www.instagram.com/reel/${code}/embed/`,
    pageUrl: `https://www.instagram.com/reel/${code}/`,
    posterUrl: '',
    caption,
    authorName: `@${author}`,
    music: 'Instagram Reels',
    weight: Math.min(180, 118 + Math.round(views / 100000)),
    likes: Math.round(views / 18),
    views,
  };
}

const REEL_CATALOG_SEED: readonly CatalogSeed[] = [
  {
    id: 'yt_I2_7vGvTjRM',
    source: 'youtube',
    sourceId: 'I2_7vGvTjRM',
    videoUrl: 'https://www.youtube-nocookie.com/embed/I2_7vGvTjRM',
    pageUrl: 'https://www.youtube.com/watch?v=I2_7vGvTjRM',
    posterUrl: 'https://i.ytimg.com/vi/I2_7vGvTjRM/hqdefault.jpg',
    caption: 'Uchuvchi non 😂 #shorts #komediya #uzbek',
    authorName: '@BirNimaTop',
    music: 'YouTube Shorts',
    weight: 160,
    likes: 4200,
    views: 185000,
  },
  {
    id: 'yt_l9r_9TyrgGE',
    source: 'youtube',
    sourceId: 'l9r_9TyrgGE',
    videoUrl: 'https://www.youtube-nocookie.com/embed/l9r_9TyrgGE',
    pageUrl: 'https://www.youtube.com/watch?v=l9r_9TyrgGE',
    posterUrl: 'https://i.ytimg.com/vi/l9r_9TyrgGE/hqdefault.jpg',
    caption: 'Vafodor Kim? 1-qisim #shorts #kulgili #uzbek',
    authorName: '@pixelverseai_uz',
    music: 'PixelVerse AI',
    weight: 150,
    likes: 6800,
    views: 264000,
  },
  {
    id: 'yt_7ubZ8ALjZZY',
    source: 'youtube',
    sourceId: '7ubZ8ALjZZY',
    videoUrl: 'https://www.youtube-nocookie.com/embed/7ubZ8ALjZZY',
    pageUrl: 'https://www.youtube.com/watch?v=7ubZ8ALjZZY',
    posterUrl: 'https://i.ytimg.com/vi/7ubZ8ALjZZY/hqdefault.jpg',
    caption: 'Murad Buharskiy yangisi 😱 #reels #shorts #uzbekistan #kulgu',
    authorName: '@kamil.32',
    music: 'YouTube Shorts',
    weight: 145,
    likes: 3100,
    views: 148000,
  },
  {
    id: 'yt_d8Y5M3NwL4A',
    source: 'youtube',
    sourceId: 'd8Y5M3NwL4A',
    videoUrl: 'https://www.youtube-nocookie.com/embed/d8Y5M3NwL4A',
    pageUrl: 'https://www.youtube.com/watch?v=d8Y5M3NwL4A',
    posterUrl: 'https://i.ytimg.com/vi/d8Y5M3NwL4A/hqdefault.jpg',
    caption: 'Uzbekcha trend 😂 #trend #reels #salikhprod #sigma #video',
    authorName: '@SalikhProd',
    music: 'Salikh Prod',
    weight: 155,
    likes: 5400,
    views: 212000,
  },
  {
    id: 'yt_qruS8o_VsdE',
    source: 'youtube',
    sourceId: 'qruS8o_VsdE',
    videoUrl: 'https://www.youtube-nocookie.com/embed/qruS8o_VsdE',
    pageUrl: 'https://www.youtube.com/watch?v=qruS8o_VsdE',
    posterUrl: 'https://i.ytimg.com/vi/qruS8o_VsdE/hqdefault.jpg',
    caption: 'Qizlar Nos Chakkanda #shaxbozvines #uzbekistan #shorts #tashkent',
    authorName: '@BabyTVUz',
    music: 'BabyTV Uz',
    weight: 140,
    likes: 2400,
    views: 96000,
  },

  // Instagram: ochiq trend reellari (#uzbekistan, #toshkent, #uzbekcha, #samarkand).
  instagramSeed('Dfk0KTVtbuB', 'alo__karimova', 'Juda kuchli duo, shaxsan o‘zimda natijasini ko‘rganman 🥰 #uzbekistan', 6300000),
  instagramSeed('DgNn9xxNk2b', 'surat__yusupoff', 'OU 🇺🇿 #sport #uzbekistan', 3800000),
  instagramSeed('DaaKK_NCZm0', 'cometouzbekistan', 'Uzbekistan 🇺🇿', 382000),
  instagramSeed('DdyefUDOzE9', 'nikkiworl', 'Uzbekistan 🇺🇿 — Hidden Beauty of the Silk Road ✨', 103000),
  instagramSeed('DH7dyLHBlfx', 'johnfilmic', 'Welcome to Uzbekistan 🇺🇿 #uzbekistan', 39700),
  instagramSeed('CkvzDNrgcck', 'feel.uzbekistan', 'Welcome to UZBEKISTAN ❤️ #samarkand #bukhara #tashkent', 586000),
  instagramSeed('DPysEIyiHDS', 'w140_s500l', '#Uzbekistan #Tashkent #CarLovers #LuxuryCars 🇺🇿', 2500000),

  instagramSeed('DW9xwDbDmky', 'bro__fozil', 'Toshkent sity 😍🥰', 118000),
  instagramSeed('DV1NbqviLMT', 'toshkentimda', 'Toshkentdagi 6 top lokasiya: Tashkent City, Eco park, Botanika, O‘rda, Seoul Mun, Magic City', 394000),
  instagramSeed('Ddoy1O0shFN', 'muzaffarxonk', 'Toshkent stors #citylife #toshkent', 15100),
  instagramSeed('DR4eZvNDACN', 'mirzoidoff', 'Tashkent City 🌆', 2100000),
  instagramSeed('DctoMBBKTUF', 'cometouzbekistan', 'Need for speed in Tashkent ⚡️', 631000),
  instagramSeed('DOp6ERdjC7t', 'uzb_travel', 'Toshkent metropoliteni — yer osti san’at galereyasi 🚇', 26700),
  instagramSeed('DNTLIJlKAUV', 'stories.uzbekistan', 'Uzbekistan | Tashkent | TV-Tower 🎥', 1300000),

  instagramSeed('DUszIzMiLIj', 'kulgu.original', 'Oxirigacha ko‘ramiz 😂🤣 #kulgu #uzbekcha', 998000),
  instagramSeed('Dc8qg0SMF2L', 'salikh_prod', 'O‘zimizni “Uzbekcha” sevgi yaxshiroq aaa..😂🙌🏻', 1500000),
  instagramSeed('DOfzC4PDCjZ', 'uzbekcha_kino', '#rek #filmparcha #uzbekcha #kinohayotdan', 818000),
  instagramSeed('DNYIJJLIEnk', 'kulgu.original', 'Oxirigacha ko‘ramiz 😂🤣 #kulgu #uzbek', 638000),
  instagramSeed('DVtYvmaiMKi', 'mayya_turkmenka_', 'Sizdanam shu hayollar o‘tgan bo‘lsa, komentda kutaman 😂', 464000),
  instagramSeed('DLcjvL4oJyU', 'kulgu.original', 'Oxirigacha ko‘ramiz 😂🤣 #kulgili #uzbekcha', 2200000),
  instagramSeed('Dd1dZh7s8Wx', 'jumaev.ai', 'Yaxshilik javobsiz qolmaydi 1-Qism #ai #uzbekcha #aivideo', 4100000),
  instagramSeed('DdsqLC4hPvN', 'uzbekonaai', 'Qo‘llari band, yordamchi ham topildi… lekin akasining javobi kutilmagan bo‘ldi! 😂', 90800),
  instagramSeed('DdD0ZbyNFMT', 'nico_zxen', 'Banan janob Olmaga katta vazifa berdi 🍌🏢 #kulgili', 164000),

  instagramSeed('DKpQACPK3iy', 'cometouzbekistan', 'Samarkand 😍 Registon', 277000),
  instagramSeed('Dd9q19niDGN', '__tujamo__', 'Hello world, come to Samarkand 😍 #samarkand', 1600000),
  instagramSeed('DWbCQ_xMzcf', 'marakand_estate', 'Samarkand, Bulvar 🌿😍 #Samarqand', 2100000),
  instagramSeed('DYFzYn1o7-t', 'a.jurayefff', 'Imom al-Buxoriy, Samarqand, O‘zbekiston 🇺🇿', 2400000),
  instagramSeed('DXi5KjiNvgo', 'juliatheglobe', 'How to spend 2 days in Samarkand, Uzbekistan? 🇺🇿', 92600),

  instagramSeed('DRME2hICF_G', 'auraofuzbekistan', '18 Noyabr — O‘zbekiston Davlat bayrog‘i kuni 🇺🇿', 94700),
  instagramSeed('DZeOneAswd6', 'uzb_travel', 'GO UZBEKISTAN! Bu yerda afsonalar tug‘iladi ⚽️🔥 🇺🇿', 145000),
  instagramSeed('DZ6dqulszuH', 'm.s1tora', 'Ozbekiston ♥️🇺🇿 #capcut #instagramreels', 263000),
];

let catalogReady = false;

/** INSERT IGNORE mavjud qatorlarni o'zgartirmaydi; so'rovlararo promise keshlanmaydi. */
export async function ensureReelCatalog(env: Env): Promise<void> {
  if (catalogReady) return;
  await ensureNewTables(env);
  const database = db(env);
  // Barcha qatorlari bitta so'rovda kiritiladi — Workers subrequest limiti tejaladi.
  const rows = REEL_CATALOG_SEED.map(
    () => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).join(', ');
  const params = REEL_CATALOG_SEED.flatMap((item) => [
    item.id,
    item.source,
    item.sourceId,
    item.videoUrl,
    item.pageUrl,
    item.posterUrl,
    item.caption,
    item.authorName,
    item.music,
    item.weight,
    item.likes,
    item.views,
    nowDb(),
  ]);
  await execute(
    database,
    `INSERT IGNORE INTO g2_reel_catalog
       (id, source, source_id, video_url, page_url, poster_url, caption,
        author_name, music, weight, likes_count, views_count, created_at)
     VALUES ${rows}`,
    params,
  );
  catalogReady = true;
}

/** Eski `nuri.users` qatorini shared `User` DTO ga aylantiradi. */
export interface LegacyUserRow {
  id: ID;
  phone?: string | null;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  photo_url?: string | null;
  bio?: string | null;
  is_verified?: number | boolean | null;
  online?: number | boolean | null;
  is_online?: number | boolean | null;
  last_seen?: unknown;
  created_at?: unknown;
}

export function legacyUserDto(row: LegacyUserRow): User {
  const named = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
  return {
    id: String(row.id),
    phone: row.phone ?? '',
    username: row.username ?? '',
    displayName: named || row.display_name || row.full_name || row.username || 'Foydalanuvchi',
    avatarUrl: row.avatar_url ?? row.photo_url ?? null,
    bio: row.bio ?? null,
    isVerified: toBool(row.is_verified),
    online: toBool(row.online ?? row.is_online),
    lastSeen: toIso(row.last_seen),
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
  };
}

/** Bir nechta eski foydalanuvchini bitta so'rov bilan yuklaydi. */
export async function loadLegacyUsers(database: Database, ids: ID[]): Promise<Map<ID, User>> {
  const result = new Map<ID, User>();
  const unique = [...new Set(ids.map((id) => String(id)).filter(Boolean))];
  for (let offset = 0; offset < unique.length; offset += 100) {
    const chunk = unique.slice(offset, offset + 100);
    if (chunk.length === 0) continue;
    const placeholders = chunk.map(() => '?').join(', ');
    const rows = await queryAll<LegacyUserRow>(
      database,
      `SELECT * FROM nuri.users WHERE id IN (${placeholders})`,
      chunk,
    );
    for (const row of rows) result.set(String(row.id), legacyUserDto(row));
  }
  return result;
}

/** Eski BIGINT ID lar uchun raqamli string identifikator (26 belgili ULID emas). */
export function newLegacyId(): string {
  const random = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
  return (BigInt(Date.now()) * 1_000_000n + BigInt(random % 1_000_000)).toString();
}

export interface G2NotificationRow {
  id: ID;
  user_id: ID;
  actor_id: ID;
  type: NotificationType;
  entity_id: ID | null;
  body: string;
  is_read: number | boolean;
  created_at: unknown;
}

export function g2NotificationDto(row: G2NotificationRow, actor?: User): AppNotification {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    actorId: String(row.actor_id),
    type: row.type,
    entityId: row.entity_id === null || row.entity_id === undefined ? null : String(row.entity_id),
    body: row.body,
    isRead: toBool(row.is_read),
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    actor,
  };
}

export interface CreateG2NotificationInput {
  userId: ID;
  actorId: ID;
  type: NotificationType;
  entityId?: ID | null;
  body: string;
}

/** Yangi `g2_notifications` ga yozadi va eski protokol bilan WS orqali tarqatadi. */
export async function createG2Notification(
  env: Env,
  input: CreateG2NotificationInput,
): Promise<AppNotification | null> {
  if (String(input.userId) === String(input.actorId)) return null;
  try {
    await ensureNewTables(env);
    const database = db(env);
    const id = newId();
    await execute(
      database,
      `INSERT INTO g2_notifications
         (id, user_id, actor_id, type, entity_id, body, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        id,
        String(input.userId),
        String(input.actorId),
        input.type,
        input.entityId ? String(input.entityId) : null,
        input.body.slice(0, 500),
        nowDb(),
      ],
    );
    const row = await queryOne<G2NotificationRow>(
      database,
      'SELECT * FROM g2_notifications WHERE id = ? LIMIT 1',
      [id],
    );
    if (!row) return null;
    const users = await loadLegacyUsers(database, [String(input.actorId)]);
    const notification = g2NotificationDto(row, users.get(String(input.actorId)));
    await publish(env, { type: 'notification.new', notification }, { userIds: [String(input.userId)] });
    return notification;
  } catch (error) {
    // Bildirish xatoligi asosiy amalni (layk/izoh) buzmasligi kerak.
    console.error('Notification write failed', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

/** R2 obyektini xavfsiz kalit bilan beradi. Eski `/media/<key>` URLlari ham ishlaydi. */
export async function serveMedia(
  env: Env,
  rawKey: string,
  request?: Request,
): Promise<Response> {
  const errorResponse = (code: string, message: string, status: number): Response =>
    new Response(JSON.stringify({ error: { code, message } }), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });

  let key: string;
  try {
    key = decodeURIComponent(rawKey);
  } catch {
    return errorResponse('BAD_REQUEST', 'Noto\'g\'ri kalit', 400);
  }
  if (
    !key ||
    key.startsWith('/') ||
    key.startsWith('//') ||
    key.includes('..') ||
    key.includes('\\') ||
    key.includes('\0') ||
    key.trim() !== key ||
    /^[a-zA-Z]:\//.test(key)
  ) {
    return errorResponse('NOT_FOUND', 'Fayl topilmadi', 404);
  }

  const isHead = request?.method === 'HEAD';
  const rangeHeader = request?.headers.get('range') ?? '';
  const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());

  if (isHead) {
    const object = await env.MEDIA.head(key);
    if (!object) return errorResponse('NOT_FOUND', 'Fayl topilmadi', 404);
    return new Response(null, {
      status: 200,
      headers: new Headers({
        'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Length': String(object.size),
        'Accept-Ranges': 'bytes',
        ETag: object.httpEtag,
        'X-Content-Type-Options': 'nosniff',
      }),
    });
  }

  const commonHeaders: Record<string, string> = {
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  };

  if (rangeMatch) {
    const [, rawStart = '', rawEnd = ''] = rangeMatch;
    if (!rawStart && !rawEnd) return errorResponse('BAD_REQUEST', 'Noto\'g\'ri range', 416);
    const head = await env.MEDIA.head(key);
    if (!head) return errorResponse('NOT_FOUND', 'Fayl topilmadi', 404);
    const size = head.size;
    const parsedStart = rawStart ? Number(rawStart) : Math.max(0, size - Number(rawEnd || 0));
    const parsedEnd = rawEnd
      ? Number(rawEnd)
      : rawStart
        ? size - 1
        : size - 1;
    if (
      !Number.isInteger(parsedStart) ||
      !Number.isInteger(parsedEnd) ||
      parsedStart < 0 ||
      parsedStart >= size ||
      parsedEnd < parsedStart
    ) {
      return new Response(null, {
        status: 416,
        headers: { ...commonHeaders, 'Content-Range': `bytes */${size}` },
      });
    }
    const start = parsedStart;
    const end = Math.min(parsedEnd, size - 1);
    const object = await env.MEDIA.get(key, { range: { offset: start, length: end - start + 1 } });
    if (!object) return errorResponse('NOT_FOUND', 'Fayl topilmadi', 404);
    return new Response(object.body, {
      status: 206,
      headers: new Headers({
        ...commonHeaders,
        'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${size}`,
        ETag: object.httpEtag,
      }),
    });
  }

  const object = await env.MEDIA.get(key);
  if (!object) return errorResponse('NOT_FOUND', 'Fayl topilmadi', 404);

  return new Response(object.body, {
    status: 200,
    headers: new Headers({
      ...commonHeaders,
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'Content-Length': String(object.size),
      ETag: object.httpEtag,
    }),
  });
}

/* ----------------------------- MediaGrid -------------------------------- */

interface GridEnv extends Env {
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
  CF_API_TOKEN?: string;
  GRID_SECRET?: string;
  TURN_ENABLED?: string;
}

interface TurnIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * MediaGrid — Cloudflare TURN o'rnidagi ichki media tizimi:
 *  1) STUN-only P2P (ko'pchilik tarmoqlarda yetarli);
 *  2) P2P ishlamasa — ovoz signaling WebSocket oqimi orqali uzatiladi
 *     (chunk kanali, UDP talab qilmaydi);
 *  3) har bir mijozga HMAC-SHA256 imzolangan qisqa muddatli credential
 *     beriladi (keyid + token + exp) — relay zaxira kanalining attestatsiyasi.
 * Cloudflare TURN faqat `TURN_ENABLED=true` bo'lsa oxirgi zaxira sifatida
 * qo'shiladi (odatda o'chirilgan — kvota va beqarorlik muammosi).
 */
interface GridInfo {
  version: 'mg1';
  relay: boolean;
  maxChunkBytes: number;
  timesliceMs: number;
  playoutBufferMs: number;
  kid: string;
  token: string;
  exp: number;
}

interface TurnResponse {
  iceServers: TurnIceServer[];
  provider: 'mediagrid' | 'cloudflare' | 'stun-only';
  minted: boolean;
  ttl: number;
  grid: GridInfo | null;
}

const STUN_ONLY: TurnResponse = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }],
  provider: 'stun-only',
  minted: false,
  ttl: 300,
  grid: null,
};

/** MediaGrid STUN ro'yxati: bir provayder bloklansa ikkinchisi ishlaydi. */
const MEDIA_GRID_ICE: TurnIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: ['stun:stun.cloudflare.com:3478'] },
];

const GRID_VERSION = 'mg1' as const;
const GRID_KID = 'grid-1';
const GRID_TTL_SECONDS = 6 * 60 * 60;
const GRID_CACHE_TTL_MS = 60 * 60 * 1000;
/** Signal envelope chegarasi 64 KB — chunk chegarasi xavfsizlik chegarasi. */
const GRID_MAX_CHUNK_BYTES = 48_000;
const GRID_TIMESLICE_MS = 300;
const GRID_PLAYOUT_MS = 350;

let gridCache: { info: GridInfo; expiresAt: number } | null = null;

function gridSecret(env: GridEnv): string {
  return (
    env.GRID_SECRET?.trim() ||
    env.INTERNAL_SECRET?.trim() ||
    env.JWT_SECRET?.trim() ||
    ''
  );
}

function b64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function gridHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

/** Qisqa muddatli HMAC credential: token = base64url(sig) + '.' + body. */
async function mintGridCredential(env: GridEnv): Promise<GridInfo | null> {
  const secret = gridSecret(env);
  if (!secret || typeof crypto?.subtle?.importKey !== 'function') return null;
  try {
    const now = Math.floor(Date.now() / 1000);
    const exp = now + GRID_TTL_SECONDS;
    const body = `${GRID_VERSION}.${GRID_KID}.${now}.${exp}`;
    const signature = await crypto.subtle.sign(
      'HMAC',
      await gridHmacKey(secret),
      new TextEncoder().encode(body),
    );
    return {
      version: GRID_VERSION,
      relay: true,
      maxChunkBytes: GRID_MAX_CHUNK_BYTES,
      timesliceMs: GRID_TIMESLICE_MS,
      playoutBufferMs: GRID_PLAYOUT_MS,
      kid: GRID_KID,
      token: `${b64urlEncode(new Uint8Array(signature))}.${body}`,
      exp,
    };
  } catch {
    return null;
  }
}

async function verifyGridCredential(
  env: GridEnv,
  token: unknown,
): Promise<{ valid: boolean; kid?: string; exp?: number; reason?: string }> {
  const secret = gridSecret(env);
  if (!secret) return { valid: false, reason: 'no-secret' };
  if (typeof token !== 'string' || !token.includes('.')) return { valid: false, reason: 'format' };
  const dot = token.indexOf('.');
  const signaturePart = token.slice(0, dot);
  const body = token.slice(dot + 1);
  const parts = body.split('.');
  if (parts.length !== 4) return { valid: false, reason: 'body' };
  try {
    const ok = await crypto.subtle.verify(
      'HMAC',
      await gridHmacKey(secret),
      b64urlDecode(signaturePart) as unknown as ArrayBuffer,
      new TextEncoder().encode(body),
    );
    if (!ok) return { valid: false, reason: 'signature' };
    const exp = Number.parseInt(parts[3], 10);
    if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return { valid: false, reason: 'expired' };
    return { valid: true, kid: parts[1], exp };
  } catch {
    return { valid: false, reason: 'error' };
  }
}

const TURN_TTL_SECONDS = 7200;
const TURN_CACHE_MS = 2 * 60 * 60 * 1000;
let turnCache: { iceServers: TurnIceServer[]; expiresAt: number } | null = null;

function asIceServers(value: unknown): TurnIceServer[] | null {
  if (!Array.isArray(value)) return null;
  const servers = value.filter((item): item is TurnIceServer => {
    if (!item || typeof item !== 'object') return false;
    const record = item as Partial<TurnIceServer>;
    return typeof record.urls === 'string' || Array.isArray(record.urls);
  });
  return servers.length > 0 ? servers : null;
}

async function mintTurnCredentials(env: GridEnv): Promise<TurnResponse> {
  const username = env.TURN_USERNAME?.trim();
  if (!username) return STUN_ONLY;
  const credentials = [env.TURN_CREDENTIAL, env.CF_API_TOKEN].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
  if (credentials.length === 0) return STUN_ONLY;

  // Token va URL variantlarini ketma-ket sinab ko'rmaymiz: sekin upstream
  // qo'ng'iroq boshlanishini 4 s gacha ushlab turmasligi kerak.
  const attempts = credentials.flatMap((credential) =>
    (['v1', 'api/v1'] as const).map(async (prefix): Promise<TurnIceServer[]> => {
      const url = `https://rtc.live.cloudflare.com/${prefix}/turn/keys/${encodeURIComponent(username)}/credentials/generate-ice-servers`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${credential.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
        signal: AbortSignal.timeout(1_500),
      });
      if (!response.ok) throw new Error('TURN mint failed');
      const payload = (await response.json()) as {
        iceServers?: unknown;
        data?: { iceServers?: unknown };
      };
      const iceServers = asIceServers(payload.iceServers ?? payload.data?.iceServers);
      if (!iceServers) throw new Error('TURN list empty');
      return iceServers;
    }),
  );
  try {
    const iceServers = await Promise.any(attempts);
    turnCache = { iceServers, expiresAt: Date.now() + TURN_CACHE_MS };
    return {
      iceServers,
      provider: 'cloudflare',
      minted: true,
      ttl: TURN_TTL_SECONDS,
      grid: gridCache?.info ?? null,
    };
  } catch {
    // Barcha variantlar ishlamasa STUN bilan davom etamiz; sirlar yozilmaydi.
    return STUN_ONLY;
  }
}

/* ------------------------------ dbdiag --------------------------------- */

const LEGACY_DIAG_TABLES = [
  'users',
  'conversations',
  'conversation_members',
  'messages',
  'otp_codes',
  'posts',
  'post_likes',
  'post_comments',
  'reels',
  'reel_comments',
  'live_streams',
] as const;

const G2_DIAG_TABLES = [
  'g2_stories',
  'g2_notifications',
  'g2_follows',
  'g2_reel_catalog',
  'g2_reel_comments',
  'g2_user_overrides',
  'g2_chat_overrides',
  'g2_chat_settings',
  'g2_live_state',
] as const;

export const systemRoutes = new Hono<AppEnv>();

/** Faqat sonlar: cutover oldin/keyin ma'lumotlar sonini solishtirish uchun. */
systemRoutes.get('/dbdiag', async (c) => {
  const tables: readonly string[] = [...LEGACY_DIAG_TABLES, ...G2_DIAG_TABLES];
  const result: Record<string, number> = {};
  for (const table of tables) result[table] = 0;

  try {
    await ensureNewTables(c.env);
  } catch {
    // Yangi jadvallar hali yo'q bo'lsa ham eski jadvallar soni qaytariladi.
  }

  const database = db(c.env);
  await Promise.all(
    tables.map(async (table) => {
      try {
        const qualified = table.startsWith('g2_') ? table : `nuri.${table}`;
        const row = await queryOne<{ c: number | string }>(
          database,
          `SELECT COUNT(*) AS c FROM ${qualified}`,
        );
        result[table] = row ? Number(row.c) || 0 : 0;
      } catch {
        result[table] = 0;
      }
    }),
  );
  return c.json(result);
});

/**
 * MediaGrid handler: STUN-only P2P + relay parametrlari + HMAC credential.
 * Cloudflare TURN faqat TURN_ENABLED=true bo'lsa javobga qo'shiladi.
 */
const turnHandler = async (c: Context<AppEnv>) => {
  const env = c.env as GridEnv;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (gridCache && gridCache.expiresAt > Date.now()) {
    const ttl = Math.max(60, gridCache.info.exp - nowSeconds);
    const legacy = env.TURN_ENABLED === 'true' && turnCache && turnCache.expiresAt > Date.now()
      ? turnCache.iceServers
      : null;
    return c.json({
      iceServers: legacy ? [...MEDIA_GRID_ICE, ...legacy] : MEDIA_GRID_ICE,
      provider: 'mediagrid',
      minted: Boolean(legacy),
      ttl,
      grid: gridCache.info,
    } satisfies TurnResponse);
  }
  const info = await mintGridCredential(env);
  if (info) {
    gridCache = { info, expiresAt: Date.now() + Math.min(GRID_CACHE_TTL_MS, GRID_TTL_SECONDS * 1000 - 60_000) };
    if (env.TURN_ENABLED === 'true') {
      // Oxirgi zaxira: CF TURN olinmasa ham javob STUN + grid bilan qaytadi.
      void mintTurnCredentials(env).catch(() => undefined);
    }
    return c.json({
      iceServers: MEDIA_GRID_ICE,
      provider: 'mediagrid',
      minted: false,
      ttl: Math.max(60, info.exp - nowSeconds),
      grid: info,
    } satisfies TurnResponse);
  }
  return c.json(STUN_ONLY);
};

/** MediaGrid boshqaruv tekisligi holati: qobiliyatlar va joriy konfiguratsiya. */
systemRoutes.get('/grid/status', (c) =>
  c.json({
    ok: true,
    provider: 'mediagrid',
    version: GRID_VERSION,
    kid: GRID_KID,
    iceServers: MEDIA_GRID_ICE,
    relay: {
      enabled: true,
      maxChunkBytes: GRID_MAX_CHUNK_BYTES,
      timesliceMs: GRID_TIMESLICE_MS,
      playoutBufferMs: GRID_PLAYOUT_MS,
    },
    time: new Date().toISOString(),
  }),
);

/** HMAC ephemeral credential tekshiruvi (relay zaxira kanali attestatsiyasi). */
systemRoutes.post('/grid/verify', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null;
  const result = await verifyGridCredential(c.env as GridEnv, body?.token);
  return c.json(result, result.valid ? 200 : 401);
});

systemRoutes.get('/calls/turn', turnHandler);
// Ba'zi proxy'lar GET ni bloklaydi — klient fallbacki ham ishlaydi.
systemRoutes.post('/calls/turn', turnHandler);

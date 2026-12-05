-- 50gram TiDB / MySQL 8 sxemasi
-- Barcha ID lar ilovada yaratiladigan 26 belgili (ULID ga o'xshash) stringlardir.
-- Vaqt maydonlari UTC da DATETIME(3) sifatida saqlanadi, JSON da ISO 8601 ga aylantiriladi.
-- Foreign key lar TiDB serverless masshtablanuvchanligi uchun ataylab qo'yilmaydi,
-- bog'liq yozuvlar o'chirishda ilova tomonidan tozalanadi.

-- Foydalanuvchilar (telefon orqali ro'yxatdan o'tadi, parol yo'q).
CREATE TABLE IF NOT EXISTS users (
  id CHAR(26) NOT NULL PRIMARY KEY,
  phone VARCHAR(32) NOT NULL,
  username VARCHAR(32) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  avatar_url VARCHAR(1024) NULL,
  bio VARCHAR(500) NULL,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  online TINYINT(1) NOT NULL DEFAULT 0,
  last_seen DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_users_phone (phone),
  UNIQUE KEY uq_users_username (username),
  KEY idx_users_created (created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bir martalik OTP kodlari (faqat hash saqlanadi, 5 daqiqa yashaydi).
CREATE TABLE IF NOT EXISTS otp_codes (
  id CHAR(26) NOT NULL PRIMARY KEY,
  phone VARCHAR(32) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  salt CHAR(32) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_otp_phone_created (phone, created_at),
  KEY idx_otp_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Refresh token sessiyalari (tokenning faqat SHA-256 hash i saqlanadi).
CREATE TABLE IF NOT EXISTS sessions (
  id CHAR(26) NOT NULL PRIMARY KEY,
  user_id CHAR(26) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_sessions_token_hash (token_hash),
  KEY idx_sessions_user_created (user_id, created_at),
  KEY idx_sessions_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Suhbatlar: direct, group yoki channel.
CREATE TABLE IF NOT EXISTS chats (
  id CHAR(26) NOT NULL PRIMARY KEY,
  type ENUM('direct','group','channel') NOT NULL,
  title VARCHAR(200) NULL,
  avatar_url VARCHAR(1024) NULL,
  owner_id CHAR(26) NULL,
  direct_key CHAR(53) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_chats_direct_key (direct_key),
  KEY idx_chats_updated (updated_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Suhbat a'zolari va har bir a'zo uchun oxirgi o'qilgan vaqt.
CREATE TABLE IF NOT EXISTS chat_members (
  id CHAR(26) NOT NULL PRIMARY KEY,
  chat_id CHAR(26) NOT NULL,
  user_id CHAR(26) NOT NULL,
  role ENUM('owner','admin','member') NOT NULL DEFAULT 'member',
  pinned TINYINT(1) NOT NULL DEFAULT 0,
  last_read_at DATETIME(3) NULL,
  joined_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_chat_members_pair (chat_id, user_id),
  KEY idx_chat_members_user_chat (user_id, chat_id),
  KEY idx_chat_members_chat (chat_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Xabarlar: keyset pagination (chat_id, created_at, id) bo'yicha.
CREATE TABLE IF NOT EXISTS messages (
  id CHAR(26) NOT NULL PRIMARY KEY,
  chat_id CHAR(26) NOT NULL,
  sender_id CHAR(26) NOT NULL,
  kind ENUM('text','image','video','voice','file') NOT NULL,
  body TEXT NOT NULL,
  media_url VARCHAR(1024) NULL,
  reply_to CHAR(26) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  edited_at DATETIME(3) NULL,
  KEY idx_messages_chat_created (chat_id, created_at, id),
  KEY idx_messages_sender_created (sender_id, created_at),
  KEY idx_messages_reply_to (reply_to)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Xabarga qo'yilgan emoji reaktsiyalari.
CREATE TABLE IF NOT EXISTS message_reactions (
  id CHAR(26) NOT NULL PRIMARY KEY,
  message_id CHAR(26) NOT NULL,
  user_id CHAR(26) NOT NULL,
  emoji VARCHAR(32) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_reactions_user_emoji (message_id, user_id, emoji),
  KEY idx_reactions_message (message_id),
  KEY idx_reactions_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Postlar (Instagram lenta).
CREATE TABLE IF NOT EXISTS posts (
  id CHAR(26) NOT NULL PRIMARY KEY,
  user_id CHAR(26) NOT NULL,
  caption TEXT NOT NULL,
  location VARCHAR(200) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_posts_created (created_at, id),
  KEY idx_posts_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Post rasmlari va videolari (tartib saqlanadi).
CREATE TABLE IF NOT EXISTS post_media (
  id CHAR(26) NOT NULL PRIMARY KEY,
  post_id CHAR(26) NOT NULL,
  url VARCHAR(1024) NOT NULL,
  type ENUM('image','video') NOT NULL,
  position INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_post_media_post (post_id, position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Post layklari.
CREATE TABLE IF NOT EXISTS post_likes (
  id CHAR(26) NOT NULL PRIMARY KEY,
  post_id CHAR(26) NOT NULL,
  user_id CHAR(26) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_post_likes_pair (post_id, user_id),
  KEY idx_post_likes_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Post izohlari.
CREATE TABLE IF NOT EXISTS comments (
  id CHAR(26) NOT NULL PRIMARY KEY,
  post_id CHAR(26) NOT NULL,
  user_id CHAR(26) NOT NULL,
  body TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_comments_post_created (post_id, created_at, id),
  KEY idx_comments_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Obunalar (follower_id -> following_id).
CREATE TABLE IF NOT EXISTS follows (
  id CHAR(26) NOT NULL PRIMARY KEY,
  follower_id CHAR(26) NOT NULL,
  following_id CHAR(26) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_follows_pair (follower_id, following_id),
  KEY idx_follows_following_created (following_id, created_at),
  KEY idx_follows_follower_created (follower_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Hikoyalar (24 soat, faqat muddati tugamaganlari ko'rsatiladi).
CREATE TABLE IF NOT EXISTS stories (
  id CHAR(26) NOT NULL PRIMARY KEY,
  user_id CHAR(26) NOT NULL,
  media_url VARCHAR(1024) NOT NULL,
  kind ENUM('image','video') NOT NULL,
  caption VARCHAR(500) NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_stories_active (expires_at, created_at, id),
  KEY idx_stories_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Hikoya ko'rishlar.
CREATE TABLE IF NOT EXISTS story_views (
  id CHAR(26) NOT NULL PRIMARY KEY,
  story_id CHAR(26) NOT NULL,
  user_id CHAR(26) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_story_views_pair (story_id, user_id),
  KEY idx_story_views_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Reels (TikTok lenta).
CREATE TABLE IF NOT EXISTS reels (
  id CHAR(26) NOT NULL PRIMARY KEY,
  user_id CHAR(26) NOT NULL,
  video_url VARCHAR(1024) NOT NULL,
  caption TEXT NOT NULL,
  music VARCHAR(200) NULL,
  views_count INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_reels_created (created_at, id),
  KEY idx_reels_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Reel layklari.
CREATE TABLE IF NOT EXISTS reel_likes (
  id CHAR(26) NOT NULL PRIMARY KEY,
  reel_id CHAR(26) NOT NULL,
  user_id CHAR(26) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_reel_likes_pair (reel_id, user_id),
  KEY idx_reel_likes_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bildirishnomalar (actor ham saqlanadi, javobda actor to'liq qaytariladi).
CREATE TABLE IF NOT EXISTS notifications (
  id CHAR(26) NOT NULL PRIMARY KEY,
  user_id CHAR(26) NOT NULL,
  actor_id CHAR(26) NOT NULL,
  type ENUM('like','comment','follow','message','mention','reel_like') NOT NULL,
  entity_id CHAR(26) NULL,
  body VARCHAR(500) NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_notifications_user_created (user_id, created_at, id),
  KEY idx_notifications_entity (entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

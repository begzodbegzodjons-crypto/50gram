-- 50gram · TiDB Cloud (MySQL 8.0 mos) sxemasi
-- mysql -h $TIDB_HOST -P 4000 -u $TIDB_USER -p --ssl-mode=VERIFY_IDENTITY < docs/tidb-schema.sql
-- CREATE DATABASE IF NOT EXISTS 50gram CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- USE 50gram;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(90) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  password_hash TEXT NOT NULL,
  bio VARCHAR(180) NOT NULL DEFAULT '',
  emoji VARCHAR(8) NOT NULL DEFAULT '🙂',
  avatar_color VARCHAR(16) NOT NULL DEFAULT '#3b82f6',
  avatar_url TEXT NULL,
  verified TINYINT(1) NOT NULL DEFAULT 0,
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_settings (
  user_id INT PRIMARY KEY,
  theme VARCHAR(16) NOT NULL DEFAULT 'dark',
  accent VARCHAR(24) NOT NULL DEFAULT 'moviy',
  wallpaper VARCHAR(32) NOT NULL DEFAULT 'tungi',
  font_size INT NOT NULL DEFAULT 15,
  density VARCHAR(16) NOT NULL DEFAULT 'qulay',
  bubble_radius INT NOT NULL DEFAULT 18,
  animations TINYINT(1) NOT NULL DEFAULT 1,
  compact_sidebar TINYINT(1) NOT NULL DEFAULT 0,
  sounds TINYINT(1) NOT NULL DEFAULT 1,
  notify_messages TINYINT(1) NOT NULL DEFAULT 1,
  notify_calls TINYINT(1) NOT NULL DEFAULT 1,
  notify_live TINYINT(1) NOT NULL DEFAULT 1,
  read_receipts TINYINT(1) NOT NULL DEFAULT 1,
  show_last_seen VARCHAR(24) NOT NULL DEFAULT 'hamma',
  who_can_call VARCHAR(24) NOT NULL DEFAULT 'hamma',
  who_can_message VARCHAR(24) NOT NULL DEFAULT 'hamma',
  auto_download TINYINT(1) NOT NULL DEFAULT 1,
  save_to_gallery TINYINT(1) NOT NULL DEFAULT 0,
  two_step TINYINT(1) NOT NULL DEFAULT 0,
  translations TINYINT(1) NOT NULL DEFAULT 1,
  stream_quality VARCHAR(16) NOT NULL DEFAULT '1080p',
  stream_notify TINYINT(1) NOT NULL DEFAULT 1,
  stream_record TINYINT(1) NOT NULL DEFAULT 0,
  language VARCHAR(8) NOT NULL DEFAULT 'uz',
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_settings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chats (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kind VARCHAR(16) NOT NULL,
  title VARCHAR(140) NOT NULL,
  username VARCHAR(48) NULL,
  description TEXT NOT NULL,
  emoji VARCHAR(8) NOT NULL DEFAULT '💬',
  avatar_color VARCHAR(16) NOT NULL DEFAULT '#3b82f6',
  avatar_url TEXT NULL,
  cover_url TEXT NULL,
  owner_id INT NULL,
  folder VARCHAR(24) NOT NULL DEFAULT 'asosiy',
  verified TINYINT(1) NOT NULL DEFAULT 0,
  is_live TINYINT(1) NOT NULL DEFAULT 0,
  live_title VARCHAR(160) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY chats_kind_idx (kind),
  CONSTRAINT fk_chats_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chat_members (
  id INT AUTO_INCREMENT PRIMARY KEY,
  chat_id INT NOT NULL,
  user_id INT NOT NULL,
  role VARCHAR(16) NOT NULL DEFAULT 'azo',
  pinned TINYINT(1) NOT NULL DEFAULT 0,
  muted TINYINT(1) NOT NULL DEFAULT 0,
  archived TINYINT(1) NOT NULL DEFAULT 0,
  last_read_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  joined_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY chat_members_uq (chat_id, user_id),
  KEY chat_members_user_idx (user_id),
  CONSTRAINT fk_members_chat FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  CONSTRAINT fk_members_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  chat_id INT NOT NULL,
  sender_id INT NULL,
  body TEXT NOT NULL,
  kind VARCHAR(16) NOT NULL DEFAULT 'matn',
  media_url LONGTEXT NULL,
  file_name VARCHAR(160) NULL,
  file_size VARCHAR(40) NULL,
  meta JSON NULL,
  reply_to_id INT NULL,
  forwarded_from VARCHAR(140) NULL,
  edited_at DATETIME(3) NULL,
  deleted TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY messages_chat_created_idx (chat_id, created_at),
  CONSTRAINT fk_messages_chat FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  message_id INT NOT NULL,
  user_id INT NOT NULL,
  emoji VARCHAR(8) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY reactions_uq (message_id, user_id, emoji),
  CONSTRAINT fk_reactions_message FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
  CONSTRAINT fk_reactions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS calls (
  id INT AUTO_INCREMENT PRIMARY KEY,
  chat_id INT NOT NULL,
  initiator_id INT NOT NULL,
  kind VARCHAR(12) NOT NULL DEFAULT 'video',
  status VARCHAR(16) NOT NULL DEFAULT 'jiringlamoqda',
  duration INT NOT NULL DEFAULT 0,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  answered_at DATETIME(3) NULL,
  ended_at DATETIME(3) NULL,
  CONSTRAINT fk_calls_chat FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  CONSTRAINT fk_calls_user FOREIGN KEY (initiator_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS call_participants (
  id INT AUTO_INCREMENT PRIMARY KEY,
  call_id INT NOT NULL,
  user_id INT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'taklif',
  joined_at DATETIME(3) NULL,
  UNIQUE KEY call_participants_uq (call_id, user_id),
  CONSTRAINT fk_participants_call FOREIGN KEY (call_id) REFERENCES calls(id) ON DELETE CASCADE,
  CONSTRAINT fk_participants_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS live_streams (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(40) NOT NULL UNIQUE,
  chat_id INT NOT NULL,
  host_id INT NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  cover_url TEXT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'jonli',
  quality VARCHAR(16) NOT NULL DEFAULT '1080p',
  peak_viewers INT NOT NULL DEFAULT 0,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ended_at DATETIME(3) NULL,
  CONSTRAINT fk_streams_chat FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  CONSTRAINT fk_streams_host FOREIGN KEY (host_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS live_viewers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  stream_id INT NOT NULL,
  user_id INT NOT NULL,
  joined_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY live_viewers_uq (stream_id, user_id),
  CONSTRAINT fk_viewers_stream FOREIGN KEY (stream_id) REFERENCES live_streams(id) ON DELETE CASCADE,
  CONSTRAINT fk_viewers_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contacts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  contact_id INT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY contacts_uq (user_id, contact_id),
  CONSTRAINT fk_contacts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_contacts_contact FOREIGN KEY (contact_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS seed_state (
  id INT PRIMARY KEY,
  status VARCHAR(16) NOT NULL DEFAULT 'jarayonda',
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rtc_signals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  scope VARCHAR(12) NOT NULL,
  scope_id INT NOT NULL,
  from_user_id INT NOT NULL,
  to_user_id INT NOT NULL,
  kind VARCHAR(12) NOT NULL,
  payload MEDIUMTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX rtc_signals_lookup (scope, scope_id, to_user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE messages ADD INDEX messages_chat_id_idx (chat_id, id);
ALTER TABLE call_participants ADD INDEX call_participants_user_idx (user_id);
ALTER TABLE calls ADD INDEX calls_started_idx (started_at);
ALTER TABLE chats ADD INDEX chats_kind_title_idx (kind, title);

-- ============================================================
-- 50gram ADMIN PANEL — yangi jadvallar (mavjud messenger jadvallari
-- O'ZGARTIRILMAYDI — admin panel faqat o'qiydi va YANGI jadvallar qo'shadi)
-- ============================================================

CREATE TABLE IF NOT EXISTS admin_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  action VARCHAR(48) NOT NULL,
  target_type VARCHAR(24) NOT NULL DEFAULT '',
  target_id VARCHAR(64) NOT NULL DEFAULT '',
  reason VARCHAR(280) NOT NULL DEFAULT '',
  details JSON NULL,
  ip VARCHAR(64) NOT NULL DEFAULT '',
  country VARCHAR(8) NOT NULL DEFAULT '',
  city VARCHAR(80) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY admin_logs_created_idx (created_at),
  KEY admin_logs_action_idx (action, created_at),
  KEY admin_logs_target_idx (target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_bans (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  kind VARCHAR(12) NOT NULL DEFAULT 'ban',
  reason VARCHAR(280) NOT NULL DEFAULT '',
  expires_at DATETIME(3) NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  lifted_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY user_bans_user_idx (user_id, active, kind),
  KEY user_bans_status_idx (active, expires_at),
  KEY user_bans_created_idx (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_warnings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  reason VARCHAR(280) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY user_warnings_user_idx (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reporter_id INT NULL,
  target_type VARCHAR(16) NOT NULL,
  target_id INT NOT NULL,
  reason VARCHAR(280) NOT NULL,
  details TEXT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'yangi',
  resolution VARCHAR(280) NULL,
  resolved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY reports_status_idx (status, created_at),
  KEY reports_target_idx (target_type, target_id),
  KEY reports_reporter_idx (reporter_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS appeals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  message TEXT NOT NULL,
  reply TEXT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ochiq',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  replied_at DATETIME(3) NULL,
  KEY appeals_status_idx (status, created_at),
  KEY appeals_user_idx (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS broadcasts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(160) NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  audience VARCHAR(16) NOT NULL DEFAULT 'hamma',
  created_by VARCHAR(64) NOT NULL DEFAULT 'admin',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NULL,
  KEY broadcasts_created_idx (created_at),
  KEY broadcasts_audience_idx (audience, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS broadcast_deliveries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  broadcast_id INT NOT NULL,
  user_id INT NOT NULL,
  delivered_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY broadcast_deliveries_uq (broadcast_id, user_id),
  KEY broadcast_deliveries_user_idx (user_id, delivered_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_settings (
  k VARCHAR(64) PRIMARY KEY,
  v TEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ads (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  advertiser_name VARCHAR(120) NOT NULL DEFAULT '',
  advertiser_phone VARCHAR(32) NOT NULL DEFAULT '',
  media_url LONGTEXT NULL,
  media_kind VARCHAR(8) NOT NULL DEFAULT 'rasm',
  body TEXT NULL,
  link VARCHAR(300) NOT NULL DEFAULT '',
  start_date DATETIME(3) NOT NULL,
  end_date DATETIME(3) NOT NULL,
  price_1_day DECIMAL(12,2) NOT NULL DEFAULT 0,
  price_7_days DECIMAL(12,2) NOT NULL DEFAULT 0,
  booked_days INT NOT NULL DEFAULT 1,
  booked_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  placement VARCHAR(16) NOT NULL DEFAULT 'hamma',
  placement_kind VARCHAR(16) NOT NULL DEFAULT 'kanal',
  target_chat_ids TEXT NULL,
  audience VARCHAR(16) NOT NULL DEFAULT 'hamma',
  audience_country VARCHAR(8) NULL,
  audience_city VARCHAR(80) NULL,
  auto_mode VARCHAR(16) NOT NULL DEFAULT 'har_5_post',
  show_in_groups TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'faol',
  views_count INT NOT NULL DEFAULT 0,
  clicks_count INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ads_status_idx (status, start_date, end_date),
  KEY ads_audience_idx (audience, audience_country),
  KEY ads_created_idx (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ad_views (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ad_id INT NOT NULL,
  user_id INT NULL,
  chat_id INT NULL,
  country VARCHAR(8) NULL,
  city VARCHAR(80) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ad_views_ad_idx (ad_id, created_at),
  KEY ad_views_chat_idx (chat_id),
  KEY ad_views_user_idx (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ad_clicks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ad_id INT NOT NULL,
  user_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ad_clicks_ad_idx (ad_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_ip_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  ip VARCHAR(64) NOT NULL,
  country VARCHAR(8) NULL,
  country_name VARCHAR(80) NULL,
  city VARCHAR(80) NULL,
  region VARCHAR(80) NULL,
  latitude DECIMAL(9,5) NULL,
  longitude DECIMAL(9,5) NULL,
  asn INT NULL,
  isp VARCHAR(120) NULL,
  user_agent VARCHAR(400) NULL,
  device VARCHAR(120) NULL,
  app_version VARCHAR(24) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY iph_user_idx (user_id, created_at),
  KEY iph_ip_idx (ip, created_at),
  KEY iph_country_idx (country)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blocked_ips (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ip VARCHAR(64) NOT NULL,
  reason VARCHAR(280) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY blocked_ips_uq (ip)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ip VARCHAR(64) NOT NULL,
  login VARCHAR(64) NOT NULL DEFAULT '',
  success TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY login_attempts_ip_idx (ip, created_at),
  KEY login_attempts_login_idx (login, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS session_revocations (
  user_id INT PRIMARY KEY,
  revoked_before DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS moderation_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kind VARCHAR(12) NOT NULL,
  value VARCHAR(300) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY moderation_rules_uq (kind, value)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chat_moderation (
  chat_id INT PRIMARY KEY,
  state VARCHAR(12) NOT NULL DEFAULT 'erkin',
  reason VARCHAR(280) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reels (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  caption VARCHAR(300) NULL,
  media_url LONGTEXT NULL,
  views INT NOT NULL DEFAULT 0,
  likes INT NOT NULL DEFAULT 0,
  reports INT NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'faol',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY reels_user_idx (user_id, created_at),
  KEY reels_created_idx (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  media_url LONGTEXT NULL,
  kind VARCHAR(8) NOT NULL DEFAULT 'rasm',
  caption VARCHAR(200) NULL,
  reports INT NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'faol',
  expires_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY stories_user_idx (user_id, created_at),
  KEY stories_status_idx (status, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  currency VARCHAR(8) NOT NULL DEFAULT 'UZS',
  method VARCHAR(24) NOT NULL DEFAULT 'payme',
  purpose VARCHAR(24) NOT NULL DEFAULT 'premium',
  status VARCHAR(16) NOT NULL DEFAULT 'tolangan',
  meta JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY payments_user_idx (user_id, created_at),
  KEY payments_status_idx (status, created_at),
  KEY payments_purpose_idx (purpose, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

-- ============================================================================
--  50gram — TiDB Cloud / MySQL 8 sxemasi (PostgreSQL versiyasidan moslashtirilgan)
--  Qoidalar (docs/MIGRATION.md bo'yicha):
--    • Hech qanday DROP / TRUNCATE / ALTER … DROP yo'q
--    • Faqat CREATE TABLE IF NOT EXISTS va CREATE INDEX (idempotent)
--    • Eski jadvallarga (nuri.*, conversations, …) tegilmaydi
--    • Foreign key'lar ataylab qo'yilmaydi (TiDB Serverless masshtablanuvchanligi uchun)
--    • Barcha vaqt maydonlari UTC DATETIME(3), JSON ustunlar NULL (MySQL default cheklovi)
-- ============================================================================

SET NAMES utf8mb4;

-- ---------------------------------------------------------------- foydalanuvchilar
CREATE TABLE IF NOT EXISTS ng_users (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  username        VARCHAR(32)  NOT NULL,
  name            VARCHAR(120) NOT NULL,
  phone           VARCHAR(32)  NULL,
  phone_verified  TINYINT(1)   NOT NULL DEFAULT 0,
  migrated        TINYINT(1)   NOT NULL DEFAULT 0,
  owner           TINYINT(1)   NOT NULL DEFAULT 0,
  email           VARCHAR(190) NULL,
  password_hash   VARCHAR(255) NOT NULL,
  avatar_url      VARCHAR(1024) NULL,
  cover_url       VARCHAR(1024) NULL,
  bio             VARCHAR(500) NULL,
  city            VARCHAR(80)  NULL,
  verified        TINYINT(1)   NOT NULL DEFAULT 0,
  premium         TINYINT(1)   NOT NULL DEFAULT 0,
  status          VARCHAR(16)  NOT NULL DEFAULT 'offline',
  last_seen       DATETIME(3)  NULL,
  avatar_updated_at DATETIME(3) NULL,
  settings        JSON         NULL,
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_uq_users_username (username),
  UNIQUE KEY ngx_uq_users_phone (phone),
  KEY ngx_idx_users_city (city)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_sessions (
  id         CHAR(36)    NOT NULL PRIMARY KEY,
  user_id    CHAR(36)    NOT NULL,
  device     VARCHAR(255) NULL,
  region     VARCHAR(120) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  KEY ngx_idx_sessions_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_auth_codes (
  id         CHAR(36)    NOT NULL PRIMARY KEY,
  phone      VARCHAR(32) NOT NULL,
  code_hash  CHAR(64)    NOT NULL,
  purpose    VARCHAR(16) NOT NULL DEFAULT 'login',
  channel    VARCHAR(16) NOT NULL DEFAULT 'in-app',
  attempts   INT         NOT NULL DEFAULT 0,
  consumed   TINYINT(1)  NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_auth_codes_phone (phone, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_contacts (
  id         CHAR(36)    NOT NULL PRIMARY KEY,
  user_id    CHAR(36)    NOT NULL,
  phone      VARCHAR(32) NOT NULL,
  name       VARCHAR(160) NULL,
  source     VARCHAR(16) NOT NULL DEFAULT 'manual',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_uq_contacts_user_phone (user_id, phone),
  KEY ngx_idx_contacts_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_follows (
  id           CHAR(36)   NOT NULL PRIMARY KEY,
  follower_id  CHAR(36)   NOT NULL,
  following_id CHAR(36)   NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_uq_follows_pair (follower_id, following_id),
  KEY ngx_idx_follows_target (following_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- yozishmalar
CREATE TABLE IF NOT EXISTS ng_chats (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  type            VARCHAR(12)  NOT NULL DEFAULT 'direct',
  title           VARCHAR(200) NULL,
  avatar_url      VARCHAR(1024) NULL,
  about           VARCHAR(500) NULL,
  owner_id        CHAR(36)     NULL,
  members_count   INT          NOT NULL DEFAULT 1,
  is_public       TINYINT(1)   NOT NULL DEFAULT 0,
  last_message_at DATETIME(3)  NULL,
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_chats_last (last_message_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_chat_members (
  id           CHAR(36)   NOT NULL PRIMARY KEY,
  chat_id      CHAR(36)   NOT NULL,
  user_id      CHAR(36)   NOT NULL,
  role         VARCHAR(12) NOT NULL DEFAULT 'member',
  pinned       TINYINT(1) NOT NULL DEFAULT 0,
  muted        TINYINT(1) NOT NULL DEFAULT 0,
  hidden       TINYINT(1) NOT NULL DEFAULT 0,
  last_read_at DATETIME(3) NULL,
  typing_until DATETIME(3) NULL,
  joined_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_uq_chat_members_pair (chat_id, user_id),
  KEY ngx_idx_chat_members_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_messages (
  id              CHAR(36)   NOT NULL PRIMARY KEY,
  chat_id         CHAR(36)   NOT NULL,
  sender_id       CHAR(36)   NOT NULL,
  kind            VARCHAR(12) NOT NULL DEFAULT 'text',
  body            TEXT       NULL,
  media_url       VARCHAR(1024) NULL,
  reply_to_id     CHAR(36)   NULL,
  forwarded_from  VARCHAR(160) NULL,
  views           INT        NOT NULL DEFAULT 0,
  edited          TINYINT(1) NOT NULL DEFAULT 0,
  deleted         TINYINT(1) NOT NULL DEFAULT 0,
  block_height    BIGINT     NULL,
  block_hash      CHAR(64)   NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_messages_chat_created (chat_id, created_at, id),
  KEY ngx_idx_messages_sender (sender_id, created_at),
  KEY ngx_idx_messages_reply (reply_to_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_reactions (
  id         CHAR(36)   NOT NULL PRIMARY KEY,
  message_id CHAR(36)   NOT NULL,
  user_id    CHAR(36)   NOT NULL,
  emoji      VARCHAR(32) NOT NULL DEFAULT '❤',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_uq_reactions_triple (message_id, user_id, emoji),
  KEY ngx_idx_reactions_msg (message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- feed / shorts / stories
CREATE TABLE IF NOT EXISTS ng_posts (
  id            CHAR(36)   NOT NULL PRIMARY KEY,
  author_id     CHAR(36)   NOT NULL,
  kind          VARCHAR(16) NOT NULL DEFAULT 'feed',
  title         VARCHAR(200) NULL,
  caption       TEXT       NULL,
  media_url     VARCHAR(1024) NOT NULL,
  thumb_url     VARCHAR(1024) NULL,
  media_type    VARCHAR(12) NOT NULL DEFAULT 'image',
  location      VARCHAR(200) NULL,
  music         VARCHAR(200) NULL,
  hashtags      JSON       NULL,
  duration_sec  INT        NULL,
  views         INT        NOT NULL DEFAULT 0,
  likes_count   INT        NOT NULL DEFAULT 0,
  comments_count INT       NOT NULL DEFAULT 0,
  shares_count  INT        NOT NULL DEFAULT 0,
  viewers       JSON       NULL,
  block_hash    CHAR(64)   NULL,
  deleted       TINYINT(1) NOT NULL DEFAULT 0,
  expires_at    DATETIME(3) NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_posts_kind_created (kind, created_at),
  KEY ngx_idx_posts_author (author_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_post_reactions (
  id         CHAR(36)   NOT NULL PRIMARY KEY,
  post_id    CHAR(36)   NOT NULL,
  user_id    CHAR(36)   NOT NULL,
  emoji      VARCHAR(32) NOT NULL DEFAULT '❤',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_post_reactions_triple (post_id, user_id, emoji),
  KEY ngx_post_reactions_post (post_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_comments (
  id          CHAR(36)  NOT NULL PRIMARY KEY,
  post_id     CHAR(36)  NOT NULL,
  user_id     CHAR(36)  NOT NULL,
  body        TEXT      NOT NULL,
  likes_count INT       NOT NULL DEFAULT 0,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_comments_post (post_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_likes (
  id          CHAR(36)  NOT NULL PRIMARY KEY,
  user_id     CHAR(36)  NOT NULL,
  target_id   CHAR(36)  NOT NULL,
  target_type VARCHAR(12) NOT NULL DEFAULT 'post',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_uq_likes_triple (user_id, target_id, target_type),
  KEY ngx_idx_likes_target (target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_notifications (
  id         CHAR(36)   NOT NULL PRIMARY KEY,
  user_id    CHAR(36)   NOT NULL,
  type       VARCHAR(24) NOT NULL DEFAULT 'message',
  title      VARCHAR(200) NOT NULL,
  body       VARCHAR(500) NULL,
  ref_id     CHAR(36)   NULL,
  `read`     TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_notifications_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- WebMesh ledger
CREATE TABLE IF NOT EXISTS ng_block_queue (
  id         CHAR(36)   NOT NULL PRIMARY KEY,
  kind       VARCHAR(16) NOT NULL DEFAULT 'chat',
  ref_id     VARCHAR(64) NOT NULL,
  payload    JSON       NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_queue_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ng_blocks (
  id          CHAR(36)    NOT NULL PRIMARY KEY,
  user_id     CHAR(36)    NOT NULL,
  blocked_id  CHAR(36)    NOT NULL,
  reason      VARCHAR(200) NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_blocks_pair (user_id, blocked_id),
  KEY ngx_blocks_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wm_blocks (
  height      BIGINT      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  hash        CHAR(64)    NOT NULL,
  prev_hash   CHAR(64)    NOT NULL,
  tx_hash     CHAR(64)    NOT NULL,
  merkle_root CHAR(64)    NOT NULL,
  shard_id    VARCHAR(24) NOT NULL,
  node_id     VARCHAR(48) NOT NULL,
  kind        VARCHAR(16) NOT NULL DEFAULT 'chat',
  ref_id      CHAR(36)    NULL,
  tx_count    INT         NOT NULL DEFAULT 1,
  size_bytes  INT         NOT NULL DEFAULT 0,
  latency_ms  INT         NOT NULL DEFAULT 0,
  sealed_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_blocks_hash (hash),
  KEY ngx_idx_blocks_shard (shard_id, height)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wm_nodes (
  id              CHAR(36)    NOT NULL PRIMARY KEY,
  name            VARCHAR(120) NOT NULL,
  region          VARCHAR(80) NOT NULL,
  city            VARCHAR(80) NOT NULL,
  country         VARCHAR(8)  NOT NULL DEFAULT 'UZ',
  provider        VARCHAR(24) NOT NULL DEFAULT 'cloudflare',
  role            VARCHAR(16) NOT NULL DEFAULT 'relay',
  status          VARCHAR(16) NOT NULL DEFAULT 'healthy',
  load_pct        DOUBLE      NOT NULL DEFAULT 0,
  capacity_users  INT         NOT NULL DEFAULT 250,
  users_served    INT         NOT NULL DEFAULT 0,
  shards          JSON        NULL,
  latency_ms      INT         NOT NULL DEFAULT 12,
  uptime_pct      DOUBLE      NOT NULL DEFAULT 99.98,
  x               DOUBLE      NOT NULL DEFAULT 0.5,
  y               DOUBLE      NOT NULL DEFAULT 0.5,
  last_ping       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_nodes_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wm_network_meta (
  id               INT     NOT NULL PRIMARY KEY,
  simulated_users  INT     NOT NULL DEFAULT 0,
  simulated_calls  INT     NOT NULL DEFAULT 0,
  epoch            INT     NOT NULL DEFAULT 1,
  consensus        VARCHAR(80) NOT NULL DEFAULT 'WebMesh BFT · v3',
  version          VARCHAR(40) NOT NULL DEFAULT '50gram/1.1.0',
  updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- MediaGrid TURN / WebRTC
CREATE TABLE IF NOT EXISTS turn_nodes (
  id                  CHAR(36)    NOT NULL PRIMARY KEY,
  name                VARCHAR(120) NOT NULL,
  host                VARCHAR(190) NOT NULL,
  port                INT         NOT NULL DEFAULT 3478,
  transport           VARCHAR(8)  NOT NULL DEFAULT 'turn',
  protocol            VARCHAR(8)  NOT NULL DEFAULT 'udp',
  region              VARCHAR(80) NOT NULL,
  city                VARCHAR(80) NOT NULL,
  country             VARCHAR(8)  NOT NULL DEFAULT 'UZ',
  zone                VARCHAR(32) NOT NULL DEFAULT 'uz-east',
  provider            VARCHAR(24) NOT NULL DEFAULT 'cloudflare',
  status              VARCHAR(16) NOT NULL DEFAULT 'online',
  score               DOUBLE      NOT NULL DEFAULT 100,
  failures            INT         NOT NULL DEFAULT 0,
  load_pct            DOUBLE      NOT NULL DEFAULT 0,
  capacity_concurrent INT         NOT NULL DEFAULT 400,
  soft_limit          INT         NOT NULL DEFAULT 320,
  hard_limit          INT         NOT NULL DEFAULT 420,
  active_sessions     INT         NOT NULL DEFAULT 0,
  peak_sessions       INT         NOT NULL DEFAULT 0,
  bitrate_kbps        INT         NOT NULL DEFAULT 0,
  rtt_ms              INT         NOT NULL DEFAULT 18,
  loss_pct            DOUBLE      NOT NULL DEFAULT 0,
  ewma_rtt_ms         DOUBLE      NOT NULL DEFAULT 0,
  ewma_loss_pct       DOUBLE      NOT NULL DEFAULT 0,
  priority            INT         NOT NULL DEFAULT 10,
  secret_ref          VARCHAR(64) NOT NULL DEFAULT 'MEDIAGRID_TURN_SECRET',
  x                   DOUBLE      NOT NULL DEFAULT 0.5,
  y                   DOUBLE      NOT NULL DEFAULT 0.5,
  last_failure_at     DATETIME(3) NULL,
  last_ping           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_turn_status (status, score)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rtc_sessions (
  id             CHAR(36)   NOT NULL PRIMARY KEY,
  chat_id        CHAR(36)   NULL,
  kind           VARCHAR(12) NOT NULL DEFAULT 'video',
  caller_id      CHAR(36)   NOT NULL,
  callee_id      CHAR(36)   NULL,
  status         VARCHAR(12) NOT NULL DEFAULT 'ringing',
  relay_id       CHAR(36)   NULL,
  candidate_type VARCHAR(16) NULL,
  ice_state      VARCHAR(16) NOT NULL DEFAULT 'new',
  conn_state     VARCHAR(16) NOT NULL DEFAULT 'new',
  bytes_sent     BIGINT     NOT NULL DEFAULT 0,
  bytes_recv     BIGINT     NOT NULL DEFAULT 0,
  avg_rtt_ms     INT        NOT NULL DEFAULT 0,
  avg_loss_pct   DOUBLE     NOT NULL DEFAULT 0,
  avg_jitter_ms  DOUBLE     NOT NULL DEFAULT 0,
  peak_kbps      INT        NOT NULL DEFAULT 0,
  avg_fps        DOUBLE     NOT NULL DEFAULT 0,
  heals          INT        NOT NULL DEFAULT 0,
  restarts       INT        NOT NULL DEFAULT 0,
  reconnects     INT        NOT NULL DEFAULT 0,
  freezes        INT        NOT NULL DEFAULT 0,
  policy_level   VARCHAR(4) NOT NULL DEFAULT 'L0',
  last_advice    JSON       NULL,
  relay_history  JSON       NULL,
  resync_token   VARCHAR(64) NULL,
  quality        INT        NOT NULL DEFAULT 100,
  started_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  answered_at    DATETIME(3) NULL,
  ended_at       DATETIME(3) NULL,
  ended_reason   VARCHAR(120) NULL,
  block_hash     CHAR(64)   NULL,
  KEY ngx_idx_rtc_callee (callee_id, status),
  KEY ngx_idx_rtc_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rtc_events (
  id         CHAR(36)  NOT NULL PRIMARY KEY,
  call_id    CHAR(36)  NOT NULL,
  user_id    CHAR(36)  NULL,
  type       VARCHAR(16) NOT NULL DEFAULT 'stats',
  payload    JSON      NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_rtc_events_call (call_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rtc_signals (
  id         BIGINT      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  call_id    CHAR(36)    NOT NULL,
  user_id    CHAR(36)    NULL,
  to_user_id CHAR(36)    NULL,
  kind       VARCHAR(20) NOT NULL,
  payload    JSON        NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ngx_idx_rtc_signals_call (call_id, id),
  KEY ngx_idx_rtc_signals_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO wm_network_meta (id, simulated_users, simulated_calls, epoch)
VALUES (1, 0, 0, 1)
ON DUPLICATE KEY UPDATE id = id;

-- ============================================================================
-- 4-bosqich TASK 4: hot-path index'lari (idempotent, xavfsiz qayta ishga tushadi)
-- ============================================================================
CREATE INDEX IF NOT EXISTS ngx_messages_chat_id ON ng_messages (chat_id, id);
CREATE INDEX IF NOT EXISTS ngx_chat_members_user_read ON ng_chat_members (user_id, last_read_at);
CREATE INDEX IF NOT EXISTS ngx_chats_type_created ON ng_chats (type, created_at);
CREATE INDEX IF NOT EXISTS ngx_chats_owner_created ON ng_chats (owner_id, created_at);
CREATE INDEX IF NOT EXISTS ngx_blocks_reverse ON ng_blocks (blocked_id, user_id);
CREATE INDEX IF NOT EXISTS ngx_sessions_user_expires ON ng_sessions (user_id, expires_at);

-- TASK 13: client message dedupe (NULL client_message_id qatorlar toqnashmaydi)
CREATE UNIQUE INDEX IF NOT EXISTS ngx_messages_client_dedupe ON ng_messages (chat_id, sender_id, client_message_id);

-- ============================================================================
--  Spider Mesh — storage control plane (TASK 2, 2026-12-06)
--  Faqat metadata: TiDB ichida binary media YO'Q (master-prompt 8-bq).
--  Bosh nusxalar R2'da; bu jadvallar manifest, tugun va replika holati.
-- ============================================================================

-- ------------------------------------------------------------- storage objects
CREATE TABLE IF NOT EXISTS ng_storage_objects (
  id                 CHAR(36)     NOT NULL PRIMARY KEY,
  owner_id           CHAR(36)     NOT NULL,
  object_type        VARCHAR(24)  NOT NULL,
  mime_type          VARCHAR(120) NOT NULL,
  byte_size          BIGINT       NOT NULL,
  content_hash       CHAR(64)     NOT NULL,
  encryption         VARCHAR(24)  NOT NULL DEFAULT 'aes-256-gcm',
  key_envelope       TEXT         NULL,
  r2_key             VARCHAR(512) NULL,
  r2_state           VARCHAR(24)  NOT NULL DEFAULT 'present',
  retention_class    VARCHAR(24)  NOT NULL DEFAULT 'standard',
  replication_target INT          NOT NULL DEFAULT 0,
  verified_replicas  INT          NOT NULL DEFAULT 0,
  status             VARCHAR(24)  NOT NULL DEFAULT 'uploading',
  last_accessed_at   DATETIME(3)  NULL,
  delete_after       DATETIME(3)  NULL,
  created_at         DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_storage_hash_owner (owner_id, content_hash),
  KEY ngx_storage_state_access (r2_state, last_accessed_at),
  KEY ngx_storage_retention_delete (retention_class, delete_after)
);

-- ------------------------------------------------------------- chunk manifests
CREATE TABLE IF NOT EXISTS ng_storage_chunks (
  id           CHAR(36)     NOT NULL PRIMARY KEY,
  object_id    CHAR(36)     NOT NULL,
  chunk_index  INT          NOT NULL,
  byte_start   BIGINT       NOT NULL,
  byte_end     BIGINT       NOT NULL,
  byte_size    INT          NOT NULL,
  cipher_hash  CHAR(64)     NOT NULL,
  nonce        VARCHAR(64)  NOT NULL,
  created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_chunks_object_index (object_id, chunk_index),
  KEY ngx_chunks_hash (cipher_hash)
);

-- ------------------------------------------------------------- device nodes
CREATE TABLE IF NOT EXISTS ng_mesh_nodes (
  id                CHAR(36)     NOT NULL PRIMARY KEY,
  user_id           CHAR(36)     NOT NULL,
  device_id         VARCHAR(80)  NOT NULL,
  public_key        TEXT         NOT NULL,
  platform          VARCHAR(24)  NOT NULL,
  enabled           TINYINT(1)   NOT NULL DEFAULT 0,
  wifi_only         TINYINT(1)   NOT NULL DEFAULT 1,
  charging_only     TINYINT(1)   NOT NULL DEFAULT 1,
  quota_bytes       BIGINT       NOT NULL,
  used_bytes        BIGINT       NOT NULL DEFAULT 0,
  reliability_score INT          NOT NULL DEFAULT 50,
  last_seen_at      DATETIME(3)  NULL,
  disabled_at       DATETIME(3)  NULL,
  created_at        DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_mesh_node_device (user_id, device_id),
  KEY ngx_mesh_node_available (enabled, last_seen_at, reliability_score)
);

-- ------------------------------------------------------------- chunk replicas
CREATE TABLE IF NOT EXISTS ng_mesh_replicas (
  id                CHAR(36)     NOT NULL PRIMARY KEY,
  chunk_id          CHAR(36)     NOT NULL,
  node_id           CHAR(36)     NOT NULL,
  state             VARCHAR(24)  NOT NULL DEFAULT 'assigned',
  verified_at       DATETIME(3)  NULL,
  last_confirmed_at DATETIME(3)  NULL,
  failure_count     INT          NOT NULL DEFAULT 0,
  created_at        DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY ngx_replica_chunk_node (chunk_id, node_id),
  KEY ngx_replica_node_state (node_id, state),
  KEY ngx_replica_chunk_state (chunk_id, state)
);

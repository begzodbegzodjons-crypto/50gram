-- 4-bosqich TASK 4: hot-path index'lari (2026-12-06)
-- Har biri idempotent: qayta ishga tushirish xavfsiz (CREATE INDEX IF NOT EXISTS).
CREATE INDEX IF NOT EXISTS ngx_messages_chat_id ON ng_messages (chat_id, id);
CREATE INDEX IF NOT EXISTS ngx_chat_members_user_read ON ng_chat_members (user_id, last_read_at);
CREATE INDEX IF NOT EXISTS ngx_chats_type_created ON ng_chats (type, created_at);
CREATE INDEX IF NOT EXISTS ngx_chats_owner_created ON ng_chats (owner_id, created_at);
CREATE INDEX IF NOT EXISTS ngx_blocks_reverse ON ng_blocks (blocked_id, user_id);
CREATE INDEX IF NOT EXISTS ngx_sessions_user_expires ON ng_sessions (user_id, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS ngx_messages_client_dedupe ON ng_messages (chat_id, sender_id, client_message_id);

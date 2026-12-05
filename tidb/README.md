# TiDB Cloud ulanishi

1. TiDB Cloud Serverless klasterini yarating (region: Singapore / Frankfurt).
2. `DATABASE_URL` ni DSN bilan almashtiring (`?sslmode=verify-full` majburiy).
3. Migratsiya: `bash tidb/migrate.sh`
4. Ishlab chiqarishda: GitHub Secrets → `TIDB_DSN`; deploy workflow o'zi push qiladi.

Shard tavsiyalari (yuqori yuklama uchun):
- `messages`, `posts`, `rtc_signals` — `SHARD_ROW_ID_BITS = 4`, `AUTO_RANDOM`
- Ledger jadvallari (`blocks`) — faqat INSERT, UPDATE/DELETE role darajasida taqiqlangan

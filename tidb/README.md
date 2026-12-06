# TiDB Cloud ulanishi

1. TiDB Cloud Serverless klasterini yarating (region: Singapore / Frankfurt).
2. `TIDB_DATABASE_URL` ni DSN bilan almashtiring (faqat `mysql://` — MySQL wire protokoli).
3. Migratsiya: `bash tidb/migrate.sh`
4. Ishlab chiqarishda: GitHub Secrets → `TIDB_DATABASE_URL`; deploy workflow o'zi push qiladi.

Shard tavsiyalari (yuqori yuklama uchun):
- `messages`, `posts`, `rtc_signals` — `SHARD_ROW_ID_BITS = 4`, `AUTO_RANDOM`
- Ledger jadvallari (`blocks`) — faqat INSERT, UPDATE/DELETE role darajasida taqiqlangan

#!/usr/bin/env bash
# DEPRECATED — eski PostgreSQL/VPS (docker-compose) deploy pipeline.
#
# 50gram endi TiDB Cloud (MySQL protokoli) + Cloudflare Workers'da ishlaydi:
#   - deploy: GitHub Actions → .github/workflows/deploy.yml (OpenNext → Workers)
#   - migratsiya: bash tidb/migrate.sh  (TIDB_DATABASE_URL=mysql://… kerak)
#   - sirlar: GitHub Actions Secrets + `wrangler secret put`
#
# pg_dump asosidagi zaxira pipeline TiDB MySQL DSN bilan ishlamaydi va
# o'chirildi (git tarixida saqlanadi: legacy-pre-migration branch).
set -euo pipefail
echo "❌ deploy.sh eskirgan: PostgreSQL/VVS pipeline olib tashlandi."
echo "   Yangi yo'l: git push → GitHub Actions (deploy.yml) yoki"
echo "   TIDB_DATABASE_URL=mysql://… bash tidb/migrate.sh && npm run deploy"
exit 1

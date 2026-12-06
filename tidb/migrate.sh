#!/usr/bin/env bash
# TiDB Cloud — sxemani qo'llash (CI/CD ichida ham ishlatiladi)
set -euo pipefail
TIDB_DATABASE_URL="${TIDB_DATABASE_URL:-${DATABASE_URL:-}}"
if [ -z "${TIDB_DATABASE_URL}" ]; then
  echo "❌ TIDB_DATABASE_URL (mysql://… — TiDB Cloud DSN) kerak. Postgres protokoli qabul qilinmaydi." >&2
  exit 1
fi
export TIDB_DATABASE_URL
if [[ "${TIDB_DATABASE_URL}" == postgres* ]]; then
  echo "❌ TIDB_DATABASE_URL mysql:// bo'lishi kerak — TiDB postgres protokolini qo'llab-quvvatlamaydi." >&2
  exit 1
fi
echo "→ TiDB Cloud (MySQL protokoli): xavfsiz idempotent DDL"
# drizzle-kit push --force O'RNIGA: faqat CREATE TABLE IF NOT EXISTS / CREATE INDEX
# bayonlari (scripts/tidb-migrate-safe.mjs). DROP/ALTER/DELETE YO'Q — production
# ma'lumotlari hech qachon kamaymaydi. Sxema farqlarini qo'lda ko'rish kerak bo'lsa:
#   TIDB_DATABASE_URL='mysql://…' npx drizzle-kit push (force'siz, interaktiv)
node scripts/tidb-migrate-safe.mjs
echo "→ Sxema qo'llandi. Ledger jadvallari INSERT-only rejimida."

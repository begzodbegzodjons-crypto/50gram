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
echo "→ TiDB Cloud (MySQL protokoli): sxema tekshirilmoqda"
npx drizzle-kit push --force
echo "→ Sxema qo'llandi. Ledger jadvallari INSERT-only rejimida."

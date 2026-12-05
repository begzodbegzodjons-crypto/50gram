#!/usr/bin/env bash
# TiDB Cloud — sxemani qo'llash (CI/CD ichida ham ishlatiladi)
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL (TiDB DSN) kerak}"
echo "→ TiDB Cloud: sxema tekshirilmoqda"
npx drizzle-kit push --force
echo "→ Sxema qo'llandi. Ledger jadvallari INSERT-only rejimida."

#!/usr/bin/env bash
# ============================================================================
#  50gram — BIRTA BUYRUQLI DEPLOY (GitHub → TiDB Cloud → Cloudflare)
#  Ma'lumotlar SAQLANADI: migratsiya faqat QO'SHADI (additive), hech narsa
#  o'chirilmaydi. R2 hotira, TURN realm/secret va eski yozishmalar tegilmaydi.
#
#  Kerakli muhit o'zgaruvchilari (yoki .env):
#    TIDB_DSN                – TiDB Cloud DSN (sslmode=verify-full)
#    CLOUDFLARE_API_TOKEN    – Pages/Workers deploy tokeni
#    CLOUDFLARE_ACCOUNT_ID   – hisob ID
#    OWNER_KEY               – Vault kaliti
#    TURN_STATIC_AUTH_SECRET – MediaGrid TURN HMAC siri (ESKISI bilan bir xil!)
#    GITHUB_REMOTE           – git@github.com:<org>/50gram.git
#
#  Ishlatish:
#    bash scripts/deploy.sh                 # to'liq deploy
#    bash scripts/deploy.sh --dry-run       # tekshiruv, o'zgartirmaydi
#    bash scripts/deploy.sh --skip-git      # faqat TiDB + Cloudflare
# ============================================================================
set -euo pipefail

DRY=0; SKIP_GIT=0
for a in "$@"; do case "$a" in --dry-run) DRY=1;; --skip-git) SKIP_GIT=1;; esac; done

G='\033[0;32m'; R='\033[0;31m'; Y='\033[1;33m'; C='\033[0;36m'; N='\033[0m'
stage(){ echo -e "\n${C}━━━ $1 ━━━${N}"; }
ok(){ echo -e "${G}✓${N} $1"; }
warn(){ echo -e "${Y}!${N} $1"; }
die(){ echo -e "${R}✗ $1${N}"; exit 1; }
run(){ if [ "$DRY" = "1" ]; then echo -e "${Y}[dry-run]${N} $*"; else eval "$@"; fi; }

PROJECT="${CF_PROJECT:-gram50}"
TS=$(date +%Y%m%d-%H%M%S)
mkdir -p backups

# ---------------------------------------------------------------- 0. PREFLIGHT
stage "0/9  Preflight — muhit va qurollar"
[ -f .env ] && set -a && . ./.env && set +a
: "${TIDB_DSN:=${DATABASE_URL:-}}"
for v in TIDB_DSN OWNER_KEY TURN_STATIC_AUTH_SECRET; do
  [ -n "${!v:-}" ] || die "$v o'rnatilmagan (deploy to'xtatildi — ma'lumot xavfsizligi uchun)"
done
for t in node npm git pg_dump; do command -v $t >/dev/null || die "$t topilmadi"; done
command -v npx >/dev/null || die "npx topilmadi"
ok "Muhit tayyor (loyiha: $PROJECT)"

# ---------------------------------------------------------------- 1. BACKUP
stage "1/9  Zaxira nusxa (TiDB → backups/)"
run "pg_dump \"$TIDB_DSN\" --schema-only --no-owner -f backups/schema-$TS.sql"
run "pg_dump \"$TIDB_DSN\" --data-only --no-owner -t users -t messages -t chats -t chat_members -t posts -t contacts -t turn_nodes -f backups/data-$TS.sql.gz --compress=9 || pg_dump \"$TIDB_DSN\" --data-only --no-owner -t users -t messages -t chats -t chat_members -t posts -t contacts -t turn_nodes -f backups/data-$TS.sql"
ok "Zaxira: backups/schema-$TS.sql, backups/data-$TS.sql(.gz)"

# ---------------------------------------------------------------- 2. BEFORE
stage "2/9  Mavjud ma'lumotlarni qayd etish"
DATABASE_URL="$TIDB_DSN" node scripts/preflight-data-check.mjs

# ---------------------------------------------------------------- 3. VALIDATE
stage "3/9  Lokal validatsiya (typegen → tsc → build)"
run "npx next typegen"
run "npx tsc --noEmit --pretty false"
run "npm run build"
ok "Build muvaffaqiyatli"

# ---------------------------------------------------------------- 4. SCHEMA
stage "4/9  TiDB Cloud — sxema (FAQAT QO'SHUVCHI migratsiya)"
warn "--force ISHLATILMAYDI: mavjud ustun/jadval o'chirilmaydi, faqat yangisi qo'shiladi"
run "DATABASE_URL=\"$TIDB_DSN\" npx drizzle-kit push"

# ---------------------------------------------------------------- 5. IMPORT
stage "5/9  Legacy import (idempotent — 1000+ foydalanuvchi bo'lsa ISHLAMAYDI)"
if [ -f dump/users.ndjson ]; then
  run "DATABASE_URL=\"$TIDB_DSN\" node scripts/import-legacy.mjs --users dump/users.ndjson --messages ${MESSAGES_DUMP:-dump/messages.ndjson}"
else
  warn "dump/users.ndjson topilmadi — tashqi import o'tkazib yuborildi (ichki himoya: users>=1000 bo'lsa import ishlamaydi)"
fi

# ---------------------------------------------------------------- 6. VERIFY
stage "6/9  Ma'lumotlar saqlanganini tasdiqlash"
run "DATABASE_URL=\"$TIDB_DSN\" node scripts/preflight-data-check.mjs --after"

# ---------------------------------------------------------------- 7. SECRETS
stage "7/9  Cloudflare sirlari"
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ] && [ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  command -v wrangler >/dev/null || run "npm i -g wrangler"
  for kv in "DATABASE_URL=$TIDB_DSN" "OWNER_KEY=$OWNER_KEY" "TURN_STATIC_AUTH_SECRET=$TURN_STATIC_AUTH_SECRET"; do
    run "printf '%s' \"${kv#*=}\" | wrangler pages secret put \"${kv%%=*}\" --project-name=$PROJECT"
  done
  ok "Sirlar yangilandi (DATABASE_URL, OWNER_KEY, TURN_STATIC_AUTH_SECRET)"
else
  warn "CLOUDFLARE_API_TOKEN/ACCOUNT_ID yo'q — sir bosqichi o'tkazib yuborildi"
fi

# ---------------------------------------------------------------- 8. DEPLOY
stage "8/9  Cloudflare Pages deploy (eski fayllar almashtiriladi, R2 tegilmaydi)"
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ]; then
  run "CLOUDFLARE_API_TOKEN=\"$CLOUDFLARE_API_TOKEN\" CLOUDFLARE_ACCOUNT_ID=\"${CLOUDFLARE_ACCOUNT_ID:-}\" wrangler pages project create $PROJECT --production-branch=main || true"
  run "CLOUDFLARE_API_TOKEN=\"$CLOUDFLARE_API_TOKEN\" CLOUDFLARE_ACCOUNT_ID=\"${CLOUDFLARE_ACCOUNT_ID:-}\" wrangler pages deploy . --project-name=$PROJECT --branch=main"
  ok "Deploy qilindi: https://$PROJECT.pages.dev"
else
  warn "Token yo'q — deploy o'tkazib yuborildi (quruq rejim)"
fi

# ---------------------------------------------------------------- 9. GATE
stage "9/9  Health gate + self-test (muvoqqiyatsiz bo'lsa ROLLBACK)"
APP_URL="${APP_URL:-https://$PROJECT.pages.dev}"
if [ "$DRY" = "0" ]; then
  sleep 8
  if curl -sf "$APP_URL/api/health" | python3 -c "import sys,json;d=json.load(sys.stdin);print('status:',d['status'],'|',d['summary']['healthy'],'/',d['summary']['total'],'modul');sys.exit(0 if d['ok'] else 1)"; then
    ok "Health gate o'tdi"
  else
    warn "Health gate YIQILDI → rollback"
    wrangler pages deployment rollback --project-name=$PROJECT || true
    die "Deploy bekor qilindi. Ma'lumotlar saqlangan (zaxira: backups/data-$TS.sql)"
  fi
  BASE_URL="$APP_URL" node scripts/selftest.mjs || { warn "Self-test yiqildi → rollback"; wrangler pages deployment rollback --project-name=$PROJECT || true; die "Deploy bekor qilindi"; }
fi

if [ "$SKIP_GIT" = "0" ] && [ -n "${GITHUB_REMOTE:-}" ]; then
  stage "GitHub push"
  run "git add -A && git commit -m 'deploy: 50gram $TS' --allow-empty && git push origin main"
fi

echo -e "\n${G}✅ DEPLOY YAKUNLANDI${N} — $APP_URL"
echo "   Zaxira: backups/schema-$TS.sql, backups/data-$TS.sql"
echo "   Eski dastur fayllari Pages'da almashtirildi; R2 media, TiDB yozuvlari va TURN sozlamalari SAQLANDI."

#!/usr/bin/env bash
# ============================================================================
#  50gram — VPS'ga BIR BUYRUQLI o'rnatish (www.50gram.uz uchun)
#  Ubuntu/Debian. Docker + Postgres + ilova + TURN relay'ni ko'taradi,
#  eski TiDB ma'lumotlarini ko'chiradi va cutover buyrug'ini chiqaradi.
#
#  Kerakli o'zgaruvchilar (yoki interaktiv so'raladi):
#    GH_TOKEN                – GitHub token (repo yopiq bo'lsa)
#    TIDB_DATABASE_URL       – mysql://… (eski ma'lumotlarni ko'chirish uchun)
#    OWNER_KEY               – Vault kaliti
#    TURN_STATIC_AUTH_SECRET – TURN siri (eski qiymat bilan bir xil qoldiring)
#    R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET
#    APP_DOMAIN              – www.50gram.uz
# ============================================================================
set -euo pipefail
G='\033[0;32m'; Y='\033[1;33m'; R='\033[0;31m'; N='\033[0m'
say(){ echo -e "${G}→${N} $1"; }
warn(){ echo -e "${Y}!${N} $1"; }
die(){ echo -e "${R}✗ $1${N}"; exit 1; }

APP_DIR="${APP_DIR:-/opt/50gram}"
BRANCH="${BRANCH:-v2}"
REPO="${REPO:-begzodbegzodjons-crypto/50gram}"
PORT="${PORT:-3000}"

say "1/7  Docker tekshiruvi"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
fi
docker compose version >/dev/null 2>&1 || die "docker compose plugin yo'q"

say "2/7  Kodni olish ($REPO@$BRANCH)"
mkdir -p "$APP_DIR" && cd "$APP_DIR"
if [ -d .git ]; then git fetch origin "$BRANCH" && git checkout "$BRANCH" && git reset --hard "origin/$BRANCH";
else
  URL="https://github.com/$REPO.git"
  [ -n "${GH_TOKEN:-}" ] && URL="https://x-access-token:${GH_TOKEN}@github.com/$REPO.git"
  git clone -b "$BRANCH" "$URL" . || die "clone muvaffaqiyatsiz (repo yopiq bo'lsa GH_TOKEN bering)"
fi

say "3/7  .env yaratish"
: "${OWNER_KEY:?OWNER_KEY kerak}"; : "${TURN_STATIC_AUTH_SECRET:?TURN_STATIC_AUTH_SECRET kerak}"
PGPASS="${PG_PASSWORD:-$(openssl rand -hex 16)}"
cat > .env <<ENVEOF
POSTGRES_PASSWORD=$PGPASS
DATABASE_URL=postgresql://postgres:$PGPASS@db:5432/app_db
OWNER_KEY=$OWNER_KEY
TURN_STATIC_AUTH_SECRET=$TURN_STATIC_AUTH_SECRET
R2_ACCOUNT_ID=${R2_ACCOUNT_ID:-}
R2_ACCESS_KEY_ID=${R2_ACCESS_KEY_ID:-}
R2_SECRET_ACCESS_KEY=${R2_SECRET_ACCESS_KEY:-}
R2_BUCKET=${R2_BUCKET:-50gram-files}
PORT=$PORT
ENVEOF
chmod 600 .env; say "   .env tayyor (parol: $PGPASS — saqlab qo'ying)"

say "4/7  Konteynerlarni ko'tarish (web + db + turn)"
docker compose up -d --build
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null && break; sleep 2; done
curl -sf "http://127.0.0.1:$PORT/api/health" | python3 -c "import sys,json;d=json.load(sys.stdin);print('   health:',d['status'],d['summary']['healthy'],'/',d['summary']['total'])" || die "ilova ishga tushmadi"

say "5/7  Eski TiDB ma'lumotlarini ko'chirish"
if [ -n "${TIDB_DATABASE_URL:-}" ]; then
  set -a; . ./.env; set +a
  DATABASE_URL="postgresql://postgres:$PGPASS@127.0.0.1:$((PORT+0))/app_db" node scripts/preflight-data-check.mjs || true
  TIDB_DATABASE_URL="$TIDB_DATABASE_URL" DATABASE_URL="postgresql://postgres:$PGPASS@db:5432/app_db" \
    docker compose exec -T web node scripts/import-tidb.mjs || warn "import xatosi — loglarni ko'ring"
else
  warn "TIDB_DATABASE_URL berilmadi — ichki legacy to'plam ishlatiladi (keyin import qilish mumkin)"
fi

say "6/7  Funksional test"
BASE_URL="http://127.0.0.1:$PORT" node scripts/selftest.mjs || warn "ba'zi testlar yiqildi"

say "7/7  HTTPS reverse proxy (Caddy) — v2.50gram.uz darhol ishlaydi"
DOMAIN="${APP_DOMAIN:-v2.50gram.uz}"
if ! command -v caddy >/dev/null; then
  (apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl >/dev/null 2>&1 || true)
  curl -fsSL "https://dl.cloudsmith.io/public/caddy/stable/gpg.key" | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg 2>/dev/null || true
  echo "deb [signed-by=/usr/share/keyrings/caddy-stable-archive-keyring.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main" > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q >/dev/null 2>&1 && apt-get install -y -q caddy >/dev/null 2>&1 || warn "caddy o'rnatilmadi — nginx bilan o'zingiz sozlang"
fi
if command -v caddy >/dev/null; then
  cat > /etc/caddy/Caddyfile <<CADDYEOF
$DOMAIN {
	reverse_proxy 127.0.0.1:$PORT {
		transport http { versions h2c }
	}
	encode gzip zstd
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Frame-Options SAMEORIGIN
		Referrer-Policy strict-origin-when-cross-origin
	}
}
CADDYEOF
  systemctl reload caddy 2>/dev/null || systemctl restart caddy 2>/dev/null || true
  sleep 3
  say "   https://$DOMAIN tayyor (Caddy Let's Encrypt sertifikatini o'zi oladi)"
fi

say "8/8  Cutover (www.50gram.uz → shu server)"
cat <<CUT

  A) https://${APP_DOMAIN:-v2.50gram.uz} — yangi ilova ishlayapti (DNS grey-cloud, Worker chetlab o'tilgan)

  B) Production'ga o'tkazish: Cloudflare Worker route'ni o'chiring (trafik DNS A yozuviga — shu VPS'ga o'tadi):
     CF=https://api.cloudflare.com/client/v4
     Z=76c80bed6fd4c447f45b7796a38d6e67
     curl -s -H "Authorization: Bearer \$CF_TOKEN" "\$CF/zones/\$Z/workers/routes"
     curl -s -X DELETE -H "Authorization: Bearer \$CF_TOKEN" "\$CF/zones/\$Z/workers/routes/<ROUTE_ID>"

  C) Tekshiruv:  curl -I https://${APP_DOMAIN:-www.50gram.uz}   → yangi ilova javob berishi kerak

  ROLLBACK (1 chaqirim):
     curl -s -X POST -H "Authorization: Bearer \$CF_TOKEN" -H "Content-type: application/json" \\
       "\$CF/zones/\$Z/workers/routes" -d '{"pattern":"50gram.uz/*","script":"50gram"}'
CUT
echo -e "${G}✅ O'rnatish yakunlandi${N} — $APP_DIR"

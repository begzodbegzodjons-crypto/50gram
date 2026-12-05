# 50gram.uz — nol-to'xtovli cutover runbooki

## Hozirgi holat (2026-12-05 tekshirilgan)

```
Zone:      50gram.uz  (id: 76c80bed6fd4c447f45b7796a38d6e67, status: active)
DNS:       A 50gram.uz → 45.138.159.4 (proxied) · CNAME www → 50gram.uz
Routes:    50gram.uz/*   → Worker "50gram"
           *.50gram.uz/* → Worker "50gram"
Worker bindinglari: TIDB_DATABASE_URL, DATABASE_URL, JWT_SECRET, VAULT_MASTER_KEY,
                    MEDIA(R2:50gram-files), REALTIME+SIGNAL (Durable Object),
                    TURN_URLS/USERNAME/CREDENTIAL/KEY_ID/KEY_TOKEN (Cloudflare TURN),
                    VAPID_*, ADMIN_*, CF_API_TOKEN, ASSETS, APP_NAME, VERSION
R2:        50gram, 50gram-files (← media shu yerda), messenger-media
Pages:     oshxona-pos-pro (eski) · gram50-v2 (YANGI, bo'sh — deploy uchun tayyor)
GitHub:    begzodbegzodjons-crypto/50gram → branch `v2` = yangi ilova
```

> Cloudflare sir **qiymatlarini** qaytarmaydi: `TIDB_DATABASE_URL` va boshqa secret'larni
> faqat dashboard'dan yoki yangi qiymat bilan `wrangler secret put` orqali o'rnatish mumkin.

---

## A variant — VPS + Docker (eng tez, port talab qilmaydi)

Yangi ilova PostgreSQL'da ishlaydi. VPS (`45.138.159.4`) da Postgres + ilova + TURN konteynerlari:

```bash
# 1. VPS'da
git clone -b v2 https://github.com/begzodbegzodjons-crypto/50gram.git && cd 50gram
cat > .env <<'ENVEOF'
DATABASE_URL=postgresql://gram50:<PAROL>@db:5432/app_db
OWNER_KEY=<vault kaliti>
TURN_STATIC_AUTH_SECRET=<eski TURN siri bilan bir xil qoldiring>
R2_ACCOUNT_ID=2f0715f0c066a682899cb2871f197fb0
R2_ACCESS_KEY_ID=<R2 key id>
R2_SECRET_ACCESS_KEY=<R2 secret>
R2_BUCKET=50gram-files
ENVEOF
docker compose up -d --build          # gram50-web :3000, gram50-db :5432, gram50-turn

# 2. Eski TiDB ma'lumotlarini ko'chirish (1148 user, 2492+5129 xabar, 552 media)
TIDB_DATABASE_URL='mysql://…:4000/…' DATABASE_URL='postgresql://…' \
  node scripts/import-tidb.mjs --dry-run
TIDB_DATABASE_URL='mysql://…:4000/…' DATABASE_URL='postgresql://…' \
  node scripts/import-tidb.mjs

# 3. Tekshiruv
curl -s http://127.0.0.1:3000/api/health      # 14/14 modul
BASE_URL=http://127.0.0.1:3000 node scripts/selftest.mjs   # 54/54
```

Nginx/Caddy reverse proxy (443 → 3000) so'ng **cutover**:

```bash
# Worker route'ni o'chirish → trafik DNS A yozuviga (VPS) o'tadi
CF="https://api.cloudflare.com/client/v4"; Z=76c80bed6fd4c447f45b7796a38d6e67
curl -s -H "Authorization: Bearer $CF_TOKEN" "$CF/zones/$Z/workers/routes"   # route id'larini olish
curl -s -X DELETE -H "Authorization: Bearer $CF_TOKEN" "$CF/zones/$Z/workers/routes/<ROUTE_ID>"
curl -sI https://50gram.uz | head -3        # yangi ilova javob berishi kerak
# ROLLBACK (bir chaqirim):
curl -s -X POST -H "Authorization: Bearer $CF_TOKEN" -H "Content-Type: application/json" \
  "$CF/zones/$Z/workers/routes" -d '{"pattern":"50gram.uz/*","script":"50gram"}'
```

---

## B variant — hammasi Cloudflare + TiDB'da (port talab qiladi)

1. **Sxema + ma'lumot tayyor** ✅ (MariaDB 10.11'da tekshirilgan):
   ```bash
   TIDB_DATABASE_URL='mysql://…' node scripts/tidb-bootstrap.mjs --dry-run
   TIDB_DATABASE_URL='mysql://…' node scripts/tidb-bootstrap.mjs
   ```
   - 20 jadval `CREATE … IF NOT EXISTS` (DROP yo'q), eski `nuri.*` jadvallar tegilmaydi
   - Eski CHAR(26) ID'lar saqlanadi, telefonlar `+998…` ga normallashadi,
     R2 kalitlari `/api/media?get=…` ga o'raladi, `ON DUPLICATE KEY` → takroriy ishga tushirish xavfsiz

2. **So'rovlar qatlamini MySQL'ga port qilish** (o'lchangan hajm):
   | Element | Soni | MySQL ekvivalenti |
   | --- | --- | --- |
   | `.returning()` | 14 | INSERT → keyin `SELECT` (yoki `insertId`) |
   | `ilike` | 6 | `LIKE` (TiDB utf8mb4_unicode_ci = case-insensitive) |
   | `::int/::float/::bigint` cast | 56 | `CAST(x AS SIGNED/DOUBLE)` |
   | `onConflictDoNothing` | 5 | `ON DUPLICATE KEY UPDATE id=id` |
   | `jsonb` ustun | 8 | `JSON` (DDL'da tayyor) |
   | `sql\`…\` shablon` | 102 | ko'pi mos, cast'lar tuzatiladi |
   | fayl | 23 | `src/db/schema.mysql.ts` + drizzle `mysql2`/`@tidbcloud/serverless` |

3. **Deploy**: `@opennextjs/cloudflare` → Worker `gram50-new` (eski `50gram` ga tegmasdan),
   bindinglar: `MEDIA`(R2 50gram-files), `SIGNAL`/`REALTIME` (DO), `TIDB_DATABASE_URL`.
4. **Cutover**: route'ni yangi skriptga almashtirish
   ```bash
   curl -s -X PUT -H "Authorization: Bearer $CF_TOKEN" -H "Content-Type: application/json" \
     "$CF/zones/$Z/workers/routes/<ROUTE_ID>" -d '{"pattern":"50gram.uz/*","script":"gram50-new"}'
   ```
5. **ROLLBACK**: `"script":"50gram"` qaytariladi (eski Worker joyida turgani uchun bir chaqirim).

---

## Cutover oldidan majburiy tekshiruvlar

| # | Tekshiruv | Buyruq | Mezon |
| --- | --- | --- | --- |
| 1 | Ma'lumot saqlanishi | `node scripts/preflight-data-check.mjs --after` | hech bir jadval kamaymagan |
| 2 | Modul salomatligi | `curl /api/health` | `healthy`, 14/14 |
| 3 | Funksional test | `node scripts/selftest.mjs` | 54/54 |
| 4 | R2 media | `GET /api/media?get=avatar/…` | HTTP 200 (eski fayllar ochiladi) |
| 5 | Qo'ng'iroq | MediaGrid → Doktor | score ≥ 90, admission `open` |
| 6 | Eski sayt | `curl -I https://50gram.uz` | cutover'dan keyin yangi ilova |

## Xavfsizlik eslatmalari
- Chat'da oshkor bo'lgan tokenlarni **aylantiring**: CF API token, R2 keys, GitHub PAT.
- `TURN_STATIC_AUTH_SECRET` ni eskisi bilan bir xil qoldiring → mavjud mandatlar ishlashda davom etadi.
- Eski Worker (`50gram`) va R2 bucketlarini **o'chirmang** — rollback yo'li shular orqali.

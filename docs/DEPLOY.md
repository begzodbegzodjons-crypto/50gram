# 50gram — deploy bo‘yicha qo‘llanma 🇺🇿

> **Ishlab chiqarish (2026-11-28):** yangi ilova eski `50gram` Worker'i ustiga deploy qilingan,
> `50gram.uz` domeni shu Worker'ga bog'liq. Ma'lumotlar eski `nuri` sxemasida qoladi; yangi
`nuri` jadvallariga hech qanday o'chirish/o'zgartirish kiritilmaydi. Cutover tartibi va tasdiqlangan
sonlar uchun [docs/MIGRATION.md](./MIGRATION.md) ga qarang. Quyidagi bo'lim **yangi, bo'sh** muhit
 uchun umumiy ma'lumot bo'lib, jonli bazaga qo'llanilmaydi.

Ushbu hujjat **TiDB Cloud Serverless** + **Cloudflare Workers/Pages** asosida ishlab chiqarish muhitini
nol dan sozlash tartibini tavsiflaydi. Barcha buyruqlar repository ildizidan (`package.json` bor joydan) bajariladi.

> Hajmli o‘zgarishlardan oldin `npm run typecheck` va `npm run build` bajaring.
> **Ma’lumotlar bazasi migratsiyasi CI da avtomatik bajarilmaydi** — uni qo‘lda, deploy oldidan qilasiz.

---

## 0. Oldindan tayyorlash

1. Node.js **22** va npm o‘rnatilgan bo‘lsin.
2. TiDB Cloud va Cloudflare hisoblari mavjud bo‘lsin.
3. Local muhitni tayyorlang:

```bash
npm install
cp .env.example .env
npm run typecheck
npm run build
```

---

## 1. TiDB Cloud Serverless klasteri yaratish

1. [TiDB Cloud Console](https://tidbcloud.com/) → **Create Cluster** → **Serverless** tanlang.
2. Mintaqani tanlang (masalan `eu-west-1` yoki foydalanuvchilarga eng yaqin hudud).
3. Cluster nomi: `50gram-prod`. Serverless bepul kvotasi bilan boshlash mumkin.
4. **Create** bosing va klaster `Running` holatiga kelguncha kuting.
5. Chap menyudan **Connect** → turini **Standard** (yoki **Public**) qiling:
   - foydalanuvchi yaratiladi: masalan `50gram_app`;
   - parol bir marta ko‘rsatiladi — uni darhol saqlang;
   - **CA certificate** yuklab oling (Ticket muhitda talab qilinishi mumkin).
6. Ulanish ma’lumotlari (example):

```text
Host:     gateway.eu-west-1.tidbcloud.com
Port:     4000
User:     <prefix>.root
Password: <siz o'rnatgan parol>
Database: 50gram
```

7. Baza yaratish (SQL editor yoki mysql client orqali):

```sql
CREATE DATABASE IF NOT EXISTS 50gram
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

### Ulanish stringi

`.env` uchun `TIDB_URL` shakli:

```text
mysql://USER:PASSWORD@HOST:4000/50gram
```

Maxsus belgilar (`@`, `#`, `/`, `:`) parolda bo‘lsa, ularni **URL-encode** qiling
(masalan `@` → `%40`). `TIDB_USERNAME` va `TIDB_PASSWORD` Worker tomonidan ishlatiladi;
`scripts/migrate.mjs` esa to‘g‘ridan-to‘g‘ri `TIDB_URL` bilan ulanadi.

---

## 2. Migratsiyani bajarish

```bash
TIDB_URL='mysql://...' npm run db:migrate
```

Yoki migratsiya skripti `.env.local` faylini o‘qiydi (`.env` emas), shuning uchun:

```bash
cp .env.example .env.local
# .env.local ichida TIDB_URL ni to'ldiring
npm run db:migrate
```

`.gitignore` `.env*` ni istisno qiladi, shuning uchun `.env.local` hech qachon commit qilinmaydi.

`npm run db:migrate` → `node scripts/migrate.mjs` → `db/schema.sql` ni qo‘llaydi.
Migratsiya **idempotent** bo‘lishi kerak (takror bajarilsa xatolik bermasligi lozim).

✅ Tekshirish: jadvallar ro‘yxati chiqqanligiga ishonch hosil qiling (`users`, `chats`, `messages`, `posts`, `stories`, `reels`, `notifications` va boshqalar — to‘liq ro‘yxat `db/schema.sql` da).

> ⚠️ CI da migratsiya **ishlamaydi** (`.github/workflows/ci.yml` faqat `typecheck` + `build`).
> Bu ataylab qilingan: ishlab chiqarish bazasiga avtomatik yozish xavfli.
> Kelajakda schema farqini tekshiruvchi `npm run db:migrate -- --check` qo‘shilishi mumkin.

---

## 3. Cloudflare R2 bucket va ommaviy domen

1. Cloudflare Dashboard → **R2** → **Create bucket**, nomi: `50gram-media`.
2. bucket ichida **Settings → Public access** → **Connect domain**:
   - o‘z domeningiz bo‘lsa: `media.example.com` (CNAME R2 ga yo‘naltiriladi);
   - yoki `r2.dev` subdomenini vaqtincha yoqish mumkin (ishlab chiqarishda tavsiya etilmaydi).
3. Public domenni `MEDIA_PUBLIC_BASE_URL` ga yozing:

```text
MEDIA_PUBLIC_BASE_URL=https://media.example.com
```

4. CORS sozlamasi (frontenddan to‘g‘ridan-to‘g‘ri yuklash bo‘lsa):

```json
[
  {
    "AllowedOrigins": ["https://50gram.example.com", "http://localhost:5173"],
    "AllowedMethods": ["GET", "PUT", "POST"],
    "AllowedHeaders": ["*"]
  }
]
```

5. Worker `POST /api/uploads` orqali faylni R2 ga yuklaydi va javobda `url`, `key`, `size`, `contentType` qaytaradi (`docs/API.md`).

---

## 4. Worker secretlarini o‘rnatish

`wrangler.toml` faqat umumiy konfiguratsiyani saqlaydi; **parol va tokenlar secret sifatida** qo‘yiladi:

```bash
npx wrangler secret put TIDB_URL          --config apps/api/wrangler.toml
npx wrangler secret put TIDB_USERNAME     --config apps/api/wrangler.toml
npx wrangler secret put TIDB_PASSWORD     --config apps/api/wrangler.toml
npx wrangler secret put JWT_SECRET        --config apps/api/wrangler.toml
npx wrangler secret put SMS_WEBHOOK_URL   --config apps/api/wrangler.toml
npx wrangler secret put SMS_WEBHOOK_TOKEN --config apps/api/wrangler.toml
npx wrangler secret put MEDIA_PUBLIC_BASE_URL --config apps/api/wrangler.toml
npx wrangler secret put INTERNAL_SECRET        --config apps/api/wrangler.toml
npx wrangler secret put VAPID_PUBLIC_KEY       --config apps/api/wrangler.toml
npx wrangler secret put VAPID_PRIVATE_KEY      --config apps/api/wrangler.toml
```

`VAPID_PUBLIC_KEY` — 65 baytlik P-256 ochiq nuqta, `VAPID_PRIVATE_KEY` — 32 baytlik yopiq kalit;
ikkalasi ham base64url shaklida bo‘lishi kerak. Ikkalasi birga o‘rnatilmasa, `/api/push/public-key`
`null` qaytaradi va brauzer obuna yaratmaydi.

`INTERNAL_SECRET` Worker → Durable Object `/publish` chaqiruvini himoya qiladi (`x-internal-secret` headeri).
Agar u o‘rnatilmasa, kod `JWT_SECRET` ga murojaat qiladi — lekin alohida qiymat tavsiya etiladi
(`openssl rand -hex 32`).

`ALLOW_DEMO_OTP` ni ishlab chiqarishda **o‘chirish** kerak:

```bash
npx wrangler secret delete ALLOW_DEMO_OTP --config apps/api/wrangler.toml
```

`apps/api/wrangler.toml` da uchta binding allaqachon e’lon qilingan:

| Binding | Klass | Vazifa |
|---|---|---|
| `REALTIME` | `RealtimeRoom` | Chat xabarlari, typing, presence (eski tizim) |
| `SIGNAL` | `SignalRoom` | Qo‘ng‘iroq/live/WebRTC signali va shifrlangan relay (`v2` migratsiyasi) |
| `MEDIA` | R2 `50gram-media` | Eski uploadlar (`docs/API.md`) |

Ular birinchi `npx wrangler deploy --config apps/api/wrangler.toml` bilan yaratiladi/yangilanadi.
`SignalRoom` faqat shifrlangan konvertlarni marshrut qiladi; ich kontentni o‘qimaydi, relay nusxalari
TTL (standart 24 soat, maksimal 7 kun) bilan o‘chadi. Yangi kontent asosan qurilmalarda saqlanadi
(`docs/FEATURES.md`), shuning uchun R2/TiDB sig‘imi foydalanuvchilar ko‘payishi bilan o‘smaydi.
Qo‘lda sinov:

```bash
npm run dev:api
npx wrangler tail --config apps/api/wrangler.toml
```

---

## 5. Cloudflare Pages sozlamalari

Dashboard → **Workers & Pages → Create → Pages → Connect to Git** va repository ni tanlang.

| Sozlama | Qiymat |
|---|---|
| Framework preset | **Vite** |
| Root directory | `apps/web` |
| Build command | `npm run build -w @50gram/web` |
| Build output directory | `apps/web/dist` |
| Node.js version | **22** |
| Environment variable | `VITE_API_URL=https://api.example.com` |

> `VITE_API_URL` **build vaqtida** o‘rnatiladi (Vite uni `import.meta.env` ga yozadi).
> Bo‘sh qiymat yoki noto‘g‘ri manzil frontendni demo rejimiga o‘tkazadi — ehtiyot bo‘ling.

GitHub Actions orqali deploy qilganda yuqoridagi build buyruqlari `.github/workflows/deploy.yml` da allaqachon ishlatiladi:
`npm run build:web` va `pages deploy apps/web/dist --project-name 50gram --branch main`.

---

## 6. GitHub Secrets

Repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Qayerdan olinadi |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → **Edit Cloudflare Workers** + **Account Settings:Read** + **Pages:Edit** huquqlari bilan token |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare Dashboard → Workers & Pages → **Account ID** |

Ikkala secret ham **ci.yml** va **deploy.yml** da bir xil nom bilan ishlatiladi.
`CF_PAGES_PROJECT=50gram` qiymati `.env.example` da mavjud; workflow da loyalty nom to‘g‘ridan-to‘g‘ri ko‘rsatilgan.

Deploy tartibi (`main` ga push yoki **Run workflow**):

1. `api` job: `npm install` → `npm run build:api` → `npx wrangler deploy --config apps/api/wrangler.toml`
2. `web` job (`needs: api`): `npm install` → `npm run build:web` → `cloudflare/wrangler-action@v3` bilan Pages deploy.

`concurrency: deploy-production` bir vaqtda ikki deploy chiqishining oldini oladi.
Batafsil qo‘lda deploy: `npm run deploy`.

---

## 7. Custom domain ulash

### Worker (API)

1. Wrangler config yoki Dashboard: **Workers & Pages → 50gram-api → Settings → Domains → Add custom domain**, masalan `api.example.com`.
2. DNS: `CNAME api → <worker>.<account>.workers.dev` (Cloudflare avtomatik qo‘shadi).
3. `VITE_API_URL=https://api.example.com` qilib frontendni qayta build qiling.

### Pages (Web)

1. **Pages project → Custom domains → Set up a custom domain**: `50gram.example.com`.
2. DNS CNAME avtomatik yaratiladi; SSL sertifikati Cloudflare tomonidan beriladi.
3. WebSocket uchun `wss://api.example.com/ws?token=...` ishlatiladi — proxy sozlamalarida WS yoqilgan bo‘lishi kerak.

---

## 8. SMS provayder webhook shartnomasi

`POST /api/auth/request-otp` chaqirilganda Worker `SMS_WEBHOOK_URL` ga quyidagicha so‘rov yuboradi:

```http
POST /send
Authorization: Bearer <SMS_WEBHOOK_TOKEN>
Content-Type: application/json

{
  "phone": "+998901234567",
  "code": "482913",
  "expiresIn": 300
}
```

Talablar:

- telefon **E.164** formatida bo‘lsin (`+998...`);
- kod 6 xonali, 5 daqiqa yashovchan (API javobidagi `expiresIn` ga teng);
- provayder javobi `2xx` bo‘lmasa, xabar yuborilmadi va foydalanuvchiga xatolik qaytariladi;
- `SMS_WEBHOOK_TOKEN` faqat serverda saqlanadi, frontendga yuborilmaydi.

Mahalliy sinov uchun `webhook.site` yoki o‘zingizning stub serveringizdan foydalaning.

---

## 9. Demo OTP rejimi haqida ogohlantirish 🚨

- `ALLOW_DEMO_OTP=true` bo‘lganda `request-otp` javobida `demoCode` **ochiq qaytariladi**.
- Bu istalgan kishining istalgan telefon raqami hisobiga kirishiga imkon beradi.
- **Faqat mahalliy/staging muhitda** foydalaning. Production da secretni o‘chiring va `false` qoldiring.
- Frontendning o‘zi ham `VITE_API_URL` bo‘sh bo‘lsa localStorage demo adapterga o‘tadi — bu ham production uchun emas.

---

## 10. Orqaga qaytarish (rollback)

**Worker:** oldingi versiyani topib qayta joylashtiring:

```bash
npx wrangler deployments list --config apps/api/wrangler.toml
npx wrangler rollback <deployment-id> --config apps/api/wrangler.toml
```

**Pages:** Dashboard → Deployments → kerakli deploy → **Rollback to this deployment**.
Yoki oldingi commitni `main` ga qaytarib push qiling — Actions avtomatik deploy qiladi.

**Ma’lumotlar bazasi:** `db/schema.sql` ga **qo‘shimcha (additive)** o‘zgarishlar kiriting;
`DROP`/`ALTER` bilan buzuvchi o‘zgarishlardan saqlaning. Zarurat bo‘lsa, oldingi schema nusxasidan
`npm run db:migrate` bilan qayta tiklang va zararlangan jadvallarni audit qiling.

> Rollbackdan keyin `VITE_API_URL` va Worker domeni bir-biriga mosligini tekshiring.

---

## 11. Deploy keyingi tekshiruv ro‘yxati ✅

- [ ] `GET https://api.example.com/api/health` → `{ "status": "ok", ... }`
- [ ] `POST /api/auth/request-otp` real SMS yuboradi, javobda **`demoCode` yo‘q**
- [ ] `POST /api/auth/verify-otp` → access/refresh token qaytaradi; `/api/me` ishlaydi
- [ ] `POST /api/auth/refresh` yangi token beradi
- [ ] `GET /api/chats`, xabar yuborish, reactions va `POST /api/chats/:id/read` ishlaydi
- [ ] WebSocket `wss://api.example.com/ws?token=...` ulanadi, `message.new` / `typing` keladi
- [ ] R2 ga yuklash: `POST /api/uploads` → ommaviy URL ochiladi
- [ ] Stories / reels / feed / notifications endpointlari javob beradi
- [ ] Pages sayti `https://50gram.example.com` ochiladi, konsolda xatolik yo‘q
- [ ] `npm run typecheck` va `npm run build` mahalliy muvaffaqiyatli
- [ ] GitHub Actions da `CI` va `Deploy` joblari yashil
- [ ] `wrangler tail` da xatolik/secrets bilan bog‘liq ogohlantirish yo‘q
- [ ] Custom domain SSL va DNS to‘g‘ri (WS ham ishlaydi)
- [ ] Logging/monitoring yoqilgan, `ALLOW_DEMO_OTP` o‘chirilgan

---

Qo‘shimcha savollar uchun: [API shartnomasi](API.md) va [Arxitektura](ARCHITECTURE.md).

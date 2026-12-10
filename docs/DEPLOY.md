# 50gram: GitHub + TiDB Cloud + Cloudflare ga joylashtirish

Ushbu hujjat 50gram messenjerini uch bosqichda ishlab chiqarish muhitiga chiqarishni ko'rsatadi:

```
GitHub (kod, CI)  →  TiDB Cloud (ma'lumotlar)  →  Cloudflare Workers (Next.js) + R2 (media) + Calls/Stream (video)
```

> Lokal va preview muhit PostgreSQL'da ishlaydi. Quyida TiDB Cloud (MySQL, MySQL protokoli) uchun sxema va driver almashtirish yo'riqnomasi keltirilgan.

---

## 1. GitHub

1. Repo yarating va kodni yuklang:
   ```bash
   git init && git add . && git commit -m "feat: 50gram messenjer 1.0"
   git branch -M main
   git remote add origin git@github.com:<user>/50gram.git
   git push -u origin main
   ```
2. `.github/workflows/ci.yml` har push va PR'da `npm ci`, `typecheck` va `build` ni bajaradi.
3. `main` branch'ni himoyalang (require PR + status checks).
4. Sirli kalitlarni kodga yozmang — faqat GitHub Environments / Cloudflare Secrets orqali bering.

## 2. TiDB Cloud

### 2.1 Cluster yaratish

1. [TiDB Cloud](https://tidbcloud.com) → **Create Cluster** → **Serverless** (bepul boshlang'ich rejim).
2. Region: foydalanuvchilarga yaqinini tanlang (masalan, `eu-central-1` yoki `ap-southeast-1`).
3. Cluster tayyor bo'lgach **Connect** → `Connect with MySQL` → host, port (4000), user (`xxxx.root`), parol va CA sertifikatini oling.
4. **SQL Editor** yoki `mysql -h <host> -P 4000 -u <user> -p --ssl-mode=VERIFY_IDENTITY` orqali ulaning.

### 2.2 Sxema

`docs/tidb-schema.sql` faylini bajaring:

```bash
mysql -h $TIDB_HOST -P 4000 -u $TIDB_USER -p --ssl-mode=VERIFY_IDENTITY < docs/tidb-schema.sql
```

Jadvallar: `users`, `user_settings`, `chats`, `chat_members`, `messages`, `reactions`, `calls`, `call_participants`, `live_streams`, `live_viewers`, `contacts`.

### 2.3 Drizzle'ni MySQL (TiDB) driveriga almashtirish

Lokal PostgreSQL sxemasi `src/db/schema.ts` da saqlanadi. TiDB uchun MySQL variantini yarating:

1. Bog'liqliklarni qo'shing: `npm i mysql2` va `npm i -D drizzle-kit` (mavjud).
2. `src/db/schema.mysql.ts` — `pgTable` o'rniga `mysqlTable`, `serial` o'rniga `int().autoincrement()`, `jsonb` o'rniga `json`, `timestamp` o'rniga `timestamp`/`datetime`, `boolean` o'rniga `boolean`/`tinyint(1)`.
3. `src/db/index.mysql.ts`:
   ```ts
   import { drizzle } from "drizzle-orm/mysql2";
   import mysql from "mysql2/promise";
   const pool = mysql.createPool({
     host: process.env.TIDB_HOST!,
     port: Number(process.env.TIDB_PORT ?? 4000),
     user: process.env.TIDB_USER!,
     password: process.env.TIDB_PASSWORD!,
     database: process.env.TIDB_DATABASE ?? "50gram",
     ssl: { minVersion: "TLSv1.2" },
     connectionLimit: 10,
   });
   export const db = drizzle(pool);
   ```
4. Ma'lumot qatlami allaqachon `src/lib/data.ts` va `src/lib/actions.ts` da markazlashgan — ularda faqat `@/db` importini almashtirish kifoya. Raw SQL ishlatilgan joylar (`getChatSummaries` statistikasi) MySQL sintaksisiga mos: `count(*)`, `group by`, `join` — o'zgarishsiz ishlaydi.
5. `drizzle.config.json` da `dialect: "mysql"`, `schema: "./src/db/schema.mysql.ts"` va `dbCredentials` ni TiDB qiymatlariga o'zgartiring, so'ng:
   ```bash
   npx drizzle-kit generate
   npx drizzle-kit migrate
   ```

> TiDB MySQL 8.0 bilan mos. `jsonb` → `json`, `RETURNING` bilan ishlaydigan Drizzle so'rovlarini MySQL'da `insertId` bilan almashtirish kerak bo'lishi mumkin. Barcha tipli so'rovlar `src/lib/data.ts` ichida bo'lgani uchun o'tish izchil.

## 3. Cloudflare (Workers + R2 + Calls/Stream)

### 3.1 Next.js ni Workers'ga chiqarish

```bash
npm i @opennextjs/cloudflare
npx opennextjs-cloudflare build
npx wrangler deploy
```

`wrangler.toml` namunasi repoda: `wrangler.toml.example`.

```toml
name = "50gram"
main = ".open-next/worker.js"
compatibility_date = "2026-01-01"
compatibility_flags = ["nodejs_compat"]

[[d1_databases]]        # ixtiyoriy
# ...

[vars]
NEXT_PUBLIC_APP_NAME = "50gram"
```

Maxfiy kalitlar:

```bash
npx wrangler secret put DATABASE_URL      # yoki TIDB_* qiymatlari
npx wrangler secret put AUTH_SECRET
npx wrangler secret put TIDB_PASSWORD
npx wrangler secret put CLOUDFLARE_CALLS_TOKEN
```

### 3.2 Media: Cloudflare R2

Hozircha rasmlar siqilib, ma'lumotlar bazasida `data URL` sifatida saqlanadi (demo uchun qulay). Production'da:

1. R2 bucket yarating (`50gram-media`) va public domenga ulang (`media.50gram.uz`).
2. `wrangler r2 bucket create 50gram-media`
3. `/api/yuklash` route yarating va `@aws-sdk/client-s3` (R2 S3 API) bilan faylni bucketga yuklang, keyin `mediaUrl` sifatida public URL saqlang.
4. Rasm yuklashdan oldin format/hajmni tekshiring (JPEG/PNG/WebP, ≤ 8 MB).

### 3.3 Video qo'ng'iroqlar va jonli efir

Hozirgi demo xona kamera/mikrofon/ekranni lokal ko'rsatadi. Production uchun 2 yo'l:

**A. Cloudflare Calls (tavsiya, SFU)**
1. Cloudflare dashboard → Realtime → Calls → App yarating (`CLOUDFLARE_CALLS_APP_ID`).
2. API token oling (`CLOUDFLARE_CALLS_TOKEN`) va faqat server route'da saqlang.
3. `/api/qongiroq/[id]/sessiya` route'i orqali har bir ishtirokchiga session/track token bering:
   ```ts
   const res = await fetch(
     `https://rtc.live.cloudflare.com/v1/apps/${process.env.CLOUDFLARE_CALLS_APP_ID}/sessions/new`,
     { method: "POST", headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_CALLS_TOKEN}` } }
   );
   ```
4. Mijozda `RTCPeerConnection` bilan track'larni ulang; xonaga `call_participants` jadvali orqali kim qo'shilganini yozib boring.

**B. Cloudflare Stream (jonli efir)**
1. Live input yarating, RTMPS/WHIP URL oling.
2. Studio'dan `getUserMedia` oqimini WHIP orqali yuboring.
3. Tomoshabinlar HLS manzilini `NEXT_PUBLIC_LIVE_HLS_URL` env orqali oladi — kodda bu allaqachon qo'llab-quvvatlangan (`LiveRoom` component).

### 3.4 Domen va himoya

- Custom domain: `50gram.uz` va `www.50gram.uz` → Workers route.
- SSL/TLS: Full (strict), HSTS yoqilsin.
- WAF: rate limiting `/api/*` uchun (ayniqsa `/api/chat/*/xabarlar` POST).
- Turnstile: ro'yxatdan o'tish formasiga qo'shish tavsiya etiladi.
- Cache: statik assetlar immutable, API javoblari `no-store`.

## 4. Tekshirish ro'yxati

- [ ] `npm run typecheck && npm run build` muvaffaqiyatli
- [ ] `/api/health` 200 qaytaradi
- [ ] Seed ma'lumotlari TiDB'da mavjud
- [ ] `AUTH_SECRET` production qiymati bilan almashtirilgan
- [ ] Kamera/mikrofon HTTPS orqali ishlaydi (Workers default HTTPS)
- [ ] R2 public URL va CORS sozlangan
- [ ] Cloudflare Calls token faqat serverda
- [ ] Zaxira: TiDB avtomatik backup yoqilgan

## 5. Muammolarni bartaraf etish

| Muammo | Sabab / yechim |
| --- | --- |
| `DATABASE_URL is required` | Secret yoki `.env` qo'shilmagan |
| `cookies() should be awaited` | Next 16 async API — kodda allaqachon `await cookies()` |
| Kamera ishlamaydi | HTTPS bo'lishi shart; Safari'da birinchi bosishda ruxsat so'raladi |
| Xabar yuborilmaydi | Kanalda `canPost=false` (faqat admin) yoki media hajmi katta |
| TiDB'da `jsonb` xatosi | `json` ishlatilsin (`docs/tidb-schema.sql`) |

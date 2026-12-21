# 50gram Admin Panel (admin.50gram.uz)

Bitta administrator uchun to'liq boshqaruv paneli. Messenger kodi buzilmagan —
admin panel alohida ilova (`admin/` papkasi), alohida Cloudflare Worker
(`50gram-admin`), alohida domEN: **admin.50gram.uz**.

## Texnologiyalar

- Next.js (App Router) + TypeScript + Tailwind CSS
- **Prisma + @tidbcloud/prisma-adapter** (TiDB Cloud Serverless HTTP drayveri —
  Cloudflare Workers'da TCP yo'q, HTTPS API orqali ishlaydi, engine binary kerak emas)
- Cloudflare Workers (OpenNext) — bepul reja
- JWT (HS256, 12 soat) + TOTP 2FA (RFC 6238) + PBKDF2 parol xeshi
  (Workers bepul rejada 10ms CPU limit bor — bcrypt cost-10 ~100ms limitdan oshadi,
  PBKDF2-SHA256 25k iteratsiya ~3.4ms — xavfsizlik darajasi ekvivalent)

## Fayl tuzilishi

```
admin/
├─ package.json                 # next, react, prisma, @tidbcloud/prisma-adapter, opennext, wrangler
├─ wrangler.toml                # 50gram-admin worker, admin.50gram.uz custom domain
├─ open-next.config.ts          # OpenNext Cloudflare adapter
├─ next.config.ts, tsconfig.json, tailwind.config.ts, postcss.config.js
├─ prisma/schema.prisma         # BARCHA jadvallar (messenger read-only + admin jadvallari)
├─ .env.example
└─ src/
   ├─ middleware.ts             # cookie gate (to'liq JWT tekshiruv API'larda)
   ├─ lib/
   │  ├─ prisma.ts              # Prisma klient (TiDB adapter, lazy)
   │  ├─ admin-auth.ts          # JWT, PBKDF2, rate limit, guardAdmin (har API'da 403)
   │  ├─ totp.ts                # TOTP 2FA (RFC 6238)
   │  ├─ geo.ts                 # CF-Connecting-IP + request.cf (davlat/shahar/ISP/lat-lon)
   │  ├─ audit.ts               # admin_logs yozuvi (har bir amal)
   │  ├─ i18n.ts                # uz (standart) / ru / en tarjimalar
   │  ├─ countries.ts           # ISO davlat nomlari + bayroq emoji
   │  └─ paging.ts              # sahifalash, dayStart(Tashkent), retry
   ├─ app/
   │  ├─ login/page.tsx         # telefon + parol → 2FA (TOTP)
   │  ├─ (panel)/               # himoyalangan qism (sidebar+topbar shell)
   │  │  ├─ page.tsx            # 1. DASHBOARD (bugungi raqamlar, top-10, 7/30 kun grafiklar)
   │  │  ├─ users/ + [id]/      # 2. USERS (qidiruv, filtrlar, barcha amallar, to'liq tarix)
   │  │  ├─ ip/                 # 3. IP VA JOYLASHUV (IP qidiruv, davlat statistika, blok)
   │  │  ├─ groups/ + [id]/     # 4. GURUH/KANALLAR (a'zolar, adminlar, muzlatish, statistika)
   │  │  ├─ messages/           # 5. XABARLAR (qidiruv, o'chirish, ogohlantirish)
   │  │  ├─ reels/ stories/ live/ calls/   # 5. KONTENT sahifalari
   │  │  ├─ reports/ appeals/   # 6. MODERATSIYA (shikoyat navbati, apellyatsiyalar)
   │  │  ├─ ads/                # 7. REKLAMA (yaratish, statistika, hisob-faktura)
   │  │  ├─ broadcast/          # 8. OMMVIY XABAR (hamma/premium/yangi + yetkazish)
   │  │  ├─ payments/           # 9. TO'LOVLAR (premium, yulduzlar, tushum)
   │  │  ├─ settings/           # 10. SOZLAMALAR (versiya, ro'yxat qoidalari, maintenance)
   │  │  └─ logs/               # 11. JURNAL (audit + kirish tarixi, O'CHIRILMAYDIN)
   │  └─ api/                   # 30+ route — har biri guardAdmin() bilan 403 tekshiradi
   └─ components/               # Shell, DataTable, charts (SVG), UI kit, i18n/theme providers
```

## Lokal ishga tushirish

```bash
cd admin
npm install
cp .env.example .env.local      # qiymatlarni to'ldiring (TIDB_DATABASE_URL + admin maxfiylar)
npx prisma generate
npm run dev                     # http://localhost:3100
```

Parol xeshini yaratish (node):
```js
const c = require("crypto");
const salt = c.randomBytes(16).toString("hex");
const hash = c.pbkdf2Sync("PAROLINGIZ", salt, 25000, 32, "sha256").toString("hex");
console.log(`pbkdf2$25000$${salt}$${hash}`);
```

## Deploy (Cloudflare)

Mavjud CI (.github/workflows/deploy.yml) HAR push'da ikkala ilovani deploy qiladi:
1. `migrate` — docs/tidb-schema.sql (messenger + admin jadvallari, idempotent)
2. `seed` — demo ma'lumotlar
3. `deploy` — messenger worker
4. `admin-deploy` — admin worker (build → wrangler deploy → secret put × 5)
5. `health` — ikkala domen health gate

Qo'lda:
```bash
cd admin
npx opennextjs-cloudflare build
npx wrangler deploy
for s in ADMIN_PHONE ADMIN_PASSWORD_HASH ADMIN_TOTP_SECRET ADMIN_JWT_SECRET TIDB_DATABASE_URL; do
  printf "%s" "$VALUE" | npx wrangler secret put $s
done
```

**Cloudflare Pages haqida:** Cloudflare Pages Next.js App Router'ning server-to'liq
qo'llab-quvvatlashini bekor qildi (rasmiy yo'l — Workers + OpenNext). Shu sababli
admin panel Workers'da ishlaydi — xuddi Pages kabi bepul, statik asset'lar limitga
kirmaydin, custom domain admin.50gram.uz bir xil sozlanadi.

## Brend va dizayn (Settings → "Brend va dizayn")

| Sozlama | app_settings kaliti | Ta'siri |
|---|---|---|
| Ilova nomi | `brand_app_name` | Sidebar, kirish sahifasi (login) |
| Admin nomi | `brand_admin_name` | Yuqori panel chip'i (`/api/auth/me`) |
| Logotip | `brand_logo` | data-URL (256px gacha kichraytiriladi); bo'sh bo'lsa `/logo.png` |
| Asosiy rang | `panel_accent` | Hex — CSS var'lar orqali butun panelga darhol qo'llanadi |
| Standart mavzu | `panel_default_theme` | `dark`/`light` — yangi qurilmalar uchun |

- Omaviy endpoint: `GET /api/branding` — login sahifasi ham ishlatadi (middleware'da ommaviy).
- Accent mexanikasi: tailwind'dagi `brand-*` palitrasi `rgb(var(--brand-N) / alpha)`
  formatida; `shadesFromHex()` asosiy rangdan 10 bosqichli paletra yasaydi.
- To'liq saqlash BITTA multi-row upsert (`INSERT ... ON DUPLICATE KEY UPDATE`)
  — Workers bepul tarifdagi 50 subrequest chegarasi uchun.

## Tushum analitikasi (To'lovlar)

- `/api/payments` javobida `analytics` bloki: `series` (30 kunlik kunlik tushum,
  Tashkent vaqti bo'yicha), `byPurpose` (premium/stars/reklama), `paidCount30`,
  `bestDay`.
- UI: "Tushum dinamikasi (to'langan)" interaktiv LineChart (7/30 kun toggle +
  hover tooltip), "Tushum turlari bo'yicha" BarsChart, O'rtacha chek, To'langan
  operatsiyalar, Eng yuqori kun ko'rsatkichlari.

## Foydalanuvchi ma'lumotlarini tahrirlash

- `POST /api/users/[id]/action` → `op: "tahrirlash"`: `name`, `username`
  (3-32, a-z 0-9 _, bandlik tekshiruvi), `bio`, `emoji`, `avatarColor` (#rrggbb),
  `verified`. Har bir o'zgarish admin_logs'ga yoziladi.
- UI: foydalanuvchi profilidagi "Tahrirlash" tugmasi → modal forma.

## Xavfsizlik

- Parollar UI'da HECH QACHON ko'rsatilmaydi
- Har bir amal admin_logs'ga yoziladi (o'chirish endpoint'i yo'q)
- Login rate limit: 15 daqiqa/5 xato urinish (IP + telefon bo'yicha)
- 2FA: TOTP (Google Authenticator) — ADMIN_TOTP_SECRET
- JWT 12 soat, httpOnly cookie, X-Frame-Options: DENY

## Messenger integratsiyasi (additiv, buzilmaydi)

| Admin amali | Messenger'dagi ta'sir |
|---|---|
| Blok (ban) | kirish rad + blok ekranda apellyatsiya formasi |
| Ovozsiz (mute) | xabar yuborish 403 |
| Sessiyalarni uzish | sync 401 → qurilmadan chiqariladi |
| IP blok | kirish + ro'yxatdan o'tish rad |
| Ta'qiqlangan so'z/havola | xabar rad + avto-shikoyat |
| Spam limiti | bir xil xabar 10 daq/limit → rad + avto-shikoyat |
| Reklama | kanal/guruhda har 5/10 post yoki vaqt rejimi; ko'rish/bosish hisoblanadi |
| Ommaviy xabar | suhbat ro'yxati ustida rasmiy banner; yetkazish hisoblanadi |
| Muzlatish/yopish | chat'da yangi xabar rad |
| Sozlamalar | maintenance ekran, versiya nazorati, ro'yxat qoidalari |
| Parol tiklash | yangi PBKDF2 xesh + barcha sessiyalar uziladi |
| Hisobni o'chirish | FK cascade + admin jadvallari tozalanadi |

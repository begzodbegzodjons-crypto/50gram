# 50gram backend (Cloudflare Worker + Hono + TiDB)

Backend `apps/api` papkada joylashgan. API shartnomasi `docs/API.md`, tiplar `packages/shared/src/index.ts`.
Barcha javoblar JSON, xatolik shakli `{ "error": { "code": string, "message": string } }`.

## Muhit o'zgaruvchilari

| Nomi | Majburiy | Tavsif |
|---|---|---|
| `TIDB_URL` | ha | TiDB serverless ulanish URLi (`mysql://...`). Faqat Worker env orqali o'qiladi |
| `TIDB_USERNAME` | migratsiya uchun | TiDB foydalanuvchi nomi |
| `TIDB_PASSWORD` | migratsiya uchun | TiDB paroli |
| `JWT_SECRET` | ha | HS256 imzosi uchun kamida 32 bayt tasodifiy qiymat |
| `SMS_WEBHOOK_URL` | yo'q | SMS yuboruvchi webhook. Bo'sh bo'lsa kod faqat `demoCode` orqali ko'rinadi |
| `SMS_WEBHOOK_TOKEN` | yo'q | Webhookga yuboriladigan Bearer token |
| `ALLOW_DEMO_OTP` | yo'q | `"true"` bo'lsa `request-otp` javobida `demoCode` qo'shiladi |
| `MEDIA_PUBLIC_BASE_URL` | yo'q | R2 obyektlari uchun CDN bazasi. Bo'sh bo'lsa `/api/media/<key>` ishlatiladi |
| `INTERNAL_SECRET` | yo'q | Worker ↔ Durable Object ichki tokeni. Bo'sh bo'lsa `JWT_SECRET` ishlatiladi |
| `APP_NAME`, `VERSION` | yo'q | `wrangler.toml` dagi oddiy `[vars]` |

Mahalliy ish uchun `.env.local` yarating (bu fayl gitga kiritilmasligi kerak):

```dotenv
TIDB_URL=mysql://user:pass@host:4000/50gram
TIDB_USERNAME=user
TIDB_PASSWORD=pass
JWT_SECRET=uzun-tasodifiy-qiymat-kamida-32-bayt
ALLOW_DEMO_OTP=true
MEDIA_PUBLIC_BASE_URL=
```

`wrangler dev` muhitni `.dev.vars` dan oladi, shuning uchun mahalliy ishda `.env.local` ni `.dev.vars` ga ham nusxalang yoki `wrangler secret put` bilan qo'ying.

## Migratsiya

```bash
npm install                 # root workspaces o'rnatiladi
npm run db:migrate          # scripts/migrate.mjs -> db/schema.sql
```

Skript `.env.local` ni oddiy parser bilan o'qiydi (keyin `process.env` ustunlik qiladi),
`db/schema.sql` ni `;` bo'yicha bo'lib, bayonotlarni ketma-ket bajaradi va xatolikda darhol to'xtaydi.
Jadvallar `CREATE TABLE IF NOT EXISTS` bilan yaratiladi, shuning uchun migratsiyani qayta ishga tushurish xavfsiz.

## Mahalliy ish va deploy

```bash
npm run dev:api             # wrangler dev --local
npm run build:api           # tsc --noEmit
npm run deploy              # API va web ni birga deploy qiladi
```

Deploy oldidan secretlar o'rnatilishi shart:

```bash
npx wrangler secret put TIDB_URL --config apps/api/wrangler.toml
npx wrangler secret put JWT_SECRET --config apps/api/wrangler.toml
# qolgan secretlar uchun ham shu tartib
```

`wrangler.toml` da `REALTIME` Durable Object (`RealtimeRoom`) va `MEDIA` R2 bucket bog'lanadi,
`v1` migratsiyasi yangi classni ro'yxatga oladi. R2 bucket nomi: `50gram-media` (mahalliy
ko'rib chiquvchi: `50gram-media-preview`).

## Xavfsizlik

- Parol yo'q: 6 xonali OTP `crypto.getRandomValues` bilan yaratiladi, `salt + telefon + kod`
  birikmasining SHA-256 hash i saqlanadi, 5 daqiqada tugaydi, 5 urinishdan keyin o'chiriladi va
  muvaffaqiyatdan so'ng darhol o'chiriladi (bir martalik).
- SMS webhook faqat `SMS_WEBHOOK_URL` bo'lganda chaqiriladi; kod hech qachon log yoki javobga
  chiqarilmaydi (faqat `ALLOW_DEMO_OTP=true` da `demoCode`).
- JWT HS256 faqat Web Crypto bilan imzolanadi, imzo doimiy vaqtli solishtirish orqali tekshiriladi.
  Access token 7 kun, refresh token 30 kun yashaydi. `sessions` jadvalida faqat refresh tokenning
  SHA-256 hash i saqlanadi va har refreshda sessiya almashtiriladi (rotation).
- Barcha SQL so'rovlari parametrlashtirilgan. Dinamik qismlar (masalan `ORDER BY` yoki `IN`)
  faqat oldindan belgilangan ro'yxat va `?` placeholderlardan tuziladi.
- ID lar 26 belgili ULID ga o'xshash qiymatlar (timestamp + Web Crypto random). `LAST_INSERT_ID()`
  ishlatilmaydi. Keyset pagination `(created_at, id)` bo'yicha amalga oshiriladi.
- CORS barcha originlarga ruxsat beradi (`Authorization`, `Content-Type`), `OPTIONS` avtomatik
  javob qaytaradi. Media yo'nalishi `uploads/` prefiksi va `..` tekshiruvi bilan himoyalangan.
- Upload: maksimal 10 MB, faqat `image/*`, `video/*`, `audio/*`, `application/pdf`.

## Realtime protokol

`GET /ws?token=<accessToken>` — token tekshirilgandan so'ng foydalanuvchining barcha chat ID lari
o'qilib, ulanish Durable Object (`global` xona) ga uzatiladi. Socketlar foydalanuvchi ID si va
`chat:<chatId>` teglari bilan qabul qilinadi (WebSocket Hibernation API).

Serverdan keladigan hodisalar — `RealtimeEvent` (`packages/shared`):

`message.new`, `message.updated`, `message.deleted`, `reaction.updated`, `chat.updated`,
`presence`, `typing`, `notification.new`, `ping`.

Mijoz yuboradigan buyruqlar — `RealtimeCommand`:

```json
{ "type": "typing", "chatId": "...", "typing": true }
{ "type": "subscribe", "chatId": "..." }
{ "type": "unsubscribe", "chatId": "..." }
```

`typing` hodisasi faqat suhbat a'zolariga, yuboruvchisiz tarqatiladi. `subscribe`/`unsubscribe`
joriy ulanish teglarini o'zgartirmaydi, tasdiqlovchi `ping` qaytaradi (yangi chat yaratilganda
`chat.updated` barcha a'zolarga yuboriladi). Ulanish ochilganda `presence online: true`,
yopilganda `presence online: false` tarqatiladi va `users.online` / `last_seen` yangilanadi.

REST handlerlari hodisalarni `publish(env, event, { userIds?, chatId?, excludeUserId? })` orqali
Durable Object ga yuboradi. Ichki `/publish` yo'nalishi `x-internal-secret` headeri bilan himoyalangan.

## Eslatmalar

- Vaqt bazada UTC `DATETIME(3)` sifatida, JSON da ISO 8601 sifatida uzatiladi.
- Post/reels lenta sahifalashda `?cursor=<nextCursor>&limit=<1..50>` ishlatiladi, javob `Page<T>`.
- Xabarlar ro'yxati `?before=<messageId>&limit=<1..100>` bilan eskidan yangisiga tartiblanadi.
- `GET /api/media/:key` faqat mavjud R2 obyektlarini beradi va uzoq muddatli cache headerlarini qo'yadi.

## Signaling va relay

`GET /signal?token=<accessToken>&deviceId=<qurilmaId>` access tokenni tekshiradi va ulanishni
`SIGNAL` Durable Object (`SignalRoom`, `global` xona, WebSocket Hibernation API) ga uzatadi.
Bu xona `REALTIME` dan butunlay mustaqil: foydalanuvchining `online` / `last_seen` holati
umuman o'zgartirilmaydi. Mijoz `hello`, `join`, `leave` buyruqlari yoki `SignalEnvelope`
yuboradi; faqat `mesh:`, `call:` va `live:` mavzulari qabul qilinadi, konvert 64 KB dan
kichik bo'lishi shart. Har bir socket faqat o'zi qo'shilgan mavzularni oladi, yuboruvchi
qurilma esa tarqatishdan chiqarib tashlanadi.

Worker orqali faqat marshrutlash ma'lumotlari (id, mavzu, yuboruvchi/qabul qiluvchi qurilma,
vaqt, TTL) va shifrlangan bo'lishi mumkin bo'lgan **opaque konvert** o'tadi. Matn, media va
boshqa kontent saqlanmaydi, ochilmaydi yoki logga chiqarilmaydi. `kind: 'relay'` konvertining
nusxasi DO storage da `relay:<topic>:<id>` kaliti ostida saqlanadi (payload faqat string
sifatida); muddati sukut bo'yicha 24 soat, eng ko'pi 7 kun, DO alarmi bilan avtomatik
o'chiriladi. `kind: 'ack'` kelganda (yoki muddati tugaganda) nusxa o'chiriladi; ack faqat
relay yuborgan qurilma/egasi yoki ko'rsatilgan manzil egasi tomonidan qabul qilinadi. Mavzuga qo'shilishda
kutayotgan relaylar darhol yuboriladi. Server tomonidan tarqatish `publishSignal()` orqali
`POST /publish` ga `x-internal-secret` headeri bilan amalga oshiriladi.

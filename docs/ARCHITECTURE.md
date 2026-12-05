# 50gram — arxitektura 🏛️

Ushbu hujjat tizim qismlari, so‘rov / autentifikatsiya hayotiy sikli, realtime dizayni,
ma’lumotlar modeli va xavfsizlik choralarini tavsiflaydi.

---

## 1. Yuqori darajadagi ko‘rinish

```
                         ┌──────────────────────────┐
                         │        Browser            │
                         │  React + Vite + TS        │
                         │  (apps/web)               │
                         └────────────┬─────────────┘
                                      │
              HTTPS REST              │  WSS /ws?token=<accessToken>
              (API_ROUTES)            │
                                      ▼
                         ┌──────────────────────────┐
                         │   Cloudflare Pages       │
                         │  statik SPA + CDN        │
                         │  50gram.pages.dev        │
                         └────────────┬─────────────┘
                                      │  /api/* va /ws proxy
                                      ▼
                         ┌──────────────────────────┐
                         │   Cloudflare Worker      │
                         │   @50gram/api            │
                         │  router · auth · upload  │
                         └───┬──────────┬──────────┬┘
                             │          │          │
             SQL (mysql)     │          │          │  WebSocket upgrade
                             ▼          ▼          ▼
                  ┌────────────────┐ ┌────────┐ ┌─────────────────────┐
                  │ TiDB Serverless│ │  R2    │ │ Durable Object      │
                  │  users, chats, │ │ bucket │ │ RealtimeRoom        │
                  │  messages, ... │ │ MEDIA  │ │ binding: REALTIME   │
                  └────────────────┘ └────────┘ │ tag: userId, chat:* │
                                               └─────────────────────┘
                                                        │
                                                        │ fan-out
                                                        ▼
                                          barcha ulangan browserlar
```

### Qismlar

| Qism | Mas’uliyat | Manba |
|---|---|---|
| `apps/web` | UI, API client, WebSocket client, demo adapter | React + Vite |
| `apps/api` | REST marshrutlari, OTP/JWT, yuklash, WS, DO binding | Cloudflare Worker |
| `packages/shared` | `User`, `Message`, `Chat`, `RealtimeEvent`, `API_ROUTES` | Yagona tip manbai |
| `db/schema.sql` | Jadvallar va indekslar | TiDB |
| `scripts/migrate.mjs` | Schemani qo‘llash | `npm run db:migrate` |
| `Durable Object` | `RealtimeRoom` — barcha WS larni bitta xonada boshqaradi, Hibernation API bilan fan-out qiladi (`REALTIME` binding) | `apps/api/src/realtime.ts` |

---

## 2. So‘rovning hayotiy sikli (request lifecycle)

1. **Brauzer** `API_ROUTES` dagi yo‘nalishga so‘rov yuboradi (`fetch`, JSON yoki `multipart/form-data`).
2. **Pages** statik fayllarni CDN dan beradi; `/api/*` va `/ws` so‘rovlari Worker ga yo‘naltiriladi.
3. **Worker**:
   - CORS va `GET /api/health` kabi ochiq yo‘nalishlarni o‘tkazadi;
   - `Authorization: Bearer <accessToken>` dan tokenni oladi;
   - JWT imzosini `JWT_SECRET` bilan tekshiradi, `userId` ni ajratadi;
   - marshrutga mos handler ni chaqiradi;
   - TiDB ga SQL so‘rov yuboradi yoki R2 ga yozadi;
   - natijani JSON qaytaradi.
4. **Xatolik** har doim bir xil shaklda: `{ "error": { "code": string, "message": string } }`.
5. **ID lar** 26 belgili ULID ga o‘xshash `string`, vaqt — ISO 8601.
6. Sahifalash `cursor` + `limit` bilan (`Page<T>` → `{ items, nextCursor }`).
7. Yozuv amaliyotidan keyin Worker realtime hodisa yaratadi va Durable Object ga yuboradi (quyida).

Misollar (to‘liq ro‘yxat [API.md](API.md) da):

```
POST /api/auth/request-otp  → { expiresIn, demoCode? }
POST /api/chats/:id/messages → Message → event: message.new
POST /api/uploads           → UploadResult → mediaUrl
```

---

## 3. Autentifikatsiya hayotiy sikli

```
 Telefon              Worker                SMS              TiDB
    │ request-otp        │                    │                │
    ├───────────────────▶│ code yaratadi ────▶│ (webhook)      │
    │◀───────────────────┤ hash + expiry saqlaydi ────────────▶│ otp_codes
    │   code kiritadi    │                    │                │
    ├── verify-otp ─────▶│ tekshiradi ────────────────────────▶│
    │◀── AuthResponse ───┤ user yaratadi/tanidi                │
    │  access + refresh  │ JWT imzolaydi (JWT_SECRET)           │
    │                    │                                    │
    │  access muddati tugadi                                  │
    ├── POST /auth/refresh { refreshToken } ─────────────────▶│
    │◀── yangi AuthResponse ───────────────────────────────────┤
```

- **OTP:** 6 xonali kod, qisqa yashovchanlik (~5 min), bir marta ishlatiladi.
  `ALLOW_DEMO_OTP=true` bo‘lsa javobda `demoCode` qo‘shiladi (faqat mahalliy rejim).
- **Access token:** JWT, barcha shaxsiy endpointlarda `Authorization: Bearer ...`.
- **Refresh token:** uzoq muddatli, faqat `/api/auth/refresh` da ishlatiladi; bazada saqlanadi va
  chiqarib yuborilganda (logout/rotate) bekor qilinadi.
- **Frontend:** tokenlarni xavfsiz saqlaydi, 401 javobda refresh qiladi, keyin so‘rovni takrorlaydi.
- **WebSocket:** `GET /ws?token=<accessToken>` — ulanish vaqtida token tekshiriladi.

---

## 4. Realtime dizayni (Durable Object fan-out)

Maqsad: bitta xabar barcha ishtirokchilarga **bitta SQL yozuvi + bitta tarqatish** bilan yetib borishi.

```
   POST /api/chats/42/messages
            │
            ▼
   Worker:/SQL ga yozadi, Message obyektini oladi
            │
            │ stub.fetch('/publish')
            ▼
   ┌──────────────────────────────────────────┐
   │ RealtimeRoom (yagona Durable Object)     │
   │  binding: REALTIME, Hibernation API      │
   │                                          │
   │ /connect → acceptWebSocket(ws, tags)     │
   │   tags: [userId, 'chat:<chatId>', ...]   │
   │ /publish → x-internal-secret tekshiruvi  │
   │   broadcast(event, { userIds, chatId })  │
   │   → faqat mos tag dagi socketlarga yozadi│
   └───────────────┬──────────────────────────┘
                   │ RealtimeEvent (JSON)
        ┌──────────┼──────────┐
        ▼          ▼          ▼
     user A     user B     user C   (barcha qurilmalar)
```

### Taglar

| Tag | Kimga yetkazadi |
|---|---|
| `chat:<chatId>` | Chat a’zolari (xabar, tahrir, o‘chirish, reaction, typing, chat.updated) |
| `<userId>` | Foydalanuvchining barcha qurilmalari (bildirishnoma, presence) |

`POST /publish` ichki yo‘nalish bo‘lib, `x-internal-secret` headeri `INTERNAL_SECRET` (yoki uning o‘rniga `JWT_SECRET`) bilan solishtiriladi; shuning uchun uni faqat Worker chaqira oladi. WebSocket attachment da `userId` va `chatIds` saqlanadi, subscribe/unsubscribe buyruqlari shu ro‘yxatni yangilaydi.

### Hodisalar va buyruqlar

`RealtimeEvent`: `message.new`, `message.updated`, `message.deleted`, `reaction.updated`,
`chat.updated`, `presence`, `typing`, `notification.new`, `ping`.

`RealtimeCommand`: `typing`, `subscribe { chatId }`, `unsubscribe { chatId }`.

- Client ulanishda faqat o‘zi a’zo bo‘lgan chatlarga subscribe bo‘ladi (server **ruxsatni qayta tekshiradi**).
- `typing` ham REST (`POST /api/chats/:id/typing`), ham WS orqali keladi; ikkisi ham bir xil `typing` eventini tarqatadi.
- Ulanish uzilganda session taglardan olib tashlanadi, `presence` holati yangilanadi.
- Ping/pong bilan "o‘lik" ulanishlar tozalanadi; DO bitta chat uchun yagona oqim tartibini kafolatlaydi.

---

## 5. Ma’lumotlar modeli (qisqacha)

`db/schema.sql` — yagona manba. Asosiy obyektlar `packages/shared` tiplariga mos keladi:

| Obyekt | Jadval | Asosiy maydonlar |
|---|---|---|
| User | `users` | `id`, `phone`, `username`, `display_name`, `avatar_url`, `bio`, `is_verified`, `online`, `last_seen` |
| OTP | `otp_codes` | `phone`, `code_hash`, `salt`, `attempts`, `expires_at` |
| Sessiya (refresh) | `sessions` | `user_id`, `token_hash`, `expires_at`, `revoked_at` |
| Chat | `chats` | `id`, `type` (`direct`/`group`/`channel`), `title`, `owner_id`, `direct_key` |
| Chat member | `chat_members` | `chat_id`, `user_id`, `role`, `last_read_message_id` |
| Message | `messages` | `id`, `chat_id`, `sender_id`, `kind`, `body`, `media_url`, `reply_to` |
| Reaction | `message_reactions` | `message_id`, `user_id`, `emoji` |
| Post / media / like | `posts`, `post_media`, `post_likes` | `caption`, `location`, `url`, `type`, `user_id` |
| Comment | `comments` | `post_id`, `user_id`, `body` |
| Story / ko‘rilganlar | `stories`, `story_views` | `media_url`, `kind`, `expires_at`, `viewer_id` |
| Reel / like | `reels`, `reel_likes` | `video_url`, `caption`, `music`, `views_count` |
| Follow | `follows` | `follower_id`, `followee_id` |
| Notification | `notifications` | `user_id`, `actor_id`, `type`, `entity_id`, `is_read` |

**Printsiplar:**

- ID lar 26 belgili string (`CHAR(26)`, ULID ga o‘xshash), JSON da ham `string` (`ID` tipi).
- Foreign key lar TiDB serverless masshtablanuvchanligi uchun qo‘yilmaydi — bog‘liq yozuvlar ilova tomonidan tozalanadi.
- Vaqt maydonlari UTC da saqlanadi, API da ISO 8601.
- Paginatsiya `cursor` (kompozit: `created_at,id`) bilan, ofset emas.
- Ko‘p o‘qiladigan so‘rovlar uchun `(chat_id, id DESC)`, `(user_id, created_at DESC)` indekslari.
- Like/reaction soni bog‘liq jadvaldan hisoblanadi; takroriy yozuv `UNIQUE` kalit bilan oldi olinadi.

---

## 6. Masshtablanish va cheklovlar

| Mavzu | Yechim / eslatma |
|---|---|
| TiDB Serverless | Auto-scaling; cold start da birinchi so‘rov sekinroq bo‘lishi mumkin. Connection pooling / prepared statement ishlating. |
| Worker | Har so‘rov 50 ms CPU (paid: 300 ms) chekloviga ega — og‘ir ishlarni DO/R2 ga o‘tkazing. |
| Durable Object | Har bir DO bitta chat oqimini boshqaradi; juda katta guruhlar uchun tag bo‘yicha bo‘laklash (shard) kerak bo‘lishi mumkin. |
| WebSocket | Bitta ulanish uchun xabar hajmi cheklangan; katta media faqat R2 URL bilan yuboriladi. |
| R2 | Fayl hajmi va request kvotasi Cloudflare limitlariga bog‘liq; upload `POST /api/uploads` orqali tekshiriladi. |
| Cursor paginatsiya | `limit` (odatda 50) bilan cheklang; `nextCursor` bo‘sh bo‘lsa oxirgi sahifa. |
| Demo rejimi | localStorage hajmi cheklangan, faqat mahalliy ko‘rgazma uchun. |
| Migratsiya | Faqat qo‘lda (`npm run db:migrate`); CI da bajarilmaydi. |

---

## 7. Xavfsizlik

- **Secrets:** `JWT_SECRET`, `TIDB_PASSWORD`, `SMS_WEBHOOK_TOKEN` faqat Worker secretlari / GitHub Secrets da; `.env` kuzatilmaydi (`.env.example` bundan mustasno).
- **OTP:** kod hech qachon ochiq saqlanmaydi (hash), bir marta ishlatiladi; `demoCode` production da o‘chirilgan.
- **JWT:** imzo tekshiruvi, muddat va `alg` qat’iy nazorati; refresh token rotate qilinadi.
- **Avtorizatsiya:** har bir chat/xabar/post uchun foydalanuvchi huquqi serverda tekshiriladi; WS subscribe ham shunday.
- **CORS:** faqat o‘z domenlariga ruxsat; wildcard ishlab chiqarishda taqiqlanadi.
- **Upload:** `contentType` va hajm tekshiruvi, tasodifiy `key`, public bo‘lmagan bucket metadata.
- **SQL:** faqat parametrlashtirilgan so‘rovlar (SQL injection yo‘q).
- **Rate limiting:** OTP so‘rovi, login va upload yo‘nalishlarida IP/telefon bo‘yicha cheklov tavsiya etiladi.
- **Logging:** `wrangler tail` da parol/token/loglashmaydi; xatolik kodi va vaqti yoziladi.

---

Batafsil: [API shartnomasi](API.md) · [Deploy qo‘llanma](DEPLOY.md) · [README](../README.md).

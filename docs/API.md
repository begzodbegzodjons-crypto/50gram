# 50gram API shartnomasi

Barcha javoblar JSON. Xatolik: `{ "error": { "code": string, "message": string } }`.
Autentifikatsiya: `Authorization: Bearer <accessToken>`.
ID lar JSON da **string** (BIGINT xavfsizligi uchun). Vaqt ISO 8601.

Ochiq yo'nalishlar (token shart emas): `/api/health`, `/api/auth/*`,
`/api/calls/turn` (GET/POST), `/api/dbdiag`, `/api/media/*`, `/media/*`,
`/api/push/public-key`, `GET /api/live`. Qolgan `/api/*` yo'nalishlari token talab qiladi.

| Method | Yo'nalish | Tavsif |
|---|---|---|
| GET | `/api/health` | `{ status, version, time }` |
| POST | `/api/auth/request-otp` | body `{ phone }` → `{ expiresIn, demoCode }` (kod ilovada ko'rsatiladi; SMS faqat `SMS_ENABLED=true` da) |
| POST | `/api/auth/verify-otp` | body `{ phone, code }` → `AuthResponse` |
| POST | `/api/auth/refresh` | body `{ refreshToken }` → `AuthResponse` |
| POST | `/api/auth/legacy-session` | eski `nuri_session` cookie'sini JWT'ga almashtiradi (cookie bilan) |
| GET/PATCH | `/api/me` | `User` / qisman yangilash |
| GET | `/api/users/search?q=` | ism, familiya, `@username`, telefon bo'yicha → `User[]` |
| GET | `/api/users/directory?cursor=&limit=` | → `Page<User>` |
| GET | `/api/users/:id` | → `User` |
| GET/POST/DELETE | `/api/users/:id/follow` | server holati → `{ following: boolean }` |
| GET | `/api/users/:id/stats` | → `{ followers, following }` (faqat haqiqiy obunalar) |
| GET | `/api/blocks`, `/api/blocks/:id` | → `{ ids }` / `{ blocked }` |
| POST/DELETE | `/api/blocks/:id` | → `{ blocked }` (qator o'chirilmaydi, `state='off'` yoziladi) |
| GET | `/api/chats` | → `Chat[]` (oxirgi xabar, o'qilmagan son, peer/members bilan) |
| POST | `/api/chats` | body `{ type, title?, memberIds }` → `Chat` |
| GET | `/api/chats/:id/messages?before=&limit=` | → `Message[]` (eski xabarlar `old_<id>` ko'rinishida ham keladi) |
| POST | `/api/chats/:id/messages` | body `{ kind, body?, mediaUrl?, replyTo?, iv?, isEncrypted? }` → `Message` |
| PATCH | `/api/messages/:id` | body `{ body?, iv?, isEncrypted?, reaction? }` → `Message` |
| DELETE | `/api/messages/:id` | → `{ ok: true }` (qator o'chirilmaydi, faqat ko'ruvchi uchun yashiriladi) |
| POST | `/api/messages/:id/reactions` | body `{ emoji }` → `Message` (ikkinchi bosishda o'chiriladi) |
| POST | `/api/chats/:id/read` | body `{ messageId? }` → `{ ok: true }` |
| POST | `/api/chats/:id/typing` | body `{ typing }` → `{ ok: true }` |
| GET | `/api/feed/posts?cursor=&limit=` | → `Page<Post>` |
| POST | `/api/posts` | body `{ caption, media, location? }` → `Post` |
| DELETE | `/api/posts/:id` | → `{ ok: true }` (lentadan yashirish) |
| POST | `/api/posts/:id/like` | → `{ liked, likesCount }` |
| GET/POST | `/api/posts/:id/comments` | → `Comment[]` / `Comment` |
| GET | `/api/stories` | → `Story[]` (`viewedByMe` serverdan keladi) |
| POST | `/api/stories` | body `{ mediaUrl, kind, caption? }` → `Story` |
| POST | `/api/stories/:id/view` | ko'rilgan deb belgilaydi → `{ ok: true }` |
| GET | `/api/reels?cursor=&limit=` | lokal reellar → `Page<Reel>` |
| GET | `/api/reels/discover?cursor=&avoid=&limit=` | ochiq platforma embedlari + lokal reellar; har safar boshqacha aralashma |
| POST | `/api/reels` | body `{ videoUrl, caption, music? }` → `Reel` |
| POST | `/api/reels/:id/like` | → `{ liked, likesCount }` |
| GET/POST | `/api/reels/:id/comments` | → `Comment[]` / `Comment` |
| GET/POST/PATCH | `/api/live` | efirlar ro'yxati / efir ochish / efir harakati (like, viewer, comment, gift, guest, block, end) |
| GET | `/api/notifications` | → `AppNotification[]` |
| POST | `/api/notifications/read` | body `{ ids? }` → `{ ok: true }` |
| GET | `/api/push/public-key` | → `{ publicKey }` |
| POST | `/api/push/subscribe`, `/api/push/unsubscribe` | Web Push obunasi |
| POST | `/api/uploads` | multipart/form-data, field `file` → `UploadResult` |
| GET/POST | `/api/calls/turn` | `{ iceServers, provider?, minted?, ttl? }` |
| GET | `/api/dbdiag` | jadval sonlari diagnostikasi |
| GET/HEAD | `/api/media/:key`, `/media/:key` | R2 dagi lokal fayllar |
| GET | `/api/media/legacy/:id` | eski media ko'prigi (faqat o'qish) |

## Realtime va signalizatsiya

- `GET /ws?token=<accessToken>` — WebSocket. Xabarlar `RealtimeEvent` shaklida.
- `GET /signal?token=<accessToken>&deviceId=<id>` — video qo'ng'iroq signallari (`SignalEnvelope`).
- Client dan WS ga keladigan buyruqlar `RealtimeCommand` shaklida.

## Demo rejimi

Frontend demo adapterga **faqat lokal ishlab chiqishda** (`import.meta.env.DEV` va
`VITE_API_URL` bo'sh) hamda tarmoq xatoligi yoki `>=500` javob bo'lganda o'tadi.
Ishlab chiqarishda hech qachon demo ma'lumotlariga tushmaydi. `demoCode` har doim
`POST /api/auth/request-otp` javobida qaytariladi (pullik SMS o'chirilgan, kod
ilovada qizil raqamlar bilan ko'rsatiladi; `SMS_ENABLED=true` bo'lsa SMS ham yuboriladi).

## Ma'lumotlar xavfsizligi

Eski `nuri.*` jadvallariga `DROP`, `TRUNCATE`, qator `DELETE` yoki tuzilma
o'zgartirish yo'q. Yangi holatlar faqat `g2_*` jadvallariga `CREATE TABLE IF NOT EXISTS`
va `INSERT` / maqsadli `UPDATE` orqali yoziladi. Ochiq platforma videolari R2 ga
ko'chirilmaydi, faqat embed sifatida saqlanadi.

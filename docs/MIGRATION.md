# 50gram — eski dasturdan uzilishsiz o'tish (migratsiya rejasi) 🇺🇿

## Qat'iy qoidalar

1. **Hech qanday `DROP`, `DELETE`, `TRUNCATE`, `ALTER ... DROP` yo'q.** Faqat `CREATE TABLE IF NOT EXISTS` va yangi qatorlar.
2. Eski jadvallar `nuri` sxemasida qoladi: `users`, `conversations`, `conversation_members`,
   `messages`, `otp_codes`, `posts`, `post_likes`, `post_comments`, `reels`, `reel_comments`,
   `live_streams`, `live_comments`, `calls`, `blocks`, `mesh_objects`, `mesh_replicas`,
   `push_subscriptions`, `admin_sessions`, `admin_bans`, `call_diag`, `hidden_conversations`.
3. Yangi xizmatlar faqat yangi jadvallar qo'shadi: `g2_stories`, `g2_notifications`, `g2_follows`,
   `g2_sessions`, `g2_reactions` — eski jadvallarga tegilmaydi.
4. Deploy **eski Worker nomiga** (`50gram`) qilinadi: baza/R2/TURN sirlari shu Worker'ning
   bindinglarida qoladi, ular hech qayerda ko'chirilmaydi va o'qilmaydi.
   Domen `50gram.uz` o'zgaradi: eski Next.js interfeysi o'rniga yangi SPA + yangi API ishlaydi.
5. Foydalanuvchi **qayta login qilmaydi**: eski `nuri_session` cookie'si yangi API tomonidan
   tekshirilib, yangi JWT beriladi (`POST /api/auth/legacy-session`).

## Eski ma'lumotlar (o'qish orqali tasdiqlangan)

`GET /api/dbdiag`: `nuri_users=1148`, `legacy_users=1094`, `nuri_conversations=965`,
`nuri_messages=2492`, `nuri_mig_messages=2463`, `legacy_messages=5129`, `nuri_media_keys=552`.

## Baza ulanishi

`env.TIDB_DATABASE_URL` **ustuvor** (eski ishlab turgan ilova aynan shuni ishlatadi), keyin
`env.DATABASE_URL`, zaxira sifatida `env.TIDB_URL`. Eski Workerda `DATABASE_URL` eskirgan
ulanish bo'lgani uchun uni birinchi ishlatish `Access denied` beradi.
`@tidbcloud/serverless` `connect({ url })` — parol alohida kerak emas.

## Auth

- Telefon normallash: raqamlarni oladi; `998` bilan boshlansa `+998...`, 9 xonali bo'lsa
  `+998...`, aks holda `+...`.
- OTP: `nuri.otp_codes` (`phone, code, expires_at, used`). Kod 6 xonali, TTL 10 min.
  `request-otp` eski satrni o'chirmaydi — faqat yangi satr qo'shadi; `verify-otp` faqat
  topilgan satrni `used=1` qiladi.
- Eski sessiya: cookie `nuri_session` = `${userId}.${HMAC_SHA256(userId, secret)}`,
  secret = `SESSION_SECRET` yoki `nuri-messenger-session-key-2026-uz`.
- Yangi foydalanuvchi yaratilganda `nuri.users` ga `first_name`, `last_name`, `username`,
  `phone` yoziladi (unique username ta'minlanadi).

## Foydalanuvchi

`nuri.users` -> `User`:
`id=String(id)`, `phone`, `username`, `displayName="${first_name} ${last_name}".trim()`,
`avatarUrl=avatar_url`, `bio`, `isVerified=Boolean(is_verified)`, `online=Boolean(is_online)`,
`createdAt=created_at`.

## Suhbat va xabar

`nuri.conversations` -> `Chat`:
`id=String(id)`, `type`, `title`, `avatarUrl`, `ownerId=String(owner_id)`,
`memberCount=subscriber_count`, `createdAt`, `updatedAt=last_message_at`,
`encryptionKey=key_hex` (faqat o'z suhbatlarida; kashfiyot ro'yxatida yashiriladi).

`nuri.messages` -> `Message`:
`id=String(id)`, `chatId=String(conversation_id)`, `senderId=String(sender_id)`,
`body=ciphertext`, `legacyIv=iv`, `legacyEncrypted=Boolean(is_encrypted)`,
`legacyKey=encryptionKey`, `kind`: `text|image|video|voice|file` (`msg_type`sidan),
`mediaUrl`, `replyTo=String(reply_to)`, `createdAt`, `editedAt`,
`reactions`: `reactions_json` (emoji -> count) dan.

Xabar yozish: matn **klientda** shu suhbat kaliti bilan AES-256-GCM shifrlanadi
(PBKDF2: `keyMaterial::nuri-room-<chatId>`, salt `nuri-salt-<chatId>-2026`, 10000 iteratsiya,
SHA-256), server faqat `ciphertext` + `iv` saqlaydi. Eski ilova bilan o'zaro ochiladi.

## Lenta, reels, hikoyalar, bildirishnomalar

- `nuri.posts` -> `Post` (`caption`, `media_url`, `media_type`, `author_id`, likes/comments soni
  `nuri.post_likes` / `nuri.post_comments` dan).
- `nuri.reels` -> `Reel` (`video_url`, `caption`, `music`, `views_count`).
- `g2_stories`, `g2_notifications`, `g2_follows`, `g2_sessions`, `g2_reactions` — yangi jadvallar,
  faqat `CREATE TABLE IF NOT EXISTS`.

## Media va TURN

- R2: eski bucket `50gram-files`, eski kalitlar `<folder>/<userId>/<ts>-<rand>.<ext>`,
  eski URL `/media/<key>`. Yangi API ham shu yo'lni yozadi/beradi (`/media/:key`, `/api/media/:key`).
- TURN: `POST /api/calls/turn` -> Cloudflare Realtime
  `https://rtc.live.cloudflare.com/v1/turn/keys/<TURN_USERNAME>/credentials/generate-ice-servers`
  Bearer `TURN_CREDENTIAL` (zaxira `CF_API_TOKEN`), `ttl=7200`. Sirlar joyida, koddan o'qilmaydi.
  Muvaffaqiyatsizlikda STUN-only javob (xizmat to'xtamaydi).

## Realtime

`/ws` va `/signal` eski numeric `userId` bilan ishlaydi; a'zolik `nuri.conversation_members` dan
o'qiladi. `RealtimeRoom` va `SignalRoom` Durable Object'lari yangi nomlar bilan qo'shiladi
(eski DO holati o'chirilmaydi, faqat ishlatilmaydi).

## Deploy tartibi (amalda bajariladi)

1. `npm run typecheck && npm run test && npm run check:boundaries && npm run build`.
2. Yangi Worker'ni `50gram` nomi bilan eski bindinglar ustiga deploy qilish (assets = `apps/web/dist`).
3. Smoke: `/api/health`, `/api/auth/legacy-session`, `/media/<existing>`, `/api/calls/turn`,
   `50gram.uz` sahifasi.
4. Ma'lumotlar sonini qayta o'qib solishtirish (kamayish yo'q).
5. Faqat tasdiqlangach eski `50gram-v2` Worker'ini o'chirish (u faol emas; foydalanuvchi ma'lumoti yo'q).

## Cutover natijasi (2026-11-28, tasdiqlangan)

- Yangi SPA + API eski `50gram` Worker'iga deploy qilindi; `50gram.uz` va `*.50gram.uz` route'lari o'zgarmadi.
- Deploy oldidan (remote preview) va keyin (jonli domen) `/api/dbdiag` natijalari bir xil:
  `users=1148`, `conversations=965`, `conversation_members=1942`, `messages=2492`,
  `otp_codes=72`, `posts=4`, `reels=1`, `live_streams=17`. **Hech qanday qator yo'qolmadi.**
- Eski `nuri_session` cookie'si bilan `POST /api/auth/legacy-session` -> 200 (foydalanuvchi qayta login qilmaydi).
- `/api/me`, `/api/chats`, `/api/chats/:id/messages`, `/api/feed/posts`, `/api/reels`,
  `/api/users/search` -> 200; `/api/calls/turn` haqiqiy Cloudflare TURN serverlarini qaytaradi.
- Eski media URL `/media/reels/346/1795633989958-03yzhi.mp4` -> 200 (`video/mp4`).
- Eski `50gram-v2` Worker'i o'chirildi (faqat workers.dev da edi, domenga bog'lanmagan edi).
- Eski `main` kodi `legacy-pre-migration` branchida zaxiralangan (rollback uchun).

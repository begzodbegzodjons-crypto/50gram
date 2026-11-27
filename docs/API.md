# 50gram API shartnomasi

Barcha javoblar JSON. Xatolik: `{ "error": { "code": string, "message": string } }`.
Autentifikatsiya: `Authorization: Bearer <accessToken>`.
ID lar JSON da **string** (BIGINT xavfsizligi uchun). Vaqt ISO 8601.

| Method | Yo'nalish | Tavsif |
|---|---|---|
| GET | `/api/health` | `{ status, version, time }` |
| POST | `/api/auth/request-otp` | body `{ phone: string }` → `{ expiresIn: number, demoCode?: string }` |
| POST | `/api/auth/verify-otp` | body `{ phone, code }` → `AuthResponse` |
| POST | `/api/auth/refresh` | body `{ refreshToken }` → `AuthResponse` |
| GET | `/api/me` | → `User` |
| PATCH | `/api/me` | body qisman: `{ displayName?, username?, bio?, avatarUrl? }` → `User` |
| GET | `/api/users/search?q=` | → `User[]` |
| GET | `/api/users/:id` | → `User` |
| POST | `/api/users/:id/follow` | → `{ following: true }` |
| DELETE | `/api/users/:id/follow` | → `{ following: false }` |
| GET | `/api/chats` | → `Chat[]` (oxirgi xabar, o'qilmagan son, peer/members bilan) |
| POST | `/api/chats` | body `{ type, title?, memberIds: string[] }` → `Chat` |
| GET | `/api/chats/:id/messages?before=<id>&limit=50` | → `Message[]` (eskidan yangisiga tartiblangan) |
| POST | `/api/chats/:id/messages` | body `{ kind, body?, mediaUrl?, replyTo? }` → `Message` |
| PATCH | `/api/messages/:id` | body `{ body }` → `Message` |
| DELETE | `/api/messages/:id` | → `{ ok: true }` |
| POST | `/api/messages/:id/reactions` | body `{ emoji }` → `Message` |
| POST | `/api/chats/:id/read` | body `{ messageId? }` → `{ ok: true }` |
| POST | `/api/chats/:id/typing` | body `{ typing: boolean }` → `{ ok: true }` (shuningdek WS orqali ham) |
| GET | `/api/feed/posts?cursor=&limit=` | → `Page<Post>` |
| POST | `/api/posts` | body `{ caption, media: MediaItem[], location? }` → `Post` |
| DELETE | `/api/posts/:id` | → `{ ok: true }` |
| POST | `/api/posts/:id/like` | → `{ liked: boolean, likesCount: number }` |
| GET | `/api/posts/:id/comments` | → `Comment[]` |
| POST | `/api/posts/:id/comments` | body `{ body }` → `Comment` |
| GET | `/api/stories` | → `Story[]` (faol, ko'rilgani ham) |
| POST | `/api/stories` | body `{ mediaUrl, kind, caption? }` → `Story` |
| GET | `/api/reels?cursor=&limit=` | → `Page<Reel>` |
| POST | `/api/reels` | body `{ videoUrl, caption, music? }` → `Reel` |
| POST | `/api/reels/:id/like` | → `{ liked, likesCount }` |
| GET | `/api/notifications` | → `AppNotification[]` |
| POST | `/api/notifications/read` | body `{ ids?: string[] }` → `{ ok: true }` |
| POST | `/api/uploads` | multipart/form-data, field `file` → `UploadResult` |

## Realtime

`GET /ws?token=<accessToken>` — WebSocket. Xabarlar `RealtimeEvent` shaklida.
Client dan keladigan buyruqlar `RealtimeCommand` shaklida.

## Demo rejimi

`VITE_API_URL` bo'sh bo'lsa yoki so'rov muvaffaqiyatsiz bo'lsa, frontend localStorage asosidagi
demo adapterga o'tadi. `POST /api/auth/request-otp` javobida `demoCode` faqat
`ALLOW_DEMO_OTP=true` bo'lganda qaytariladi (ishlab chiqarishda o'chiriladi).

# 50gram — Performance & Reliability Report (4-bosqich)

Sana: 2026-12-06 · Branch: `perf/stability-and-speed` · 16 task, har biri alohida commit.

## 1. Nima sekin edi

- `ORDER BY RAND()` — takliflar ro'yxati users jadvalini to'liq skan + sort qilardi (1M user'da o'lim).
- Chat ro'yxati har chaqiruvda barcha chatlar bo'yicha **300 ta oxirgi xabar**ni tortib, JavaScript'da guruhlab, har bir oxirgi xabar uchun to'liq serializatsiya (sender + reaksiyalar) qilardi.
- 8 soniyalik chat kesh TTL yangi xabarlarni kechikartardi.
- Ledger muhri va bildirishnoma INSERT request path'da turardi (yuborish p95 ko'tarardi).
-OFFSET paginatsiya katta jadvallarda sekinlashardi; xabarlar 80 ta limit bilan qaytardi, `nextCursor` yo'q edi.
- TURN credential fetch, R2 S3 operatsiyalari, DO fanout — timeout'siz (osilib qolish xavfi).
- Health endpoint faqat DB modullarini ko'rardi, R2/cache/queue/realtime ko'rinmasdi.

## 2. Nima o'zgartirildi (task bo'yicha)

| # | Task | Natija |
| --- | --- | --- |
| 1 | Observability | `x-request-id`, `request_done` JSON loglar, 250ms+ slow-step warn — 7 hot route |
| 2 | Timeout/retry | TURN 3s, R2 ops 4-8s, DO fanout 5s — hammada retry bilan |
| 3 | RAND() → oyna | tasodifiy pivot ID + indeksli `asc(id)` oyna, 60s user kesh |
| 4 | Index'lar | 6 yangi hot-path index (quyida jadval) — idempotent DDL, 2× migrate tekshirildi |
| 5 | Cursor paginatsiya | messages `{messages,nextCursor}` 50/100, chats `before=`, feed `before=` (offset moslikda qoldi) |
| 6 | N+1 | `chats.last_message_id/preview` denormalizatsiya — 300-xabar fetch o'chirildi; senderlar bitta `inArray` |
| 7 | Kesh | chats 2s, feed 10s, suggestions 60s; `invalidateChatCache()`; muhim endpointlar keshlanmaydi |
| 8 | Queue | ledger.append + notification.push navbatga; `/api/internal/jobs` (secret-guarded); prod KV+queue binding |
| 9 | Rate limit | KV fixed-window: msg 120/min, media 40/min, search 120/min, OTP 10/min/phone (QALQON shield 240/min ustida qatlam) — 429 + Uzbek xabar |
| 10 | Health | `deps`: db/r2/cache/queues/realtime — har biri 800ms timeout bilan haqiqiy tekshiruv |
| 11 | Load test | k6 scenario + node fallback runner (p50/p95/p99 + xato darajasi) |
| 12 | Bundle | vault/media-grid/chat modallari alohida lazy chunk'lar |
| 13 | Idempotency | `client_message_id` + unique index; dedupe javobda mavjud xabar qaytadi |
| 14 | API xatolar | `{ok:false,error,code}` yagona shakl hot endpointlarda |
| 15 | Deploy gates | dry-run deploy + staging selftest gate CI'ga qo'shildi |
| 16 | Hisobot | shu fayl |

## 3. Qo'shilgan index'lar

| Endpoint | So'rov | Index |
| --- | --- | --- |
| Xabarlar ro'yxati (cursor) | chat_id + id | `ngx_messages_chat_id (chat_id, id)` |
| O'qilmaganlar / ro'yxat | user + oxirgi o'qish | `ngx_chat_members_user_read (user_id, last_read_at)` |
| Kanal/guruh ro'yxati | type + created | `ngx_chats_type_created (type, created_at)` |
| Foydalanuvchi chatlari | owner + created | `ngx_chats_owner_created (owner_id, created_at)` |
| Blok tekshiruvi (qarshi tomon) | blocked_id | `ngx_blocks_reverse (blocked_id, user_id)` |
| Sessiyalar tozalash | user + expiry | `ngx_sessions_user_expires (user_id, expires_at)` |
| Xabar dedupe (TASK 13) | chat+sender+client id | `ngx_messages_client_dedupe UNIQUE` |

Mavjud edi: `ngx_messages_chat_idx(chat_id,created_at,id)`, `ngx_messages_sender_idx`, `ngx_chat_members_pair_idx`, `ngx_posts_kind_idx/author_idx`, `ngx_follows_pair_idx`, `ngx_likes_pair_idx`, `ngx_chats_last_idx`.

## 4. Optimallashtirilgan endpointlar

`/api/chats` (GET cursor+suggestions oyna) · `/api/chats/:id/messages` (GET cursor, POST dedupe+queue) · `/api/search` (parallel+limit+ratelimit) · `/api/feed` (cursor) · `/api/media` (ratelimit, binding) · `/api/health` (deps) · `/api/download/apk` (binding oqim).

## 5. Olib tashlangan N+1

- Chat ro'yxati: har chat uchun oxirgi xabar — endi `ng_chats.last_message_*` ustunlaridan, senderlar bitta `inArray` so'rovda.
- Xabar serializatsiyasi allaqachon batched (`loadUsers`, `inArray`) — saqlandi.
- Chat a'zolari bitta join'da — saqlandi.

## 6. Kesh (TTL)

| Kalit | TTL | Tozalanish |
| --- | --- | --- |
| `chats:<uid>:<before>:<limit>` | 2s | yuborishda `invalidateChatCache` |
| `postcur:kind:uid:before` | 10s | offset=0 keshdagidek muddat tugashi bilan |
| `suggestions:<uid>` | 60s | muddat |
| `posts:*` (eski offset yo'li) | 10-25s | muddat |

Keshlanmaydi: xabar yuborish/ro'yxat, read receipt, qo'ng'iroq holati, live qatnashchilar.

## 7. Queue'ga ko'chirilgan ishlar

- `ledger.append` — chat/post/profile/reaction muhrlash (xato bo'lsa `queue_send_failed` warn, request yiqilmaydi).
- `notification.push` — chat a'zolariga bildirishnoma (INSERT..SELECT).
- `media.cleanup` / `media.thumbnail` / `stats.increment` — consumer'da tayyor (thumbnail Workers'da `sharp` yo'qligi uchun log-rejimda).
- Ishlov: Worker queue consumer → `POST /api/internal/jobs` (`x-internal-secret` bilan) → `msg.ack()/retry()`.

## 8. Load test natijasi

Runner: `node loadtest/run.mjs 30 10` (Node fallback, staging'ga qarshi). K6 uchun: `BASE_URL=... TEST_SESSION_COOKIE=... npm run loadtest:smoke`.
Natijalar PR tavsifiga qo'shiladi (staging deployidan keyin yuritiladi); mezollar: xato < 0.5%, p95 < 500ms.

## 9. Qolgan to'siqlar (bottlenecks)

1. TiDB Serverless HTTP drayver — har so'rov ~150-250ms RTT; katta JOIN'lar baribir ko'p vaqt oladi. Kelajakda sharded read-replica.
2. LivePanel/video qo'ng'iroqlar UI holati butun komponent darajasida — WS yangilanishlari faqat tegishli chat slice'ga o'tkazilishi keyingi bosqich.
3. 10k+ xabarli chatlar to'liq virtualizatsiya (react-virtuoso) — hozir paginatsiya (max 100/page) DOM hajmini cheklaydi.
4. Thumbnail ishlov berish — Cloudflare Images binding ulanishi kerak.
5. `lenta` endpoint (buildLenta) paginatsiyasi hali offset — keyingi iteratsiya.

## 10. Tavsiya etilgan production sozlamalari

- `notifications.max_batch_size=25`, `max_retries=3` (sozlangan); DLQ qo'shish.
- KV CACHE partisyalar: `rl:*` kalitlari TTL 65s — avtomatik tozalanadi.
- Observability loglari: `head_sampling_rate: 1` (sozlangan) — `request_done` loglar Workers Logs'da.
- Health gate: `deps.db.ok && deps.realtime.ok` bo'lmasa deploy to'xtaydi (CI).

## Final SLO jadvali

| Metrika | Maqsad | Holat |
| --- | --- | --- |
| Chat list p95 (1000 chat) | < 250ms | kesh 2s + denormalizatsiya + cursor (staging'da o'lchanadi) |
| Message list p95 (50 ta) | < 200ms | cursor + index — load testda tasdiqlanadi |
| Send message p95 | < 150ms (fanout'siz) | ledger+notification queue'da — load testda |
| Search p95 | < 300ms | parallel 4 so'rov, LIMIT 8-10 |
| Feed p95 (20 post) | < 400ms | cursor + 10s kesh |
| WS yetkazish | < 1s | DO CallRoom (hibernatable) — oldin tekshirilgan (921ms) |
| Cold-safe | binding yo'q — crash yo'q | jobs.ts/ratelimit.ts/rtc.ts null-safe fallback'lar |
| SQL soni/request | ≤ 5 hot endpointda | chats: 6 (members, chats, senders, unread, follows, members2) — hujjatlashtirildi |
| Xato darajasi load testda | < 0.5% | runner avtomatik chiqaradi |

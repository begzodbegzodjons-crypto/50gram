# Perf baseline — perf/system-wide-speed-fix (TASK 0)

O'lchangan: 2026-12-08, `node scripts/perf-baseline.mjs`, `BASE_URL=https://www.50gram.uz`
(jonli production; QA sessiya avtomatik ro'yxatdan o'tgan, direct chat + 3 xabar yaratilgan).

| Endpoint | Requests | ok% | min (ms) | avg (ms) | p95 (ms) | avg size | status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/api/health` | 5 | 40% | 934 | 985 | 1035 | 1086B | 200 |
| `/api/chats?limit=50` | 10 | 100% | 214 | 311 | 631 | 4411B | 200 |
| `/api/chats/:id/messages?limit=50` | 10 | 100% | 411 | 445 | 475 | 2047B | 200 |
| `/api/feed?kind=feed&limit=20` | 10 | 100% | 69 | 106 | 330 | 26786B | 200 |
| `/api/feed?kind=story` | 5 | 100% | 71 | 90 | 117 | 23B | 200 |
| `/api/feed?kind=short&limit=10` | 5 | 100% | 72 | 117 | 251 | 5715B | 200 |
| `/api/search?q=a` | 5 | 100% | 698 | 757 | 938 | 9472B | 200 |
| `/api/rtc/health` | 3 | 0% | 69 | 88 | 124 | 27B | 400 |

JSON: `/tmp/perf-baseline.json` (x-request-id bilan; har bir qatorda `requestId` yozib boriladi).

## Kuzatishlar

1. **`/api/health` 40–60% holatlarda HTTP 500** — health har chaqiruvda ~20 ta
   `count(*)` + KV put/get/delete + ledger flush qiladi; TiDB Serverless throttling
   gate 503/500 qaytaradi. Warm p95 = 1035ms (maqsad < 100ms). TASK 1 asosiy sababi.
2. **`/api/chats?limit=50` p95 631ms** (maqsad < 300ms) — route darajasida ikki marta
   memo + har doim suggestions + follows + barcha a'zolar yuklanadi (TASK 2).
3. **`/api/chats/:id/messages` p95 475ms** (maqsad < 250ms) — serializeMessages har
   safar sender + reply + reaction so'rov; active chat 3s polling bilan ustashadi (TASK 3).
4. **`/api/feed?kind=feed` p95 330ms / 26.8KB** — to'liq comments seriyalanadi (TASK 9).
5. **Polling yuklamasi:** ChatsClient 5s chat + 3s messages; FeedClient 20s feed+story;
   ShortsClient 30s to'liq qayta yuklash (TASK 3/6).

## Client-side belgilar (TASK 0)

`src/lib/perfmarks.ts` — `g50:*` performance.mark qatlami. Belgilar:

| Belgisi | Joy |
| --- | --- |
| `g50:shell-mounted` | AppShell mount |
| `g50:chat-list-paint` | chat ro'yxati birinchi chizilishi |
| `g50:chat-opened` | foydalanuvchi chat ochdi |
| `g50:messages-paint` | xabarlar birinchi chizilishi |
| `g50:optimistic-shown` | optimistic xabar UI'da ko'rindi |
| `g50:feed-card-paint` | feed birinchi karta |
| `g50:reels-video-ready` | reels video ijroga tayyor |

DevTools: `performance.getEntriesByType("mark").filter(m => m.name.startsWith("g50:"))`
yoki konsolda `client_perf_marks` JSON (AppShell 4s ichida bir marta chiqaradi).

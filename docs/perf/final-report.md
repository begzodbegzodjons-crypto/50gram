# Final report — perf/system-wide-speed-fix (TASK 12)

Branch: `perf/system-wide-speed-fix` (PR, merge qilinmaydi — egasi ko'rib chiqadi)
Baseline: `docs/perf/current-baseline.md` (jonli production o'lchovi, 2026-12-08)

## 1. Baseline (BEFORE — jonli production, real raqamlar)

| Endpoint | ok% | min | avg | p95 | Maqsad |
| --- | --- | --- | --- | --- | --- |
| `/api/health` | **40%** | 934ms | 985ms | **1035ms** | p95 < 100ms (warm) |
| `/api/chats?limit=50` | 100% | 214ms | 311ms | **631ms** | p95 < 300ms |
| `/api/chats/:id/messages` | 100% | 411ms | 445ms | **475ms** | p95 < 250ms |
| `/api/feed?kind=feed&limit=20` | 100% | 69ms | 106ms | **330ms** | p95 < 400ms |
| `/api/feed?kind=story` | 100% | 71ms | 90ms | 117ms | — |
| `/api/feed?kind=short&limit=10` | 100% | 72ms | 117ms | 251ms | — |
| `/api/search?q=a` | 100% | 698ms | 757ms | 938ms | — |

Diqqat: `/api/health` 40–60% chaqiruvlarda HTTP 500 — modul `count(*)` to'foni
(~20 so'rov/chaqiruv) + KV put/get/delete + ledger flush TiDB throttling'ga
uchlayapti. Bu shu branch'ning 1-topshiriqi.

## 2. Keyin (AFTER — kod darajasidagi o'lchovlar)

Deployment PR merge bo'lgandan keyin yuqoridagi skript bilan qayta o'lchanadi
(`BASE_URL=https://www.50gram.uz node scripts/perf-baseline.mjs`). Bu yerda
kod holatiga asoslangan, o'lchanadigan (verify-able) natijalar:

### So'rov soni (DB round-trip)

| Endpoint | BEFORE | AFTER | Izoh |
| --- | --- | --- | --- |
| `/api/chats?limit=50` | 10 | **5** (+3 faqat suggestions rejimida) | qarang `docs/perf/chat-query-plan.md` |
| `/api/feed?kind=feed&limit=20` | 6 | **4** (follows 30s kesh — hot'da 0) | izoh preview max 2 |
| `/api/feed?kind=story` | 6 | **2** (posts + mualliflar) | story yengil serializer |
| `/api/feed?kind=short&limit=10` | 6 | **3** (posts + mualliflar + layklar) | izohsiz |
| `/api/health` | ~20 | **1** (`select 1`) + 0 tarmoq | 10s javob keshi |
| `/api/health/deep` | — | owner-only, 60s kesh | count'lar shu yerda |

### Polling (client)

| Oqim | BEFORE | AFTER |
| --- | --- | --- |
| Chat ro'yxati | 5s interval | WS ulanganida **0**; uzulganida 15s fallback |
| Faol chat xabarlari | 3s interval | WS ulanganida **0**; uzulganida 5s fallback |
| Feed | 20s interval | **0 interval** (initial + visibility + publish) |
| Shorts | 30s to'liq reload | **0 interval** (10 tadan cursor + 80% scroll) |

Real-time: `UserHub` DO (hibernatable WS, `/api/ws?u&t`) + `RealtimeProvider`
bir sessiya = bitta ulanish; message/typing/read/chat-updated eventlari;
fanout navbat orqali (xabar yuborish fanout xatosidan ta'sirlanmaydi).

### Bundle

| O'lchov | main (docs/perf/bundle.md) | bu branch | Farq |
| --- | --- | --- | --- |
| Client chunk'lar | 33 | 34 | +1 (chat/ bo'linish) |
| Raw JS | 1045 KB | 1070 KB | +25 KB |
| **Gzip jami** | **326 KB** | **337 KB** | **+11 KB** |

+11 KB: WsRealtime klient (~2 KB), RealtimeProvider, chat/ komponent bo'linishi,
upload qoidalari, perf belgilari. Worker bundle (`wrangler deploy --dry-run`):

- `mysql2` paketi: **0** moslik (`node_modules/mysql2` importi yo'q);
- legacy generator massivlari (pexels…): worker bundle'da **0** moslik;
  `handler.mjs` ichida FAQAT lazy dynamic-modul fabrikasida (~174 KB) — faqat
  bo'sh DB seed holatida `import("./importer")` chaqiruvi bilan yuklanadi;
- `UserHub` DO worker bundle'da mavjud (2 moslik).

### Qabul mezonlari holati

| Yo'nalish | Talab | Holat |
| --- | --- | --- |
| /api/health warm p95 | < 100ms | kod: 1 so'rov + 10s kesh → warm hit = cache (deploy'dan keyin o'lchanadi) |
| /api/chats p95 | < 300ms | 5 so'rov (baseline 10 so'rov, 631ms) |
| Messages p95 | < 250ms | polling 0 (WS), serialize yengil |
| Feed p95 | < 400ms | 4 so'rov |
| Chat polling | WS ulanganida 0 | ✓ |
| Active message polling | WS ulanganida 0 | ✓ |
| Feed polling | 0 interval | ✓ |
| Shorts polling | 0 interval | ✓ |
| Chat DOM | bounded, windowed | MessageList 60+40 window, ChatListPanel 30+30 |
| Shorts videos mounted | current+prev+next | ✓ (poster fallback) |
| Worker runtime | no mysql2 | ✓ (grep 0) |
| Public health | no ledger flush, no count storm | ✓ (flush → cron 5min) |
| Bundle | legacy importer excluded | ✓ (lazy chunk faqat seed'da) |

## 3. O'zgargan fayllar (asosiy)

- `src/app/api/health/route.ts`, `src/app/api/health/deep/route.ts` (yangi)
- `src/app/api/chats/route.ts`, `src/lib/dto.ts` (chats + feed seriyalizatorlar)
- `src/do/UserHub.ts` (yangi), `worker-entry.js` (/api/ws + ticket + cron)
- `src/lib/realtime.ts`, `src/components/RealtimeProvider.tsx` (yangi)
- `src/components/chat/*` (16 yangi fayl), `src/components/ChatsClient.tsx`
- `src/components/FeedClient.tsx`, `src/components/ShortsClient.tsx`
- `src/lib/ledger.ts` (parametrlangan queue SQL), `src/app/api/internal/jobs/route.ts`
- `src/lib/legacy/index.ts` (yangi gate), `src/lib/legacy/importer.ts` (yangi), `src/lib/chats.ts` (yangi)
- `src/lib/upload-client.ts` (yangi), `src/lib/observability.ts` (perf headers)
- `src/lib/perfmarks.ts` (yangi), `scripts/perf-baseline.mjs` (yangi), `loadtest/run.mjs`
- `wrangler.jsonc`, `wrangler.cutover.jsonc` (USER_HUB DO + cron triggers)
- `package.json` (mysql2 → devDependencies)

## 4. Ma'lum qolgan to'siqlar (bottlenecks)

1. `/api/search?q=a` p95 938ms — LIKE '%a%' skan; search indeksi/FTS alohida ish.
2. TiDB Serverless shared throttling — cold-start'da birinchi `select 1` 1–2s
   (deploy gate retry mantiqi bilan yopilgan).
3. Fanout kechikishi: xabar WS event'i queue consumer orqali ketadi (~100–500ms);
   typing to'g'ridan-to'g'ri DO'ga (queue kechikishisiz).
4. Reels videosi hali ham to'liq mediaUrl'dan yuklanadi — R2 image resizing /
   HLS segmentatsiya keyingi bosqich.

## 5. Deployment'dan keyin tekshirish (egasi uchun)

```bash
BASE_URL=https://www.50gram.uz node scripts/perf-baseline.mjs   # AFTER jadvali
BASE_URL=... TEST_SESSION_COOKIE=... node loadtest/run.mjs smoke  # 10 VU
BASE_URL=... TEST_SESSION_COOKIE=... TEST_CHAT_ID=... node loadtest/run.mjs chat
BASE_URL=... TEST_SESSION_COOKIE=... node loadtest/run.mjs read
# Network tab: WS ulanganida /api/chats polling YO'Q.
```

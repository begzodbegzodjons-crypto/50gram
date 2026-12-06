# Ledger hot-path auditi — TASK 1 (Spider Mesh 1-PR)

Sana: 2026-12-06
Branch: `perf/remove-ledger-hot-path`
Grep asosi: `grep -R "appendBlock\|blockHash\|blockHeight\|ledger" -n src`, `grep -R "createHash" -n src`

## Qoida

Spider Mesh TASK 1 talabi: **hot path'larda sinxron ledger yozuvi bo'lmaydi.**
Oddiy DB tranzaksiya yozuvlari manba bo'lib qoladi. Yuqori riskli audit
hodisalari esa `enqueueJob({ kind: "ledger.append", ... })` orqali **async**
yoziladi; navbat yuborilmasa request yiqilmaydi (strukturali warn log).

## Barcha chaqiruv joylari (audit oldingi holat)

### A. Sinxron `appendBlock()` — zanjirga MUHRLASH (olib tashlandi)

| # | Joy | Hodisa | Qaror |
|---|-----|--------|-------|
| A1 | `src/app/api/rtc/[action]/route.ts:251` | `rtc.session.started` + `rtc_sessions.blockHash` yangilash | **O'CHIRILDI** — qo'ng'iroq start'i 2 DB so'rov tezlashdi; `rtc_sessions` yozuvi manba. Strukturali log qoldi. Javobdan `block` maydoni olindi |
| A2 | `src/app/api/rtc/[action]/route.ts:329` | `rtc.session.ended` | **O'CHIRILDI** — sifat metrikalari `rtc_sessions`'da saqlanadi; strukturali log |
| A3 | `src/app/api/chats/route.ts:81` | `chat.direct.opened` | **O'CHIRILDI** — javobda `block: null` (API shakli saqlandi) |
| A4 | `src/app/api/chats/route.ts:109` | `chat.created` | **O'CHIRILDI** — javobda `block: null` |
| A5 | `src/app/api/auth/route.ts:138` | `user.login.phone` | **ASYNC'GA O'TDI** — xavfsizlik hodisasi sifatida `enqueueJob(ledger.append)` (navbat yo'q bo'lsa ham login yiqilmaydi) |
| A6 | `src/app/api/auth/route.ts:180` | `user.registered.phone` | **ASYNC'GA O'TDI** — xuddi shu; javobda `block: null` |
| A7 | `src/app/api/contacts/route.ts:102` | `contacts.synced` | **O'CHIRILDI** — strukturali log; `contacts` jadvali manba |

### B. `queueBlock()` — navbat INSERT'i (hot path'dan olib tashlandi)

| # | Joy | Hodisa | Qaror |
|---|-----|--------|-------|
| B1 | `src/app/api/feed/route.ts:95` | post yaratish | **O'CHIRILDI** — strukturali log; `posts` jadvali manba |
| B2 | `src/app/api/interactions/route.ts:110` | izoh (comment) | **O'CHIRILDI** — strukturali log; `comments` jadvali manba |
| B3 | `src/app/api/interactions/route.ts:141` | kuzatish (follow) | **O'CHIRILDI** — strukturali log; `follows` jadvali manba |

### C. `enqueueJob("ledger.append")` — navbat orqali (qaror)

| # | Joy | Hodisa | Qaror |
|---|-----|--------|-------|
| C1 | `src/app/api/chats/[chatId]/messages/route.ts:172` | xabar yuborish | **O'CHIRILDI** — "bitta xabar = 0 sinxron/parallel ledger yozuvi". `notification.push` parallel ligida qoldi |
| C2 | `src/app/api/messages/[id]/route.ts:33` | reaksiya | **O'CHIRILDI** — `reactions` jadvali manba; javob shakli saqlandi |
| C3 | `src/app/api/messages/[id]/route.ts:54` | xabar o'chirilishi | **O'CHIRILDI** — soft-delete `messages.deleted` manba |
| C4 | `src/app/api/settings/route.ts:66` | `profile.updated` | **O'CHIRILDI** — oddiy profil o'zgarishi yuqori riskli emas |
| C5 | `src/app/api/settings/route.ts:79` | **`account.deleted`** | **QOLADI (async)** — yuqori riskli: hisobdan o'chirish |
| C6 | `src/app/api/media/route.ts:99` | `media.uploaded` | **O'CHIRILDI** — media yuklashda ledger yozuvi taqiqlangan |

### D. Saqlanadigan infrastruktura (o'zgarmadi)

| Joy | Roli |
|-----|------|
| `src/lib/ledger.ts` — `appendBlock/queueBlock/flushBlockQueue/verifyChain` | Fon muhrlash + zanjir tekshiruvi (faqat yuqori riskli hodisalar uchun) |
| `src/app/api/internal/jobs/route.ts` — `case "ledger.append"` | CF Queue consumer: navbatdagi audit hodisalarini `queueBlock` orqali muhrlaydi (retry bilan) |
| `src/app/api/health/route.ts` — `flushBlockQueue()` | Navbatdagi audit hodisalarni fon rejimida zanjirga muhrlaydi (request'lardan tashqari) |
| `src/lib/legacy.ts` — `sealBatch` | Migratsiya vositasi (tarixiy ma'lumotlarni bir martalik muhrlash) |
| `src/lib/tidb-bootstrap.ts` — `flushBlockQueue` | Bootstrap 'seal' — fon |
| `src/app/api/mesh/route.ts`, `src/app/api/vault/route.ts`, `src/app/app/console/mesh/page.tsx`, `MeshClient/VaultClient` | O'qish uchun dashboard'lar (ledgerStats/verifyChain) — hot path emas |

### E. `createHash` chaqiruvlari (ledger bilan aloqasi yo'q — kalit manba)

- `src/lib/rtc.ts:146-147` — TURN credential solishtirish;
- `src/lib/r2.ts:92` — R2 SigV4 payload hash;
- `src/lib/crypto.ts:4` — umumiy `sha256()` yordamchisi.

Bular kriptografik imzo/hash yordamchilari — ledger emas, hot path uchun ruxsat etilgan (mikrosoniya).

## Qabul mezonlari holati

- [x] Bitta xabar yuborishda **0** sinxron ledger yozuvi (C1) — parallel ligida faqat `notification.push`
- [x] Media yuklashda **0** ledger yozuvi (C6)
- [x] Yuqori riskli hodisalar async audit: `account.deleted` (C5) saqlandi; ban/unban/rol/kalit endpoint'lari hali mavjud emas — paydo bo'lganda `enqueueJob("ledger.append")` shabloni majburiy (qarang `src/lib/jobs.ts` izohi)
- [x] `npm run typecheck` — o'tadi
- [x] API javob shakllari saqlandi (`block`, `sealed` maydonlari `null`/`true` bo'lib qoladi — mijoz buzilmaydi)

## Qolgan yozma qiymatlar

`messages.blockHeight/blockHash`, `posts.blockHash`, `rtc_sessions.blockHash` ustunlari tarixiy qiymatlar bilan qoladi (o'chirilmaydi). Yangi yozuvlarda `null` — UI qulfi belgisi yangi xabarlarda ko'rinmaydi. Ustunlar PR 2 schema'sida saqlanadi; Spider Mesh'da ular ishlatilmaydi.

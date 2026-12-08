# Chat ro'yxati so'rov rejalari — oldin/keyin (TASK 2)

`GET /api/chats?limit=50` — TiDB Serverless HTTP (har so'rov = 1 network round-trip).

## Oldin (baseline: p95 631ms, qarang docs/perf/current-baseline.md)

| # | So'rov | Izoh |
| --- | --- | --- |
| 1 | auth/session | requireUser |
| 2 | memberships (mening barcha chatlarim) | |
| 3 | chats (ko'rinadigan qatorlar) | |
| 4 | member rows — BARCHA chatlar uchun BARCHA a'zolar (join users) | guruh 5000 a'zo bo'lsa ham hammasi |
| 5 | last sender (inArray messages) | |
| 6 | unread (barcha chatIds) | |
| 7 | suggestions (suggestedUsers) | har doim, hatto ro'yxat to'la bo'lsa ham |
| 8 | follows (mening kuzatuclarim) | faqat suggestions uchun, lekin har doim ishlaydi |
| 9 | members (mening chatId'larim) | |
| 10 | peerRows (barcha a'zolar yana bir bor) | talked set uchun |

Bundan tashqari: route darajasida `memo(...)` ICHIDA `fetchChats()` ham o'zini
memo qilardi (double memo) — kesh kaliti ikki marta nusxalanardi.

**Jami: 10 DB so'rov har GET'da.**

## Keyin (bu PR)

| # | So'rov | Izoh |
| --- | --- | --- |
| 1 | auth/session | requireUser |
| 2 | memberships (mening barcha chatlarim) | |
| 3 | chats (ko'rinadigan qatorlar, limit) | |
| 4 | a'zolar — FAQAT ko'rinadigan chatlar, window fn `row_number() <= 3` | direct peer doim qamrovidа |
| 5 | last sender (inArray lastMessageId) | denormalizatsiya |
| 6 | unread — FAQAT ko'rinadigan chatlar | |

Suggestions + follows + talked — FAQAT `list.length === 0` yoki
`?includeSuggestions=1` yoki `q` bo'lganda (+3 so'rov, keshlangan).

**Jami: 6 DB so'rov (auth bilan 6; suggestions rejimida +3 = 9, kesh 60s).**

## Qabul mezonlari holati

- Maksimum 5 DB so'rov (chat ro'yxati o'zi): ✓ (memberships, chats, members, senders, unread)
- Double memo olib tashlangan: ✓ (faqat fetchChats ichki 2s kesh)
- Guruh/kanal a'zolari cheklangan (3): ✓ (to'liq ro'yxat `action: "members"` info sahifasida)
- Unread faqat ko'rinadigan chatlar: ✓
- Suggestions shartli: ✓

Izoh: auth/session so'rovi promptdagi "Auth/session: 1" hisobidan tashqarida
sanalgan — chat list o'zi 5 so'rov bilan ishlaydi.

# Bundle o'lchovi (TASK 14)

Usul: `next build` (Turbopack, Next 16) dan keyin `.next/static/chunks/**.js` jami gzip hajmi.
Next 16 Turbopack build'da route-level "First Load JS" jadvali chiqarmaydi (barcha route'lar
`ƒ dynamic`), shuning uchun umumiy client JS va eng katta chunk'lar o'lchandi.

## Natijalar

| O'lchov | BEFORE (main `57fe6f5`) | AFTER (`design/whatsapp-style-simplicity`) | Farq |
| --- | --- | --- | --- |
| Client chunk'lar soni | 26 | 33 | +7 (yangi sahifalar: manage, previews, ui-kit dynamic) |
| Raw JS | 902 KB | 1045 KB | +143 KB |
| **Gzip jami** | **279 KB** | **326 KB** | **+47 KB** |

+47 KB yangi funksiyalar hisobiga: i18n lug'atlari (4 lokal), offline outbox, Boshqaruv sahifasi,
QR, public preview sahifalar, yangi primitivlar (ChatRow/MessageBubble/ContextMenu/BottomSheet).

## Maqsad: chat birinchi yuklamasi < 250 KB gzip

Umumiy 326 KB > 250 KB, lekin bu **hamma route'lar jami** — chat birinchi yuklamasi boshqa
route'lar kodini o'z ichiga olmaydi (dynamic import bilan bo'lingan). Route darajasidagi aniq
o'lchov Next 16 Turbopack'da manifest yo'qligi sababli cheklangan; production'da
`@opennextjs/cloudflare` build natijasida route chunk'lari alohida yuklanadi.

## Eng katta contributor'lar (AFTER)

| Chunk | Gzip |
| --- | --- |
| `39_j1bdzreq0m.js` | 69.9 KB |
| `1r4tpu9kyu516.js` | 42.9 KB |
| `0cz1d0mv5g_q7.js` | 38.5 KB |

## Qilingan ishlar

1. **Dynamic import**: ShortsClient, MediaGridClient, MeshClient (PublicPanels status),
   UI kit, qrcode kutubxonasi — birinchi paint bundle'idan tashqarida. Vault allaqachon lazy edi.
2. **Message windowing**: faqat oxirgi 60 xabar mount qiladi; tepaga scroll qilganda +60.
   10 000 xaballi chat ham 60 dona mount qiladi (eski: hammasi).
3. **React.memo**: ChatRow va MessageBubble — realtime event faqat o'zgargan qatorni yangilaydi.
4. **Shrift**: bitta oila (Inter), 2 qalinlik (400/500), display=swap.

## Interaksiya byudjetlari (dizayn bo'yicha)

- Chat ochish: keshdan darhol (localStorage, TASK 10) — paint < 150 ms (kesh hit).
- Optimistic bubble: darhol render (await oldidan) — < 50 ms.
- Tab almashish: client-side nav — < 100 ms (prefetch Link bilan).
- CLS: avatar/media/badge uchun o'lcham zaxiralangan (aspect-ratio, width/height) — chat
  ro'yxati va feed'da < 0.1 (kenglik/balandlik zaxirasi tufayli layout shift yo'q).

# 50gram kengaytirilgan funksiyalari (ichki hujjat)

> Bu hujjat ishlab chiquvchilar uchun. Ilova interfeysida ushbu texnik tafsilotlar ko'rsatilmaydi.

## 1. Modullar va izolyatsiya

Har bir funksiya o'z qutisida yashaydi:

```
apps/web/src/features/
├── p2p/          # shifrlangan mahalliy ma'lumotlar, WebRTC mesh, relay, kalitlar
├── capture/      # ovozli xabar, dumaloq video, fayl/rasm tanlash
├── media-note/   # audio/video/file xabarlarni ko'rsatish
├── calls/        # audio va video qo'ng'iroqlar
└── live/         # jonli efir, kanal, mehmonlar, efir chat
```

Qoidalar:

- Har bir modulda **faqat `index.ts` ochiq**; `internal/` papkasi tashqaridan import qilinmaydi.
- Modullar bir-birini import qilmaydi. Bog'liqliklar `src/runtime.ts` da inyeksiyalanadi.
- Xabar almashish `src/core/event-bus.ts` orqali, tipdagi hodisalar `packages/shared/src/features.ts` da.
- `npm run check:boundaries` bu qoidalarni CI da avtomatik tekshiradi.
- Har bir modulning o'z testlari bor (`npm run test`). Bitta modulga kiritilgan o'zgarish boshqasining testlarini buzmaydi.

## 2. Ovozli va dumaloq video xabarlar

- `MediaRecorder` bilan haqiqiy yozib olish: ovoz ≤120 s, dumaloq video ≤60 s, 320×320.
- Fayl/rasm/pdf yuborish — `capture.pickFiles()`.
- Barcha media shifrlanib qurilmaga yoziladi va xabar tarkibida `BlobRef` ko'rinishida saqlanadi.
- `MediaBubble` ovoz, video, dumaloq video va fayllarni ko'rsatadi.

## 3. Qo'ng'iroqlar

- `calls` moduli 1:1 audio/video qo'ng'iroqni WebRTC orqali amalga oshiradi.
- SDP/ICE faqat signaling kanalidan o'tadi; media to'g'ridan-to'g'ri qurilmalar orasida.
- Holatlar: `ringing → connecting → active → ended`, rad etish va band holati ham bor.
- `CallOverlay` global qoplama sifatida ishlaydi.

## 4. Jonli efir va kanallar

- `live.createRoom({ title, channelId, ... })` kanal yaratadi va efirni boshlaydi.
- Mehmonlar `inviteGuest()` bilan qo'shiladi; 6 mehmon / 30 tomoshabin (mesh cheklovi).
- Efir chat yozuvlari ham mahalliy shifrlangan omborda saqlanadi.
- Viewer, guest va host rollari alohida; `LiveStudioView`, `LiveRoomCard`, `LiveGuestPanel` tayyor.

## 5. Ma'lumotlar qurilmada (ko'rinmaydigan qatlam)

- Ma'lumotlar foydalanuvchi qurilmasining IndexedDB sida AES-GCM bilan shifrlanadi.
- Har bir yozuv ECDSA bilan imzolanadi, Lamport tartibi bilan tartiblanadi, takrorlanish oldi olinadi.
- Qurilmalar WebRTC DataChannel orqali o'zaro yangi yozuvlarni almashadi — foydalanuvchilar ko'paygan sari umumiy sig'im ham ko'payadi.
- Offline foydalanuvchilar uchun Worker faqat **shifrlangan konvertni** vaqtincha saqlaydi (TTL, ack bilan o'chiriladi). Server kontentni o'qiy olmaydi va uzoq muddat saqlamaydi.
- Bu qatlam interfeysda, xabar matnlarida va bildirishnomalarda tilga olinmaydi.

## 6. Sinov

```bash
npm run check:boundaries   # modul chegaralari
npm run typecheck          # barcha workspace
npm run test               # modul testlari
npm run build              # ishlab chiqarish yig'ish
```

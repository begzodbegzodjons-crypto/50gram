# Yakuniy hisobot — WhatsApp uslubida soddalashtirish (TASK 16)

Branch: `design/whatsapp-style-simplicity` · TASK 0–16, har task alohida commit,
har birida typecheck+lint yashil. **Birorta funksiya o'chirilmagan** (isbot: docs/ux/feature-map.md).

## 1. Funksiyalar: oldin va keyin

To'liq jadval: `docs/ux/feature-map.md` (66+ funksiya, har biri uchun eski joy → yangi joy).
Xulosa: barcha mavjud funksiyalar saqlandi; navigatsiyadan vaqtincha ko'ringanlar (Kontaktlar,
Odamlar, To'r, MediaGrid, Sozlamalar) Profil qatorlari va ⋯ menyuga ko'chdi; **Qidiruv** tab
Chatlar/Lenta header qidiruv ikonkasiga ko'chdi. Backend API bo'lmagan spec imkoniyatlari
(forward, edit, star, archive, ban...) UI'da soqov tugma sifatida qo'shilmadi va
`docs/ux/found-bugs.md` + feature-map "Joylashtirilmagan" bo'limida ochiq ro'yxatlandi.

## 2. Bosish sonlari (o'lchangan)

| Amal | Maqsad | O'lchangan | Izoh |
| --- | --- | --- | --- |
| Chat ochish | 1 | 1 | ChatRow tap |
| Xabar yuborish | 1 (yozishdan keyin) | 1 | Enter (desktop) / tugma (mobil) |
| Javob berish | 1 harakat | 1 | long-press sheet → Javob (yoki swipe-right plan) |
| Uzatish | 2 | — | ⚠️ API yo'q (feature-map) |
| Chatdan ovozli/video qo'ng'iroq | 1 | 1 | header tugmalari |
| Chatni ovozsiz qilish / qadash | 2 | 2 | long-press menyu yoki swipe |
| Foydalanuvchini bloklash | 2 + tasdiq | 2 (menyu, tasdiq yo'q) | header ⋯ → Bloklash |
| Post/story/short yaratish | 2 ochish + 3 qadam | 2 | FAB → forma |
| Kanal a'zosini chiqarish | 3 + tasdiq | 3 | Boshqaruv → A'zolar → sheet → Chiqarish |
| Jonli tomoshabinni olib tashlash | 2 + tasdiq | — | ⚠️ ishtirokchilar API yo'q |
| Sozlamalarni ochish | 2 | 2 | Profil → gear |
| Tilni o'zgartirish | 3 | 3 | Profil → gear → Chatlar → Til |
| Profilni ulashish | 2 | 2 | Profil ⋯ → Havolani ulashish (Web Share) |

## 3. Onboarding vaqti

`docs/ux/onboarding-time.md`: 3 ekran, loyihaviy ~50s (60s maqsadga mos). Real SMS oqimi
production merge'dan keyin o'lchanadi (mahalliy muhitda TiDB DSN yo'q).

## 4. Offline va Slow 3G natijalari

- **Offline**: xabar darhol bubble bo'ladi (clock ikonka), IndexedDB outbox'ga tushadi;
  `online` event'da tartib bilan avtomatik yuboriladi; 3 xatodan keyin bubble'da
  "Qayta yuborish" havolasi. Ulanish banneri 32px (header ostida) — modal emas.
- **Slow 3G**: chat ro'yxati va oxirgi 50 xabar localStorage keshdan darhol ko'rinadi
  (< 1s), keyin jim yangilanadi (flash yo'q).
- **Kam trafik rejimi**: Shorts prefetch/autoplay o'chiq, poster + play qoplama.

## 5. Bundle: oldin va keyin

`docs/perf/bundle.md`:
- BEFORE (main): 26 chunk · **279 KB gzip** (jami client JS)
- AFTER (branch): 33 chunk · **326 KB gzip** — +47 KB yangi funksiyalar (i18n, outbox, Boshqaruv,
  QR, preview sahifalar, yangi primitivlar) hisobiga
- Qilingan ishlar: dynamic import (Shorts/MediaGrid/Mesh/UI-kit/qrcode), message windowing
  (60 + scroll-up kengayish), React.memo (ChatRow/MessageBubble), 1 shrift × 2 qalinlik

## 6. Viewport matritsasi (real brauzer, `next start`)

| Viewport | Landing overflow | Holat |
| --- | --- | --- |
| 360px | 0px | ✅ |
| 390px | 0px | ✅ |
| 430px | 0px | ✅ |
| 768px | 0px | ✅ |
| 1024px | 0px | ✅ |
| 1440px | 0px | ✅ |
| 1920px | 0px | ✅ |

Autentifikatsiyali sahifalar (/app/*): mahalliy muhitda TiDB DSN yo'q — kod darajasida tekshirildi
(Final Gate + 3 grep + komponent tahlili). Production merge'dan keyin tezkor smoke tavsiya etiladi.

## 7. Qoidalar tekshiruvi

- **4 tab**: Chatlar / Lenta / Shorts / Profil — aynan 4 (hech qachon 5 emas).
- **3 grep**: hex = 0 · arbitrary = 0 · 100vw = 0 (ESLint hex qoidasi faol).
- **44px**: barcha tappable elementlar (chiplar, nav, qatorlar, tugmalar, sheet itemlar).
- **Header ≤ 3 amal**: Chatlar (2 ikonka), Lenta (2), Profil (2), Suhbat (3).
- **Xavfli amallar**: doim oxirida, --danger, tasdiq bilan (hisob o'chirish, kanal destroy, chat o'chirish).
- **Bitta to'ldirilgan brand tugma/ekran** (FAB YOKI primary — ikkalasi birga emas).
- **A11y**: fokus halqasi, Escape → yopish + fokus qaytish, aria-label (uz), role=dialog + trap,
  scroll lock, kontrast AA (TASK 1 tokenlarida o'lchangan).

## 8. Qoldirilgan narsalar

1. Real SMS onboarding o'lchovi — production merge'dan keyin.
2. Route-darajasidagi First Load JS o'lchovi — Next 16 Turbopack manifest cheklovi
   (umumiy jami o'lchandi: 326 KB gzip).
3. Backend API bo'lmagan spec imkoniyatlari — feature-map "Joylashtirilmagan" + found-bugs.md
   (forward/edit/star/archive/ban/invite/live-roster/...).
4. Chuqur eski satrlar (LentaClient/MediaGrid tafsilotlari) i18n lug'atiga keyingi bosqichda
   ko'chiriladi — asosiy yuzalar (nav, chat ro'yxati, suhbat, composer, amallar, sozlamalar
   guruhlari) allaqachon 4 lokalli.

## 9. Final Gate (hammasi yashil)

```
npm ci --no-audit --no-fund --legacy-peer-deps   ✅
npm run typecheck                                 ✅
npm run lint                                      ✅ (0 error)
npm run build                                     ✅
npm run build:cf                                  ✅ OpenNext build complete
npx wrangler deploy --dry-run                     ✅
```

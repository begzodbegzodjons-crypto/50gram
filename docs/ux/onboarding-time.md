# Onboarding vaqti (TASK 9)

Maqsad: saytga kirishdan birinchi xabar yuborilgunga qadar — 60 soniyadan kam.

## Oqim (3 ekran, karusel/tur yo'q)

| Ekran | Nima bor | O'lchov |
| --- | --- | --- |
| 1. Telefon raqam | Country prefix bilan bitta Input, "Davom etish" primary, autoFocus | ~10s |
| 2. Tasdiqlash kodi | 6 OTP katak, har raqamda avto-o'tish, to'lganda **avtomatik yuboriladi**; "Qayta yuborish" 60s dan keyin; kod ekranda ko'rinmaydi (faqat dev muhitda) | ~25s |
| 3. Ism (majburiy) + rasm (ixtiyoriy, "Keyinroq") | Keyinroq — faqat rasmlarni o'tkazib yuboradi | ~15s |

Keyin darhol Chatlar oynasi. Birinchi bo'sh Chatlar'da yopiladigan eslatma karta:
"Yangi chat boshlash uchun pastdagi tugmani bosing." (bosilganda yo'qoladi va qaytmaydi.)

Ruxsatlar foydalanish paytida so'raladi: kontaktlar — "Odam qidirish" bosilganda,
bildirishnomalar — birinchi xabar kelganda. Blokirovka qiluvchi modal yo'q.

## O'lchov

- **Loyihaviy hisob**: 3 ekran × ~10–25s = **~50s** (SMS kechikishiga bog'liq) — 60s maqsadiga mos.
- **Real brauzer o'lchovi**: mahalliy muhitda TiDB DSN yo'q (SMS yo'llash oqimi ishlamaydi),
  shuning uchun real o'lchov production merge'dan keyin qilinadi — `docs/ux/final-report.md`'ga
  qo'shiladi. Qadam-baqadam o'lchov natijasi ham xuddi shu yerda yangilanadi.

## Token'lar bo'yicha eslatma

Ruxsat so'rash matnlari (kontaktlar, bildirishnomalar) — i18n lug'atida (TASK 11).

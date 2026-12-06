# i18n — insonga ko'rib chiqish ro'yxati (TASK 11)

Lokaller: **uz-Latn** (manba, o'zgarmas) · **uz-Cyrl** (deterministik transliteratsiya) · **ru** · **en**.

## uz-Cyrl — transliteratsiya natijasi, insonga tekshirish kerak

Transliteratsiya `src/i18n/index.ts` → `latinToCyrillic()` funksiyasi bilan qilingan (o', g', sh, ch,
ya, yu, yo, ts qoidalari). Avtomatik natijada quyidagilarga odam qarashi tavsiya etiladi:

- "Qo'ng'iroqlar" → "Қо'нғироқлар" (apostrof joylashuvi)
- "O'qilmagan" → "О'қилмаган"
- "Do'stni taklif qilish" → "Дўстни таклиф қилиш" (ғ/қ harflari qabul qilinganligi)
- "Xotira va trafik" → "Хотира ва трафик"
- "yozmoqda..." → "йозмоқда..."

## ru / en — mashina yordamida, insonga tekshirish kerak

- "Lenta" → ru "Лента" (WhatsApp'da "Лента"/"Канал" atamasi muhokama qilinadi)
- "Shorts" → ru/en "Shorts" (tarjima qilinmagan — brend atama)
- "Qadash" → ru "Закрепить" (telegam atamasi "закрепить"; alternativ: "прикрепить")
- "Kam trafik rejimi" → ru "Экономия трафика"
- "Boshqaruv" sahifa nomlari (ru/en) — TASK 13'da qo'shilgan satrlar
- "Yulduzchali xabarlar", "Tanlash", "Uzatish" — API yo'q sababli UI'da yo'q (feature-map'da)

## Qamrov

Lug'at `src/i18n/index.ts` — navigatsiya, chat ro'yxati, suhbat (header/composer/attach/amallar),
ulanish banneri, ulashish, profil va sozlamalar guruhlari nomlari. Chuqur eski satrlar
(LentaClient tafsilotlari, MediaGrid, SettingsClient maydonlari) keyingi bosqichga — ular
hoziroq `translate()`/`t()` orqali o'tmagan (qamrov PR body'da bayon etilgan).

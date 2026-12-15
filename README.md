# 50gram — O'zbek tilidagi messenjer

**50gram** — tez, xavfsiz va to'liq o'zbek tilidagi messenjer. Guruhlar, kanallar, video/ovozli qo'ng'iroqlar, jonli efirlar va har bir foydalanuvchiga moslashadigan keng sozlamalar.

> «50 gramm ortiqcha narsa yo'q» — tezlik va soddallik shiori.

## Asosiy imkoniyatlar

| Bo'lim | Imkoniyatlar |
| --- | --- |
| Suhbatlar | DM, o'qilmagan xabarlar hisobi, qadalgan suhbatlar, arxiv, papkalar, global qidiruv (Ctrl+K) |
| Guruhlar | A'zo qo'shish, admin tayinlash, rollar, ovozsiz/qadash, guruh qo'ng'irog'i |
| Kanallar | Obunachilar, faqat admin postlari, `@havola`, verified belgisi, jonli efir |
| Qo'ng'iroqlar | Video va ovozli qo'ng'iroq xonasi (P2P shifrlangan), kamera/mikrofon/ekran ulashish, javob berilmagan qo'ng'iroq avtomatik belgilanadi, tarix |
| Jonli efir | Kanal/guruhda efir boshlash, tomoshabinlar, chat, sifat tanlash, efirni tugatish |
| Xabarlar | Matn, rasm (siqilgan), fayl, ovozli xabar, javob, reaksiyalar, o'chirish, o'qilganlik belgisi |
| Qidiruv | Suhbatlar, xabarlar, foydalanuvchilar (ism/login/telefon), ochiq kanal va guruhlar — katta-kichik harfga bog'liq emas |
| Maxfiylik | Oxirgi faollik ko'rinishi, kim qo'ng'iroq qila/xabar yubora oladi, o'qilganlik belgisi — barchasi ishlaydi |
| Ro'yxatdan o'tish | Ism + telefon; tasdiqlash kodi to'g'ridan-to'g'ri ilovada qizil raqamlar bilan ko'rsatiladi (SMS o'rniga) |

## Ishga tushirish (lokal)

```bash
npm ci
npm run dev
```

Muhit o'zgaruvchilari `.env.example` faylida tavsiflangan. Ishlab chiqarish muhiti konfiguratsiyasi maxfiy hisoblanadi va bu repoda ochiqlanmaydi.

## Skriptlar

| Buyruq | Vazifa |
| --- | --- |
| `npm run dev` | Lokal server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript tekshiruvi |

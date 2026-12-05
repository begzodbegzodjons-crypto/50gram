# 50gram Web

50gram — Instagram, TikTok va Telegram imkoniyatlarini birlashtirgan ilovaning frontend qismi.
React 18 + TypeScript + Vite asosida qurilgan va Cloudflare Pages ga joylashtirishga tayyor.

## Texnologiyalar

- React 18, TypeScript (strict), Vite 6
- React Router v6
- `@50gram/shared` — API va realtime protokoli tiplari
- `lucide-react` — ikonlar
- Soz CSS (design tokenlar, glassmorphism, dark/light mavzular) — tashqi UI framework yo'q

## Mahalliy ishga tushirish

```bash
# Repo ildizidan
npm install
npm run dev:web
```

Ilova `http://localhost:5173` manzilida ochiladi.

### Demo rejimi

`VITE_API_URL` bo'sh bo'lsa, ilova to'liq demo rejimida ishlaydi:

- barcha ma'lumotlar `localStorage` ning `50gram-demo-v1` kalitida saqlanadi;
- istalgan 6 xonali kod bilan kirish mumkin (masalan `123456`);
- o'zgarishlar `BroadcastChannel` orqali boshqa oynalarga ham tarqaladi;
- demo ma'lumotlarini profil panelidagi **Ma'lumotlarni tiklash** tugmasi bilan qaytadan yaratish mumkin.

### Haqiqiy API bilan

`apps/web/.env.example` faylini `.env` ga nusxalab, API manzilini ko'rsating:

```env
VITE_API_URL=https://api.50gram.example.com
```

So'rovlarga `Authorization: Bearer <accessToken>` qo'shiladi. 401 javobida refresh token
bilan avtomatik yangilanish amalga oshiriladi. Tarmoq mavjud bo'lmasa, ilova demo adapterga
o'tadi. Realtime ulanish `wss://<host>/ws?token=<accessToken>` manziliga amalga oshiriladi.

## Buyruqlar

```bash
npm run dev       # localhost:5173
npm run build     # tsc -b && vite build → dist/
npm run typecheck # faqat TypeScript tekshiruvi
npm run preview   # dist/ ni mahalliy ko'rish
```

## Cloudflare Pages ga joylashtirish

1. GitHub reponi Cloudflare Pages ga ulang.
2. Build sozlamalari:
   - **Build command:** `npm run build:web`
   - **Build output directory:** `apps/web/dist`
   - **Root directory:** reponing ildizi
   - **Node version:** 20 yoki undan yangi
3. Environment variable sifatida kerak bo'lsa `VITE_API_URL` qiymatini kiriting.
4. `public/_redirects` fayli SPA marshrutlarini `index.html` ga yo'naltiradi,
   `public/_headers` esa xavfsizlik sarlavhalari va statik resurslar keshlashini sozlaydi.

## Tuzilma

```
src/
  App.tsx              marshrutlar
  components/          umumiy UI va ekran komponentlari
  lib/                 API klienti, demo adapter, realtime, formatlash, media
  screens/             Auth, Chats, Feed, Reels, Stories, Notifications, Profile
  store/AppContext.tsx global holat va realtime bog'lanish
  styles/global.css    dizayn tizimi
```

## Eslatma

API shartnomasi `docs/API.md` da tavsiflangan yo'nalishlarga qat'iy amal qiladi.
Reels izohlari uchun qo'shimcha `GET/POST /api/reels/:id/comments` yo'nalishi ishlatiladi;
backend bu yo'nalishni ta'minlamasa, so'rov avtomatik tarzda demo adapterga o'tadi.

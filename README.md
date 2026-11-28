# 50gram 🚀

![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)
![TypeScript 5.7](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20Pages-F38020?logo=cloudflare&logoColor=white)
![TiDB Cloud](https://img.shields.io/badge/Database-TiDB%20Serverless-CE3A46)
![Real-time](https://img.shields.io/badge/Realtime-WebSocket-22C55E)
![License: MIT](https://img.shields.io/badge/License-MIT-blue)

> **Instagram, TikTok va Telegram imkoniyatlari — bitta ilovada.**

**50gram** — zamonaviy, realtime ishlaydigan ijtimoiy messenjer va kontent platformasi.
Uchta mashhur mahsulotning eng yaxshi tajribasini birlashtirib, tezkor xabar almashish,
qisqa video va hikoyalar, shuningdek klassik „lenta“ (feed) tajribasini yagona hisob ostida taqdim etadi.

---

## 🎯 Ko‘rinish (Vision)

Foydalanuvchi bir ilovadan chiqmasdan:

- do‘stlari va kanallari bilan **instant xabar almashadi**,
- **hikoya (story)** va **reels** ko‘radi hamda ulashadi,
- **lenta** orqali postlarga reaksiya bildiradi,
- barcha voqealar bo‘yicha **xabardor** bo‘lib turadi.

Maqsad — past kechikish (low latency), oddiy OTP kirish va cheksiz masshtablanadigan serverless arxitektura.

---

## ✨ Xususiyatlar

| Xususiyat | Tavsif |
|---|---|
| 💬 **Chatlar va realtime** | 1:1, guruh va kanal chatlari; WebSocket orqali xabar, typing, presence va o‘qish holati |
| 📖 **Stories** | 24 soatlik hikoyalar, ko‘rilganlar ro‘yxati, media va matn qo‘shish |
| 🎬 **Reels** | Vertikal video oqimi, like/share/music, cursor asosida sahifalash |
| 🏞 **Feed** | Postlar, location, like va izohlar, `nextCursor` bilan paginatsiya |
| 🔐 **OTP autentifikatsiya** | Telefon raqam orqali kod, JWT access + refresh token, demo OTP rejimi |
| 😍 **Reaksiyalar** | Xabarlarga emoji reaksiyasi, like/comment/follow bildirishnomalari |
| 🔔 **Bildirishnomalar** | Like, comment, follow, mention, message, reel_like; o‘qilganini belgilash |
| 🖼 **Media** | Cloudflare R2 ga yuklash, rasm/video/audio/fayl xabarlari, public CDN URL |
| 👥 **Profillar** | Username, bio, avatar, verification, qidiruv va follow/unfollow |
| 🎙 **Ovoz va dumaloq video** | `MediaRecorder` bilan haqiqiy yozuv, 320×320 dumaloq video xabarlar |
| 📞 **Qo'ng'iroqlar** | WebRTC orqali audio va video qo'ng'iroq, qabul/rad etish, mikrofon/kamera |
| 📡 **Jonli efir** | Kanal ochish, host/guest/viewer, mehmon taklif qilish, efir chat |
| 🧩 **Izolyatsiyalangan modullar** | Har funksiya o'z qutisida; chegara tekshiruvi va modul testlari |

To'liq endpoint ro'yxati: [docs/API.md](docs/API.md). Kengaytirilgan funksiyalar: [docs/FEATURES.md](docs/FEATURES.md).

---

## 🏗 Arxitektura umumiy ko‘rinishi

```
Browser (React + Vite)
   │  REST / WS      │  WebRTC DataChannel (shifrlangan)
   ▼                 ▼
Cloudflare Pages   Foydalanuvchi qurilmalari
   │                 │  IndexedDB (AES-GCM + ECDSA)
   ▼                 │  kontent faqat qurilmalarda
Cloudflare Worker ───┘  (faqat signal/relay marshruti)
   │         │          │
   ▼         ▼          ▼
┌─────────┐ ┌────────┐ ┌────────────────────────────┐
│  TiDB   │ │   R2   │ │ Durable Object (2 xonali)  │
│ SQL/DB  │ │ media  │ │ RealtimeRoom + SignalRoom │
└─────────┘ └────────┘ └────────────────────────────┘
```

- **Frontend:** Vite + React + TypeScript, `apps/web`.
- **Backend:** Cloudflare Worker, Hono uslubidagi marshrutlar, `apps/api`.
- **Umumiy til:** `packages/shared` — API, realtime va feature tiplari.
- **Ma’lumotlar:** yangi kontent shifrlanib qurilmalarda (`IndexedDB`); TiDB/R2 faqat eski API va xizmat ma’lumotlari uchun.
- **Realtime:** `RealtimeRoom` chat voqealari; `SignalRoom` qo‘ng‘iroq/live signali va shifrlangan relay vaqtincha saqlaydi.
- **Media:** yangi yozuvlar qurilmada; eski uploadlar R2 da.
- **Deploy:** GitHub Actions → Worker + Pages.

Batafsil: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## ⚡ Tez boshlash (Quick start)

### Talablar

- Node.js **22** (minimal 20)
- npm 10+
- Ixtiyoriy: TiDB Cloud hisobi va Cloudflare hisobi (to‘liq rejim uchun)

### 1. O‘rnatish

```bash
npm install
```

### 2. Muhit o‘zgaruvchilari

```bash
cp .env.example .env
```

`.env` faylida kamida `JWT_SECRET` ni to‘ldiring. Ma’lumotlar bazasi migratsiyasini bajarish uchun
`npm run db:migrate` skripti `.env.local` ni o‘qiydi — `cp .env.example .env.local` qilib `TIDB_URL` ni kiriting
(batafsil: [docs/DEPLOY.md](docs/DEPLOY.md)).

### 3. Ishga tushurish

```bash
npm run dev
```

Bu buyruq ikki serverni parallel ishga tushuradi:

- API → `http://localhost:8787`
- Web → `http://localhost:5173`

### 4. Demo rejimi 🎭

Backend yoki `.env` sozlamasdan ham ilovani ko‘rish mumkin:

- `VITE_API_URL` bo‘sh bo‘lsa yoki so‘rov muvaffaqiyatsiz bo‘lsa, frontend **localStorage** asosidagi demo adapterga o‘tadi.
- `ALLOW_DEMO_OTP=true` bo‘lsa, `POST /api/auth/request-otp` javobida `demoCode` qaytariladi — kodni kiritib kirish mumkin.
- Demo ma’lumotlari faqat brauzerda saqlanadi, serverga yozilmaydi.

> ⚠️ `ALLOW_DEMO_OTP` ni **ishlab chiqarishda hech qachon** `true` qoldirmang.

---

## 📁 Repo tuzilishi

```
50gram/
├── apps/
│   ├── api/                 # Cloudflare Worker (REST + WebSocket)
│   │   └── wrangler.toml    # Worker konfiguratsiyasi
│   └── web/                 # React + Vite frontend
├── packages/
│   └── shared/              # Umumiy TypeScript tiplari va API_ROUTES
├── db/
│   └── schema.sql           # TiDB jadval tuzilmasi
├── scripts/
│   └── migrate.mjs          # Migratsiya skripti (npm run db:migrate)
├── docs/
│   ├── API.md               # API shartnomasi
│   ├── ARCHITECTURE.md      # Arxitektura va realtime dizayni
│   └── DEPLOY.md            # Deploy bo‘yicha qo‘llanma
├── .github/workflows/
│   ├── ci.yml               # Typecheck + build
│   └── deploy.yml           # Worker + Pages deploy
├── .env.example             # Muhit o‘zgaruvchilari namunasi
└── package.json             # npm workspaces
```

---

## 🔧 Muhit o‘zgaruvchilari

To‘liq izohli namuna: [.env.example](.env.example).

| O‘zgaruvchi | Tavsif | Qayerda ishlatiladi |
|---|---|---|
| `TIDB_URL` | TiDB serverless ulanish manzili (`mysql://...`) | Worker / migratsiya |
| `TIDB_USERNAME` | TiDB foydalanuvchi nomi | Worker |
| `TIDB_PASSWORD` | TiDB paroli | Worker |
| `JWT_SECRET` | Token imzolash kaliti | Worker |
| `SMS_WEBHOOK_URL` | OTP yuboruvchi SMS provider webhook | Worker |
| `SMS_WEBHOOK_TOKEN` | SMS webhook autentifikatsiya tokeni | Worker |
| `ALLOW_DEMO_OTP` | `true` bo‘lsa javobda `demoCode` qaytariladi (faqat dev) | Worker |
| `MEDIA_PUBLIC_BASE_URL` | R2 fayllari uchun ommaviy CDN domeni | Worker / frontend |
| `VITE_API_URL` | Frontend API bazaviy manzili (bo‘sh = demo rejimi) | Frontend |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare hisob ID si | Deploy / Wrangler |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API tokeni | Deploy / Wrangler |
| `CF_PAGES_PROJECT` | Cloudflare Pages loyiha nomi (`50gram`) | Deploy |

> Qo‘shimcha: Worker → Durable Object ichki chaqiruvi uchun `INTERNAL_SECRET` nomli Wrangler secret ham kerak
> (`.env.example` ga kiritilmaydi, chunki faqat Worker muhitida ishlatiladi).

---

## 🚀 Deploy va havolalar

| Havola | Tavsif |
|---|---|
| [docs/DEPLOY.md](docs/DEPLOY.md) | TiDB, R2, Worker secrets, Pages va GitHub secrets sozlash |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Ma’lumot oqimi va realtime dizayni |
| [docs/API.md](docs/API.md) | REST + WebSocket shartnomasi |
| [.github/workflows/ci.yml](.github/workflows/ci.yml) | Har push/PRda typecheck + build |
| [.github/workflows/deploy.yml](.github/workflows/deploy.yml) | `main` ga pushda Worker va Pages deploy |

Ishlab chiqarishda `npm run deploy` (yoki GitHub Actions) ishlatiladi.
Deploy faqat barcha secretlar to‘g‘ri sozlangan bo‘lsa bajariladi; migratsiya **qo‘lda** amalga oshiriladi.

---

## 📜 Skriptlar

| Buyruq | Tavsif |
|---|---|
| `npm install` | Barcha workspace larning bog‘liqliklarini o‘rnatadi |
| `npm run dev` | API va Web serverlarini parallel ishga tushuradi |
| `npm run dev:api` | Faqat Worker (local) |
| `npm run dev:web` | Faqat Vite frontend |
| `npm run build` | Web va API ni ishlab chiqarish uchun yig‘adi |
| `npm run build:web` | Faqat frontend build |
| `npm run build:api` | Faqat Worker build |
| `npm run typecheck` | Web va API tiplarini tekshiradi |
| `npm run test` | Modullarning izolyatsiyalangan testlarini bajaradi |
| `npm run check:boundaries` | Feature modullari chegaralarini tekshiradi |
| `npm run deploy` | API va Web ni Cloudflare ga joylashtiradi |
| `npm run db:migrate` | `db/schema.sql` ni TiDB ga qo‘llaydi |

---

## 🤝 Loyihaga hissa qo‘shish

1. `main` dan yangi branch oching: `feature/qisqa-nom` yoki `fix/muammo-nom`.
2. TypeScript qoidalariga rioya qiling; yangi endpoint qo‘shganda `packages/shared` ga tip qo‘shing va `docs/API.md` ni yangilang.
3. Yuborishdan oldin:

   ```bash
   npm run typecheck
   npm run build
   ```

4. PR tavsifida nima o‘zgarganligi va qanday sinab ko‘rilganligini yozing.
5. Migratsiya va deploy o‘zgarishlari alohida PR bilan kelsin — CI **migratsiyani avtomatik bajarmaydi**.

---

## 📄 Litsenziya

MIT License. Foydalanish va o‘zgartirish erkin, copyright eslatrasi saqlanishi shart.

---

<p align="center">❤️ bilan 50gram jamoasi tomonidan yasalgan</p>

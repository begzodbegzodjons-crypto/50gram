# 50gram — O'zbek tilidagi messenjer

**50gram** — tez, xavfsiz va to'liq o'zbek tilidagi messenjer. Guruhlar, kanallar, video/ovozli qo'ng'iroqlar, jonli efirlar va har bir foydalanuvchiga moslashadigan keng sozlamalar.

> «50 gramm ortiqcha narsa yo'q» — tezlik va soddallik shiori.

## Asosiy imkoniyatlar

| Bo'lim | Imkoniyatlar |
| --- | --- |
| Suhbatlar | DM, o'qilmagan xabarlar, qadalgan suhbatlar, arxiv, papkalar, xabar qidiruvi (Ctrl+K) |
| Guruhlar | A'zo qo'shish, admin tayinlash, rollar, ovozsiz/qadash, guruh qo'ng'irog'i |
| Kanallar | Obunachilar, admin postlari, `@havola`, verified belgisi, jonli efir |
| Qo'ng'iroqlar | Video va ovozli qo'ng'iroq xonasi, kamera/mikrofon/ekran ulashish, ishtirokchilar, timer, tarix |
| Jonli efir | Kanal/guruhda efir boshlash, tomoshabinlar, chat, sifat tanlash, efirni tugatish va arxiv |
| Xabarlar | Matn, rasm (siqilgan), fayl, ovozli xabar, to'lov kvitansiyasi, javob, reaksiyalar, o'chirish |
| Sozlamalar | Mavzu, 8 ta rang, 6 ta fon, shrift, zichlik, burchak, animatsiya, bildirishnoma, maxfiylik, ma'lumotlar, efir sifati, hisob |
| Brend | 50gram logotipi (SVG), favicon, wordmark, gradient identifikatsiya |

## Demo hisoblar

Parol hammasi uchun: **`50gram`**

| Login | Ism | Izoh |
| --- | --- | --- |
| `ismoil` | Ismoil Karimov | Asosiy demo hisob (50gram asoschisi) |
| `behruz` | Behruz Umarov | Taekvondo murabbiyi |
| `nodira` | Nodira Yusupova | Frontend dasturchi |
| `sardor` | Sardor Aliyev | Biznes konsultant |
| `dilnoza` | Dilnoza Karimova | Dizayner |
| `jasur` | Jasurbek Tursunov | AI mutaxassisi |
| `kamola` | Kamola Rasulova | O'qituvchi |
| `xodim` | 50gram Xizmatlari | Rasmiy yordam xizmati |

Kirish sahifasidagi **«Demo hisobga bir bosishda kirish»** tugmasi yoki istalgan demo hisob ustiga bosish orqali darhol kiradi
(`GET /api/demo-kirish?login=ismoil`). Oddiy forma `POST /api/kirish` ga, ro'yxatdan o'tish `POST /api/royxat` ga yuboriladi —
sessiya cookie'si javobda to'g'ridan-to'g'ri o'rnatiladi (iframe va http/https preview'larda ham ishlaydi).

### Kirish qanday ishlaydi (cookie'siz ham)

Preview'lar ko'pincha iframe ichida ochiladi va brauzer uchinchi tomon cookie'larini bloklaydi. Shu sababli 50gram uch bosqichli zaxira sessiyasidan foydalanadi:

1. **Cookie** — `gram50_session` (imzolangan httpOnly).
2. **Havola tokeni** — `?s=<token>`; `src/middleware.ts` uni o'qib, so'rov sarlavhasiga qo'shadi va cookie yozishga urinadi. `SessionKeeper` komponenti ichki havolalarga tokenni avtomatik ulanadi.
3. **Demo zaxira sessiyasi** — token umuman bo'lmasa, foydalanuvchi `ismoil` demo hisobi bilan ichkariga kiritiladi (`DEMO_FALLBACK=off` bilan o'chiriladi, hisob nomi `DEMO_FALLBACK_USERNAME`).

Shu tufayli `/suhbatlar` har doim ochiladi; `/kirish` sahifasi esa istalgan hisobni tanlash uchun doim mavjud.

Muhim env o'zgaruvchilari:

| Kalit | Tavsif |
| --- | --- |
| `DEMO_FALLBACK` | `off` qilinsa, cookie'siz foydalanuvchi avtomatik kiritilmaydi |
| `DEMO_FALLBACK_USERNAME` | Zaxira demo hisob logini (standart `ismoil`) |

Muammo bo'lsa: parol `50gram`, `/api/health` `{"ok":true}` qaytarishi kerak.

## Texnologiyalar

- **Next.js 16 (App Router)** + React 19 server komponentlari
- **Drizzle ORM** + MySQL/TiDB Cloud Serverless (production HTTP drayver, lokal TCP mysql2)
- **Tailwind CSS v4** + CSS o'zgaruvchilar orqali mavzulashtirish
- **lucide-react** ikonkalari
- Sessiya: imzolangan `httpOnly` cookie + PBKDF2-SHA256 parol xeshi (`node:crypto`, Workers bepul reja CPU limitiga mos)
- API: `/api/chat/[id]/xabarlar` (GET polling, POST yuborish), `/api/chat/[id]/oqi`, `/api/qidiruv`, `/api/qongiroq/[id]`, `/api/health`

## Lokal ishga tushirish

```bash
git clone <repo-url> 50gram && cd 50gram
npm install
cp .env.example .env          # DATABASE_URL ni o'zgartiring
npx drizzle-kit push          # sxemani bazaga qo'llash
npm run dev                   # http://localhost:3000
```

Birinchi so'rovda demo ma'lumotlar avtomatik seed qilinadi (8 foydalanuvchi, suhbatlar, kanallar, efirlar, qo'ng'iroqlar tarixi).

Muhim env o'zgaruvchilari:

| Kalit | Tavsif |
| --- | --- |
| `TIDB_DATABASE_URL` | TiDB Cloud Serverless ulanish satri (mysql://) |
| `AUTH_SECRET` | Sessiya cookie imzosi uchun maxfiy kalit |
| `NEXT_PUBLIC_LIVE_HLS_URL` | (ixtiyoriy) HLS efir oqimi manzili |

## Arxitektura xaritasi

```
src/
├─ app/
│  ├─ (app)/                  # 3 ustunli asosiy qobiq
│  │  ├─ suhbatlar/[id]/      # chat, polling, composer, info panel
│  │  ├─ sozlamalar/          # 8 bo'limli keng sozlamalar
│  │  ├─ jonli/[slug]/        # efir studiyasi
│  │  ├─ qongiroqlar/         # qo'ng'iroqlar tarixi
│  │  ├─ kontaktlar/, profil/, yangi/{guruh,kanal}/
│  ├─ qongiroq/[id]/          # to'liq ekranli qo'ng'iroq xonasi
│  ├─ kirish/                 # kirish / ro'yxatdan o'tish
│  └─ api/                    # JSON API (polling, qidiruv, qo'ng'iroq holati)
├─ components/                # AppShell, ChatList, Sidebar, chat/*, live/*, call/*, settings/*
├─ db/                        # Drizzle sxema + seed
└─ lib/                       # auth, data (sorovlar), actions (server actions), format, ui
```

Tezlik uchun: server komponentlar, indekslangan so'rovlar (`messages(chat_id, created_at)`), 5 soniyalik yengil polling, rasmni brauzerda siqish, ortiqcha kutubxonalarsiz CSS.

## Test va tekshiruv

```bash
npm run typecheck
npm run lint
npm run build
```

## Deploy: GitHub + TiDB Cloud + Cloudflare

To'liq qo'llanma: **[docs/DEPLOY.md](docs/DEPLOY.md)**

1. **GitHub** — kodni repoga yuklang; `.github/workflows/deploy.yml` har push'da TiDB sxema → Workers deploy → health gate bajaradi.
2. **TiDB Cloud** — Serverless cluster (bepul); `TIDB_DATABASE_URL` GitHub secret sifatida; sxema `docs/tidb-schema.sql` CI'da avtomatik qo'llanadi.
3. **Cloudflare** — `@opennextjs/cloudflare` orqali Workers'ga deploy; Durable Objects/R2/KV/Calls ishlatilmaydi (bepul reja); media data URL sifatida TiDB'da.

> Production TiDB Cloud Serverless (MySQL) ustida ishlaydi — Cloudflare Workers'dan HTTP drayver orqali (`@tidbcloud/serverless`). Bepul reja limitlarida: Durable Objects, R2, KV, Calls ishlatilmaydi.

## Ma'lumotlar modeli

`users`, `user_settings`, `chats`, `chat_members`, `messages`, `reactions`, `calls`, `call_participants`, `live_streams`, `live_viewers`, `contacts`.

## Xavfsizlik

- Parollar `scrypt` + tasodifiy salt bilan xeshlanadi.
- Sessiya cookie `httpOnly`, `sameSite=lax`, HMAC-SHA256 imzo bilan.
- Har bir API so'rovda sessiya va suhbat a'zoligini tekshirish.
- Kanal postlarini faqat `egasi`/`admin` yoza oladi.
- Media hajmi cheklangan (rasm brauzerda 1400px gacha siqiladi).

## Cheklovlar / keyingi qadamlar

- Qo'ng'iroq va efir hozircha **lokal media demo**: kamera/mikrofon/ekran ishlaydi, lekin oqim boshqa qurilmaga WebRTC orqali uzatilmaydi. Production uchun Cloudflare Calls (SFU) yoki LiveKit integratsiyasi tavsiya etiladi — `docs/DEPLOY.md` da namuna.
- Push-bildirishnomalar (Web Push) va PWA offline rejimi keyingi relizda.
- TiDB Cloud'ga o'tishda Drizzle `mysql2` driveriga almashtiriladi (yo'riqnoma hujjatda).

---

© 2026 50gram jamoasi. O'zbek tilida, o'zbekchaga moslab yaratilgan.

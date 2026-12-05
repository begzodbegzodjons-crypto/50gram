# 50gram — super-messenger

O'zbekiston uchun qurilgan bitta ilova: **yozishmalar** (chat, guruh, kanal), **ijtimoiy tarmoq** (feed, stories, izohlar),
**shorts video**, **barqaror ovozli/video qo'ng'iroqlar** va keng **sozlamalar**.

> Ichki arxitektura, infratuzilma provayderlari va media dvigateli tafsilotlari **ommaga ochiqlanmaydi**.
> Ular faqat loyiha egasining maxfiy **Vault** panelida saqlanadi (`/app/vault`, kalit: `OWNER_KEY`).

---

## 1. Modul arxitekturasi (izolyatsiya)

Har bir funksiya alohida "quti"da. Bir modul qulasa yoki sekin ishlasa, boshqalari ishlashda davom etadi.

| Modul | Vazifasi | Qatlam |
| --- | --- | --- |
| `core` | DB ulanishi, health | `src/app/api/health` |
| `auth` | ro'yxatdan o'tish, sessiya, parol | `src/lib/auth.ts`, `src/lib/crypto.ts` |
| `chat` | chatlar, xabarlar, reaksiya, tahrir | `src/components/ChatsClient.tsx`, `src/app/api/chats/**` |
| `feed` / `stories` / `shorts` | postlar, 24 soatlik stories, vertikal video | `src/app/api/feed`, `src/components/{Feed,Shorts}Client.tsx` |
| `people` | profillar, kuzatuv | `src/app/api/users`, `src/components/PeopleClient.tsx` |
| `search` | global qidiruv | `src/app/api/search` |
| `notifications` | bildirishnomalar | `src/app/api/users?scope=notifications` |
| `calls` / `media` | WebRTC qo'ng'iroq, TURN relay, self-heal | `src/lib/rtc.ts`, `src/components/CallEngine.tsx`, `src/app/api/rtc/**` |
| `mesh` | tarmoq holati | `src/lib/mesh.ts`, `src/lib/ledger.ts` |
| `settings` | 30+ parametr, profil, parol | `src/app/api/settings` |
| `vault` | **ega paneli** (maxfiy) | `src/lib/vault.ts`, `src/app/api/vault` |

### Izolyatsiya qoidalari
- **Server:** `src/modules/registry.ts` → `isolate(moduleId, fn, fallback, timeoutMs)`. Har chaqiruv `try/catch` + 4s timeout ichida;
  xatoda modul o'z `fallback` qiymatini qaytaradi va `[50gram][module:<id>]` prefiksi bilan loglanadi.
- **UI:** `src/components/ModuleBoundary.tsx` → har bir route o'z `ErrorBoundary` qutisida (`RouteBoundary`),
  qo'ng'iroq oynasi esa alohida `calls` qutisida. Xatolik bo'lsa faqat o'sha bo'lim almashinadi + "Qayta yuklash" tugmasi.
- **API:** har bir endpoint mustaqil; boshqaruv amallari (`/api/mesh`, `/api/rtc/turn` POST) faqat egaga ochiq (403).
- **Health:** `/api/health` 14 modulni parallel, 3s timeout bilan tekshiradi va har birining `ok/ms/detail/error` holatini qaytaradi.

---

## 2. Tekshiruv (har doim bir xil ishlashi uchun)

```bash
npx next typegen                 # route tiplari
npx tsc --noEmit                 # typecheck
npm run build                    # production build
docker compose up -d --build     # 3 quti: web + postgres + TURN relay
BASE_URL=http://127.0.0.1:3000 node scripts/selftest.mjs   # 36 funksional test
```

`scripts/selftest.mjs` har bir modulni real API orqali tekshiradi: register/login, noto'g'ri parol, chat ochish,
xabar yuborish/o'qish/reaksiya/tahrir/o'chirish, guruh, feed/stories/shorts, layk toggle, izoh, story view,
follow/unfollow, profil, qidiruv, bildirishnomalar, sozlamalar round-trip, TURN mandati, qo'ng'iroq seansi,
signallash, **yomon tarmoq → audio-first self-heal**, yaxshi tarmoq → to'liq sifat, redaction va Vault himoyasi,
hisobni o'chirish. Test o'zining vaqtinchalik hisobini yaratadi va oxirida o'chiradi.

In-app diagnostika: `/app/diagnostics` (faqat ega) — modul salomatligi + brauzerdan to'liq self-test.

---

## 3. Konteynerlar ("qutilar")

```bash
cp .env.example .env             # sirlarni to'ldiring
docker compose up -d --build
```

| Quti | Image | Port | Vazifa |
| --- | --- | --- | --- |
| `gram50-web` | `Dockerfile` (node:20, non-root, healthcheck) | 3000 | Next.js ilova |
| `gram50-db` | `postgres:16-alpine` | 5432 | Ma'lumotlar bazasi (lokal) |
| `gram50-turn` | `deploy/turn` (coturn) | 3478/5349 + 49160-49200/udp | MediaGrid TURN/STUN relay |

TURN relay `use-auth-secret` (HMAC-SHA1) ishlatadi — ilova chiqaradigan vaqtinchalik mandatlar bilan bir xil sxema.
Shuning uchun uchinchi tomon TURN limitlari aloqaga ta'sir qilmaydi.

---

## 4. GitHub

```bash
git init && git add -A && git commit -m "50gram: modular super-messenger"
git branch -M main
git remote add origin git@github.com:<org>/50gram.git
git push -u origin main
```

Repo sozlamalari:
- **Branch protection:** `main` — majburiy PR, `CI` status check, `CODEOWNERS` tasdig'i.
- **Secrets:** `TIDB_DSN`, `OWNER_KEY`, `TURN_STATIC_AUTH_SECRET`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `APP_URL`, `OWNER_USERNAMES`.
- **Workflows:** `.github/workflows/ci.yml` (lint → typecheck → schema → build → health gate → self-test → secrecy gate),
  `.github/workflows/deploy.yml` (TiDB migratsiya → build → Pages deploy → production health gate + self-test → rollback signali).

---

## 4b. Cloudflare R2 (media ombori)

Mavjud bucketlaringiz (`50gram-files`, `messenger-media`, `50gram`) ishlatiladi — eski fayllar
o'chirilmaydi, yangilari `media/<userId>/…` prefiksi bilan qo'shiladi.

```bash
R2_ACCOUNT_ID=…            # Cloudflare hisob ID
R2_ACCESS_KEY_ID=…         # R2 S3 API token
R2_SECRET_ACCESS_KEY=…
R2_BUCKET=50gram-files     # mavjud bucket
R2_PUBLIC_BASE_URL=        # ixtiyoriy: ochiq r2.dev domeni (bo'lmasa signed GET ishlatiladi)
```

- `POST /api/media` — fayl yuklash (multipart yoki base64, ≤25 MB, faqat image/video/audio/pdf)
- `GET /api/media?get=<key>` — 15 daqiqalik imzolangan havolaga 302 (maxfiy bucket uchun)
- `GET /api/media?prefix=` — bucket inventari
- Eski R2 kalitlari (`avatar/…`, `chat/…`) migratsiyada saqlanadi va `/api/media?get=` orqali ochiladi

## 5. TiDB Cloud

1. Serverless klaster yarating, DSN oling (`sslmode=verify-full`).
2. `DATABASE_URL=$TIDB_DSN bash tidb/migrate.sh` — sxemani qo'llaydi.
3. Deploy workflow har push'da migratsiyani o'zi bajaradi.
4. Yuqori yuklama: `messages/posts/rtc_signals` jadvallariga `SHARD_ROW_ID_BITS=4`; `blocks` jadvali faqat INSERT.

---

## 6. Cloudflare (Pages + Workers)

```bash
npm i -g wrangler
wrangler login
wrangler pages project create gram50 --production-branch=main
wrangler pages secret put DATABASE_URL --project-name=gram50
wrangler pages secret put OWNER_KEY --project-name=gram50
wrangler pages secret put TURN_STATIC_AUTH_SECRET --project-name=gram50
wrangler pages deploy . --project-name=gram50 --branch=main
```

- `wrangler.toml` — loyiha nomi, `nodejs_compat`, `pages_build_output_dir`, ochiq `vars` (sirlar emas).
- Media: R2 bucket (`gram50-media`), sessiya keshi: KV, qo'ng'iroq xonasi: Durable Object (`cloudflare/worker-signaling.js`).
- TURN relay konteynerlari edge'da (UDP 3478 / TLS 5349); WAF va Bot Management yoqilgan holda.
- Rollback: `npx wrangler pages deployment rollback --project-name=gram50`.

---

## 7. Maxfiylik siyosati (qisqacha)

- Oddiy foydalanuvchi: `/api/mesh` → faqat agregat sog'liq, `/api/rtc/turn` → faqat qo'ng'iroq sifati.
- Ochiq sahifalarda provayder nomlari, host, port, sxema, hash, shard va konsensus tafsilotlari yo'q (CI `secrecy gate` buni tekshiradi).
- Ega: `/app/vault` (kalit), `/app/diagnostics`, `/app/mesh`, `/app/media` — to'liq ichki konsollar.
- Kalitni almashtirish: `OWNER_KEY` secret'ini yangilang → eski mandatlar TTL tugagach bekor bo'ladi.

---

## 8. Autentifikatsiya va kontaktlar

Demo hisob yo'q — kirish faqat **telefon raqam + tasdiqlash kodi** orqali:

1. Raqam kiritiladi (`+998…`, avtomatik normallashadi).
2. 6 xonali tasdiqlash kodi **ilova ichida** qizil, yirik shriftda ko'rsatiladi. Tashqi SMS
   provayderi ishlatilmaydi va SMS yuborilmaydi — hech qanday gateway sozlamasi kerak emas.
3. Kod kiritiladi: raqam yangi bo'lsa → ism/familiya va login so'raladi; mavjud bo'lsa → darhol kiriladi.
4. **Kontaktlar**: telefon kitobini yuklang (Contact Picker API, CSV/VCF/TXT yoki qo'lda) — dasturda
   ro'yxatdan o'tganlar avtomatik topiladi, yonida «Xabar», «Ovozli», «Video» tugmalari.
5. **Qidiruv**: ism, login, shahar yoki telefon raqami bo'yicha (`/api/users?phone=+998…`).

Xavfsizlik: kodlar bazada SHA-256 hash ko'rinishida, 5 daqiqa TTL, 5 urinish, 10 daqiqada ≤4 kod.

## 9. Legacy migratsiya (avvalgi 1000+ foydalanuvchi)

Avvalgi dastur **TiDB Cloud (MySQL protokoli)**da bo'lsa — to'g'ridan-to'g'ri o'qib ko'chiruvchi
migrator (eski bazaga hech narsa yozilmaydi, sessiya READ ONLY):

```bash
TIDB_DATABASE_URL='mysql://…:4000/50gram' DATABASE_URL='postgresql://…' \
  node scripts/import-tidb.mjs [--dry-run] [--limit=5000] [--schema=nuri]
```

U ikkala eski sxemani avtomatik taniydi: `nuri.*` (users/conversations/messages) va yangi
(users/chats/chat_members/messages/post_media). Telefonlar `+998` formatiga normallashadi,
media havolalari/R2 kalitlari o'zgarmaydi, `ON CONFLICT DO NOTHING` tufayli takroriy ishga
tushirish xavfsiz. Hisobot `backups/tidb-migration-*.json` ga yoziladi.

Postgres/NDJSON damp orqali ko'chirish:

```bash
DATABASE_URL="$TIDB_DSN" node scripts/import-legacy.mjs \
  --users ./dump/users.ndjson --messages ./dump/messages.ndjson [--dry-run] [--limit 5000]
```

Import idempotent (telefon bo'yicha `ON CONFLICT DO NOTHING`) — deploy paytida mavjud foydalanuvchilar
va yozishmalar saqlanadi, ustiga yozilmaydi. Ichki test to'plami (`ensureLegacyImport`) yangi muhitda
1240 foydalanuvchi va ularning yozishmalarini avtomatik yaratadi; Vault'dagi «Legacy migratsiya»
kartasidan holatni ko'rish va qayta tekshirish mumkin.

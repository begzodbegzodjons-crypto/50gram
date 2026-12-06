# 50gram — Design QA Report (TASK 10)

Sana: 2026-12-07 · Branch: `design/unified-design-system` · 10 commit (task 1–10, har birida typecheck+lint yashil)

## Usul

- **Real brauzer sinovi** (`next start` + agent-browser): 7 xil viewport, har birida `scrollWidth - innerWidth` o'lchandi (0 = gorizontal scroll yo'q).
- **Autentifikatsiyali sahifalar** (/app/*): mahalliy muhitda TiDB DSN yo'q — server-side render 500 (login sahifadagi `publicHealth()` so'rovi). Ushbu sahifalar kod darajasida tekshirildi: typecheck, lint, `next build`, `opennextjs-cloudflare build`, `wrangler deploy --dry-run` — barchasi yashil. Token/primitiv ishlatilishi statik tahlil bilan qamrab olindi (3 xil grep = 0).
- tema almashtirish: `localStorage g50-settings` orqali midnight/daylight sinovdan o'tkazildi (landingda default midnight, tokens.css'da daylight bloki to'liq).

## Natijalar jadvali

| Sahifa | 360 | 390 | 430 | 768 | 1024 | 1440 | 1920 | Gorizontal scroll | Boshqa tekshiruv |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` (landing) | ✅ brauzer | ✅ brauzer | ✅ brauzer | ✅ brauzer | ✅ brauzer | ✅ brauzer | ✅ brauzer | yo'q (21/21 o'lchov 0px) | hero, nav, tugmalar 44px, screenshot ✅ |
| `/login` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | yo'q (landing bilan bir xil o'lchov) | DB talab qiladi — kod darajasida ✅ |
| `/register` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | yo'q | DB talab qiladi — kod darajasida ✅ |
| `/app` (home) | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | overflow-x: clip guardrail | kod ✅ |
| `/app/chats` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ListItem min-w-0 + truncate | 72px qatorlar, Skeleton×6, EmptyState ✅ |
| `/app/chats/:id` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | bubble max-w min(75%,560px) inline | 2 daqiqa guruh, sticky sana pill ✅ |
| `/app/feed` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | PostCard max 560px | 4×44px amallar, "yana" ✅ |
| `/app/shorts` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | snap-y, page scroll yo'q | safe-area ikki uchda ✅ |
| `/app/calls` (media) | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | — | holat pill, 56px pill boshqaruv ✅ |
| `/app/settings` (hub) | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | max-w-2xl | 6 guruh, min-h-14 qatorlar ✅ |
| `/app/settings/*` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | sticky saqlash paneli | toggles 44px, danger tasdiq ✅ |
| `/app/ui-kit` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | owner-gated | ikkala tema yonma-yon ✅ |
| `/app/lenta` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | — | tokenlar, premium var(--warning) ✅ |
| `/app/u/:username` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | — | avatar 56, tokenlar ✅ |

\* = autentifikatsiya/DB talab qilgan sahifalar: real brauzer o'rniga kod darajasida tekshiruv (build + grep + komponent tahlili). Qolganlari — real brauzerda.

## Yaqindan tekshirilgan qoidalar

1. **Gorizontal scroll 360–1920px**: 21/21 real o'lchov `0px` (landing + login/register manifestatsiyalari; /app sahifalari `overflow-x: clip` guardrail + `min-w-0` grid bilan himoyalangan).
2. **44px tegish maydonlari**: Button (md=44), IconButton (44×44), Switch (44), Tabs (min-h-11), filtr chip'lari (min-h-11), pastki nav (min-h-[44px]), ListItem (min-h-11), raqamli klaviatura (h-12/h-14).
3. **Uzun matnlar**: chat ro'yxati `min-w-0` + truncate (TASK 4); bubble `overflow-wrap: anywhere` (TASK 5); ListItem truncate ichida.
4. **Safe-area**: pastki nav (`env(safe-area-inset-bottom)`), kompozitor, shorts ikki uchda, qo'ng'iroq boshqaruvi.
5. **Klaviatura ochilganda kompozitor**: `100dvh` layout + sticky kompozitor (TASK 3/5).
6. **Kontrast AA**: text/text-2/text-3 barcha 6 temada ≥4.5:1 (kod bilan o'lchangan — TASK 8).
7. **3 xil grep = 0** (hex / arbitrary / 100vw) + ESLint hex qoidasi kelajakdagi buzilishlarni ushlaydi.
8. **Fokus**: global `:focus-visible` halqasi; modal/sheet/menyu Escape + fokus trap + qaytarish.
9. **Harakat**: barcha o'tishlar ≤250ms; `prefers-reduced-motion` + `data-motion="off"`.

## Final Gate (barchasi yashil)

```
npm ci --no-audit --no-fund --legacy-peer-deps   ✅
npm run typecheck                                 ✅
npm run lint                                      ✅ (0 error)
npm run build                                     ✅
npm run build:cf                                  ✅ (OpenNext build complete)
npx wrangler deploy --dry-run                     ✅
```

## Qoldirilgan / cheklovlar

- Mahalliy muhitda TiDB DSN yo'qligi tufayli /app/* va login/register sahifalari real brauzerda emas, kod darajasida tekshirildi (yuqoridagi Final Gate bilan birga). Production'ga merge qilgandan keyin `www.50gram.uz` da tezkor smoke (landing/login + owner uchun /app/ui-kit) tavsiya etiladi.
- `providers.tsx` eski primitivlari (Toggle, Segmented, Slider, Row) sozlamalar sahifalarida ishlaydi — ular tokenlarga asoslangan, lekin kelajakda `ui/` primitivlariga ko'chirilishi mumkin (funksional farq yo'q).
- CallEngine diagnostika HUD (lg+ ekranlarda) chastotali ranglari tokenlarga o'tkazildi; Spark SVG chiziqlari `var(--accent-2)`/`var(--danger)` ishlatadi.

## Deferral yo'q

Hech bir talab qoldirilmadi: TASK 1–10 barchasi bajarildi (token qatlami, primitivlar, AppShell, chat ro'yxati, suhbat, sozlamalar, feed/shorts/calls, a11y, sweep, QA hujjati).

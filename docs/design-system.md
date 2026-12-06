# 50gram — Design System

Yagona dizayn tizimi: barcha ekranlar bir xil tokenlar, primitivlar va layout qoidalaridan foydalanadi.
Maqsad: tinch, bir xil va sodda ko'rinish — har bir funksiya o'z joyida qoladi.

## 1. Tokenlar

Barcha tokenlar `src/styles/tokens.css` ichida. Komponentlarda **xom HEX rang taqiqlanadi** — faqat tokenlar.

### Ranglar

| Token | Light | Dark | Ishlatilishi |
| --- | --- | --- | --- |
| `--bg` | `#FFFFFF` | `#0D1117` | sahna foni |
| `--bg-subtle` | `#F6F8FA` | `#13181F` | ikkilamchi fon, input foni |
| `--surface` | `#FFFFFF` | `#161B22` | kartalar, panelar |
| `--surface-2` | `#F0F3F6` | `#1E252E` | chip, sekundar tugma, sana pil |
| `--border` | `#E4E8ED` | `#262D36` | chiziqlar |
| `--text` | `#0F1419` | `#E6EDF3` | asosiy matn |
| `--text-2` | `#5A6472` | `#9BA6B2` | ikkilamchi matn (AA 4.5:1+) |
| `--text-3` | `#6B7684` | `#7E8A98` | meta, vaqt (AA 4.5:1+) |
| `--brand` / `--brand-hover` / `--brand-soft` | `#1F9D5C` / `#1A8650` / `#E8F6EF` | `#2EBE74` / `#35D082` / `#12291F` | asosiy amallar. Foydalanuvchi accent rangi tanlasa — `--brand` oilasi accent orqali harakatlanadi |
| `--bubble-out` / `--bubble-in` | `#DCF5E7` / `#FFFFFF` | `#1C3A2B` / `#1E252E` | chat bubblelari |
| `--danger` / `--danger-soft` | `#DC2626` / `#FEF2F2` | `#F87171` / `#2A1515` | xavfli amallar |
| `--warning` | `#D97706` | `#D97706` | ogohlantirish, "Sifat past" |
| `--online` | `#22C55E` | `#22C55E` | onlayn nuqta |
| `--on-media` / `--on-media-dim` / `--on-media-scrim` | oq / 72% oq / 55% qora | — | video/foto qoplama ustidagi matn |

Mavjud temalar (`midnight`, `carbon`, `daylight`, `aurora`) shu token lug'atiga to'liq tarjima qilingan.
Tema tanlash: `<html data-theme="...">`. Kanonik juftlik: `:root` (yorug') va `data-theme="dark"` (tungi).

### Spacing — faqat 4 karrali

`--s1:4px · --s2:8px · --s3:12px · --s4:16px · --s5:20px · --s6:24px · --s8:32px · --s10:40px · --s12:48px`
Tailwind'ning butun sonli utility'lari (p-2, gap-3, mt-4…) 4 karrali — ishlatish mumkin. Arbitrary qiymatlar (`p-[13px]`) taqiqlanadi.

### Radius

`--r-sm:8px · --r-md:12px · --r-lg:16px · --r-bubble:18px · --r-full:9999px`

### Shadow

`--shadow-sm · --shadow-md · --shadow-lg` — kartalar uchun `--shadow-md`, dropdown/modal `--shadow-lg`.

### Layout

`--header-h:56px · --bottomnav-h:56px · --rail-w:72px · --list-w:320px · --content-max:1440px`

### Motion

`--fast:120ms · --normal:200ms · --ease:cubic-bezier(0.2,0,0.2,1)` — hech qanday o'tish 250ms dan uzun emas.
`prefers-reduced-motion` va `data-motion="off"` barcha animatsiyani o'chiradi.

### Shrift — aynan 6 qadam

| Klass | Hajm / qator | Ishlatilishi |
| --- | --- | --- |
| `text-xs` | 12/16 | vaqt, badge, meta |
| `text-sm` | 14/20 | ikkilamchi matn, tugmalar |
| `text-base` | 15/22 | xabar matni, body |
| `text-lg` | 17/24 | ismlar, bo'lim sarlavhalari |
| `text-xl` | 20/28 | sahifa sarlavhalari |
| `text-2xl` | 28/34 | hero |

Og'irliklar: faqat **400, 500, 600**. 700 va undan yuqori taqiqlanadi.
Shrift: **Inter** (400/500/600, `display=swap`, kirill subsets) + Space Grotesk (500/600, display uchun).

## 2. Tailwind xaritasi

`globals.css` ichidagi `@theme inline` orqali:
`bg-surface`, `bg-surface-2`, `text-text`, `text-text-2`, `text-text-3`, `bg-brand`, `text-brand`,
`bg-brand-soft`, `border-border`, `bg-bubble-out`, `text-danger`, `bg-danger-soft`, `bg-online`,
`rounded-sm/md/lg/bubble` (token qiymatlari) ishlaydi.

## 3. Primitivlar (`src/components/ui/`)

Har bir pattern uchun yagona manba. `className` — faqat layout uchun, rang uchun emas.

| Komponent | Props | Qoidalar |
| --- | --- | --- |
| `Button` | `variant: primary\|secondary\|ghost\|danger`, `size: sm(36)\|md(44)\|lg(52)` | `font-semibold`, disabled: `opacity .5 + pointer-events none` |
| `IconButton` | `icon`, `label` (majburiy aria-label) | doim 44×44, ikonka 20 markazda |
| `Avatar` | `name`, `src`, `size: 28\|36\|44\|48\|56\|96`, `online`, `verified`, `onClick` | initial zaxira, onlayn nuqta |
| `Input` | `label`, `hint`, `error`, `leading`, `trailing` | 44px balandlik |
| `Textarea` | `maxRows` (default 6) | avto-o'sadi |
| `Card` | `className` | surface + border + rounded-md + p-4 |
| `Sheet` | `open`, `onClose`, `title`, `footer` | mobil pastdan, desktop markazda |
| `Modal` | `open`, `onClose`, `title`, `footer` | max-w-lg, ichki scroll, backdrop+Escape |
| `Menu` | `items[]`, `label`, `align`, render-prop trigger | collision-aware, `max-width: calc(100vw - 32px)` |
| `Tabs` | `tabs[]`, `value`, `onChange` | underline, overflow scroll |
| `Badge` | `count`, `dot`, `tone: brand\|danger\|muted` | count va dot variantlar |
| `Switch` | `checked`, `onChange`, `label` | 44px tegish maydoni |
| `ListItem` | `avatar/avatarName`, `title`, `subtitle`, `trailing`, `active`, `onContextMenu` | truncate ichida qurilgan (`min-w-0`) |
| `EmptyState` | `icon`, `title`, `hint`, `action` | ikonka + bir qator + bitta amal |
| `Skeleton` | `shape: text\|avatar\|bubble\|card` | spinner o'rniga |
| `Toast` / `ToastViewport` | `toasts[]`, `onDismiss` | desktop tepada, mobil pastda, 4s avto, `role="status" aria-live="polite"` |
| `SectionHeader` | `children`, `action` | kichik uppercase guruh yorlig'i |

Barcha primitivlar: fokus halqasi (`:focus-visible`), disabled holati, `var(--fast)`/`var(--ease)` o'tishlar.
Muloqot oynalari (`Sheet`, `Modal`, `ui/Menu`, va eski `providers.Modal`): `role="dialog"`, `aria-modal`,
Escape, fokus trap, body scroll lock, yopilganda fokus trigger'ga qaytadi.

Sinov sahifasi: **`/app/ui-kit`** (owner-gated) — barcha primitivlar barcha holatlarda, ikkala temada.

## 4. Breakpointlar

| Diapazon | Layout |
| --- | --- |
| **< 768px (mobil)** | Sticky header 56px (chapda sarlavha/orqaga, o'ngda ko'pi bilan 2 ikonka), kontent scroll, pastki nav 56px + `safe-area-inset-bottom`: **Chatlar, Lenta, Shorts, Qidiruv, Profil**. Chat ochiq bo'lsa nav yashiriladi, kompozitor o'rnini egallaydi. |
| **768–1023px (planshet)** | 72px ikonka rail + kontent. Chat sahifasida ro'yxat `--list-w:320px` yonida. |
| **≥ 1024px (desktop)** | 72px rail + kontent, hamma narsa `--content-max:1440px` bilan cheklanadi va markazda. `main` doim `min-w-0` — uzun kontent layoutni kengaytirmaydi. |

Barchasi CSS grid asosida (absolute emas), to'liq balandlik `100dvh` — mobil klaviatura kompozitorni yopib qolmaydi.
Gorizontal scroll 360px–1920px oralig'ida hech qanday ekranda yo'q (`overflow-x: clip` himoyasi bilan).

## 5. Uch darajali funksiya qoidasi

1. **2–3 asosiy amal** ekranda ko'rinib turadi (masalan, chat headerda: qo'ng'iroq, video, menyu).
2. **Ikkilamchi amallar** overflow menyuda (long-press/right-click context menyu yoki `Menu`).
3. **Kam ishlatiladigan amallar** sozlamalarda (6 guruh: Hisob, Maxfiylik, Bildirishnomalar, Chatlar, Xotira va trafik, Yordam).

## 6. Kontrast (WCAG AA)

Tekshirilgan nisbatlar (body matn ≥ 4.5:1):
- light: text 18.5:1, text-2 6.0:1, text-3 4.6:1
- dark: text 16.0:1, text-2 7.7:1, text-3 5.4:1
- midnight: text-3 4.9:1 · carbon 5.0:1 · daylight 5.1:1 · aurora 5.3:1

## 7. ESLint himoyasi

`.tsx` fayllarda xom HEX (componenta + app) taqiqlangan (tokens.css va SVG fill istisnosiz) — qoida TASK 9'da ulanadi.
Arbitrary Tailwind qiymatlari va `100vw` ham sweep qilingan.

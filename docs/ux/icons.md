# Ikonka xaritasi (TASK 15)

Aynan bir xil ikonka — aynan bir xil ma'no. Manba: `src/components/icons.tsx`.

| Ikonka | Ma'no | Qayerda |
| --- | --- | --- |
| `chat` | Chatlar / suhbat | pastki nav, rail, empty state |
| `feed` | Lenta | pastki nav, rail |
| `shorts` | Shorts / vertikal video | pastki nav, rail, chip |
| `people` | Profil / odamlar | pastki nav (Profil), rail, menyu |
| `search` | Qidiruv | Chatlar/Lenta header, ⌘K palette |
| `plus` | Yangi narsa yaratish | header (yangi chat), stories, sheet |
| `edit` | Yozish / tahrirlash | FAB (yangi xabar), profil tahrirlash |
| `phone` | Ovozli qo'ng'iroq | chat header, qo'ng'iroqlar qatori |
| `video` | Video qo'ng'iroq / MediaGrid kontekstida — video | chat header, menyu |
| `more` | ⋯ overflow menyu | har doim o'ng-yuqori |
| `arrowLeft` | Orqaga | har doim chap-yuqori (mobil) |
| `close` | Yopish / bekor qilish | modal, sheet, banner |
| `check` | Yuborildi / tasdiq | tick, toast ok |
| `doubleCheck` | Yetkazildi / o'qildi | tick |
| `clock` | Kutilmoqda (optimistic) | bubble tick |
| `mute` | Ovoz o'chiq / ovozsiz qilish | chat qatori, menyu |
| `volume` | Ovoz yoqiq | shorts |
| `pin` | Qadash | chat qatori, menyu |
| `heart` | Like | feed, shorts |
| `comment` | Izoh | feed, shorts |
| `share` | Ulashish / havola | feed, shorts, profil |
| `bookmark` | Saqlash | feed amallari |
| `send` | Yuborish / xabar | composer, ko'ng'iroq konsoli |
| `clip` | Fayl biriktirish | composer attach |
| `image` | Rasm / Galereya | attach sheet |
| `camera` | Kamera | attach sheet |
| `mic` | Ovozli xabar (placeholder) | composer |
| `smile` | Emoji / reaksiya | composer, bubble |
| `reply` | Javob berish | bubble amallari |
| `trash` | O'chirish (har doim danger, oxirgi) | menyular |
| `lock` | Bloklash / himoyalangan | chat info, shifrlash belgisi |
| `shield` | Admin / boshqaruv | chat info, Boshqaruv |
| `settings` | Sozlamalar | Profil header |
| `sparkle` | QR / premium belgisi | profil ⋯, kanal |
| `bolt` | Kanal / jonli | chat qatori, JONLI |
| `eye` | Ko'rish / diagnostika | menyu, HUD |
| `logout` | Chiqish | menyu, sessiyalar |
| `globe` | Qurilma / til | sessiyalar |
| `bell` | Bildirishnomalar | header |
| `chevron` | Ochish / davom etish | qatorlar, palette |
| `database` | Xotira | xotira sozlamalari, TiDB |
| `cloud` | Cloudflare / tarmoq | holat panellari |
| `mesh` | Tizim holati (To'r) | holat sahifalari |

Qoidalar:
- Har bir ikonka-only tugmada `aria-label` o'zbek lotin tilida bor.
- Xavfli amallar (`trash`, bloklash) — doim ro'yxat oxirida, `--danger` rangda, tasdiq bilan.
- `--brand` rang faqat: send tugma, aktiv nav ikonka, FAB, qo'ng'iroqni javoblash, onlayn nuqta, o'qilgan tick, aktiv filtr chip.

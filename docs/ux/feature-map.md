# 50gram — Funksiyalar xaritasi (TASK 0)

Maqsad: qayta loyihalashdan OLDIN har bir foydalanuvchiga ko'rinadigan funksiyani ro'yxatga olish va
har biri yangi joyida qolishini isbotlash. **Birorta funksiya o'chirilmaydi.**

Ustunlar: Funksiya · Hozirgi joy · Hozirgi bosishlar · Qatlam (1=kunlik, 2=haftalik, 3=oylik/kam) ·
Yangi joy · Yangi bosishlar · Holat.

Holat belgilari:
- ✅ — funksiya mavjud va qayta loyihalashdan keyin ham ishlaydi (joyi o'zgarsa jadvalda ko'rsatilgan)
- ➕ — mavjud funksiya, joyi yangi tizimda yanada oson topiladi
- ⚠️ — UI bor yoki spec so'raydi, lekin **backend API yo'q** (2-hard rule ga ko'ra API o'zgarmaydi) —
  "Joylashtirilmagan funksiyalar" bo'limida tushuntirilgan, o'chirilmagan

## Chat — yozishish

| Funksiya | Hozirgi joy | Hozir | Qatlam | Yangi joy | Yangi | Holat |
| --- | --- | --- | --- | --- | --- | --- |
| Matn yuborish | Composer (Enter) | 1 | 1 | Composer, Enter=yuborish (desktop) | 1 | ✅ |
| Media yuborish (rasm/video) | Attach panel (havola + R2 yuklash) | 2 | 1 | Attach sheet: Galereya / Kamera | 2 | ✅ |
| Fayl yuborish | Attach panel (R2 yuklash) | 2 | 2 | Attach sheet: Fayl | 2 | ✅ |
| Ovozli xabar | Mic ikonkasi (bo'sh maydonda) | — | 2 | Composer mic (placeholder) | — | ⚠️ yozib olish API yo'q |
| Joylashuv yuborish | — | — | 3 | — | — | ⚠️ API yo'q |
| Kontakt yuborish | — | — | 3 | — | — | ⚠️ API yo'q |
| Javob berish (reply) | Xabar ustida hover → reply | 2 | 1 | Long-press sheet + swipe-right | 1 harakat | ✅ |
| Reaksiya (❤ + 8 emoji) | Double-click + emoji panel | 1–2 | 1 | Long-press sheet: 6 tez emoji qator | 1–2 | ✅ |
| Nusxa olish (copy) | — | — | 2 | Long-press sheet: Nusxa olish (clipboard) | 2 | ➕ client-side |
| Uzatish (forward) | — | — | 2 | — | — | ⚠️ API yo'q |
| Tahrirlash | — | — | 2 | — | — | ⚠️ API yo'q |
| O'chirish (hamma uchun) | Hover → trash (DELETE /api/messages/:id) | 2 | 2 | Long-press sheet → O'chirish (danger, oxirgi) | 2 | ✅ |
| Faqat men uchun o'chirish | — | — | 2 | — | — | ⚠️ API yo'q |
| Xabarni qadash | — | — | 3 | — | — | ⚠️ API yo'q |
| Yulduzcha | — | — | 3 | — | — | ⚠️ API yo'q |
| Bir nechtani tanlash | — | — | 3 | — | — | ⚠️ API yo'q |
| Shikoyat | — | — | 3 | — | — | ⚠️ API yo'q |
| Chatda qidirish | Global ⌘K palette (xabarlar scope) | 2 | 2 | Header ⋯ → Chatda qidirish (client filtr) | 2 | ➕ |
| Himoyalangan xabar (blockHash) | Bubble ichida lock belgisi | 0 | 1 | Bubble ichida, o'zgarmaydi | 0 | ✅ |

## Chat — boshqaruv

| Funksiya | Hozirgi joy | Hozir | Qatlam | Yangi joy | Yangi | Holat |
| --- | --- | --- | --- | --- | --- | --- |
| Chatni ovozsiz qilish | Context menyu (long-press) | 2 | 2 | Long-press menyu: Ovozsiz qilish | 2 | ✅ |
| Chatni qadash | Context menyu | 2 | 2 | Long-press menyu: Qadash | 2 | ✅ |
| Tarixni tozalash | Context menyu + chat info (action:clear) | 2–3 | 3 | Header ⋯ → Tarixni tozalash (danger) | 3 | ✅ |
| Chatni o'chirish / tark etish | Context menyu + chat info (mode=hide/leave) | 2–3 | 3 | Header ⋯ → Chatni o'chirish (danger, oxirgi) | 2 | ✅ |
| Bloklash (direct) | Chat info (POST /api/blocks) | 3 | 3 | Header ⋯ → Bloklash (danger) | 3 | ✅ |
| Umumiy ma'lumot (chat info) | Header more → Modal | 2 | 2 | Ismni bosish → Chat info sahifasi | 2 | ✅ |
| Umumiy media | Chat info (hisoblagichlar) | 3 | 3 | Chat info: media tab | 3 | ✅ |
| A'zolar ro'yxati | Chat info pastki bo'lim | 3 | 3 | Chat info → A'zolar | 3 | ✅ |
| Arxivlash | — | — | 2 | — | — | ⚠️ API yo'q (yaqin: mode=hide) |
| O'qilmagan deb belgilash | — | — | 2 | — | — | ⚠️ API yo'q |

## Qo'ng'iroqlar

| Funksiya | Hozirgi joy | Hozir | Qatlam | Yangi joy | Yangi | Holat |
| --- | --- | --- | --- | --- | --- | --- |
| Ovozli qo'ng'iroq | Chat header phone tugma | 1 | 1 | Chat header phone (o'zgarmaydi) | 1 | ✅ |
| Video qo'ng'iroq | Chat header video tugma | 1 | 1 | Chat header video | 1 | ✅ |
| Qo'ng'iroq tarixi | — (tarix API yo'q) | — | 2 | Chatlar tepasida "Qo'ng'iroqlar" qatori → /app/chats/calls | 1 | ⚠️ tarix API yo'q; /app/media (MediaGrid) qo'ng'iroq konsoli mavjud |
| Kirish/qabul, tiklash, minimizatsiya | CallEngine overlay | 0–1 | 1 | O'zgarmaydi (prezentatsiya saqlanadi) | — | ✅ |

## Guruh / kanal

| Funksiya | Hozirgi joy | Hozir | Qatlam | Yangi joy | Yangi | Holat |
| --- | --- | --- | --- | --- | --- | --- |
| Guruh yaratish | Header + → CreateChatModal/Modal | 2 | 2 | Yangi chat sheet → Yangi guruh | 2 | ✅ |
| Kanal yaratish | Xuddi shu | 2 | 2 | Yangi chat sheet → Yangi kanal | 2 | ✅ |
| Nomi/rasm/tavsif update | ChannelManager (action:update) | 3 | 3 | Boshqaruv → Asosiy | 3 | ✅ |
| Admin qilish / olish | ChannelManager (promote/demote) | 3 | 3 | Boshqaruv → A'zolar / Adminlar | 3 | ✅ |
| Chiqarish (kick) | ChannelManager (kick) | 3 | 3 | Boshqaruv → A'zolar (member sheet) | 3 | ✅ |
| Ban / unban / restrict | — | — | 3 | — | — | ⚠️ API yo'q (kick bor) |
| Sekin rejim | — | — | 3 | — | — | ⚠️ API yo'q |
| Kim yozishi mumkin (chat-level) | — | — | 3 | — | — | ⚠️ API yo'q (user-level sozlama bor) |
| Qo'shilishni tasdiqlash | — | — | 3 | — | — | ⚠️ API yo'q |
| Taklif havolalari | — | — | 3 | — | — | ⚠️ API yo'q |
| Jonli efir (boshlash) | Chat info → LivePanel | 3 | 2 | Chat info → Jonli efir / Boshqaruv → Jonli efir | 3 | ✅ |
| Faollik jurnali | — | — | 3 | — | — | ⚠️ API yo'q |
| Kanalni o'chirish (destroy) | ChannelManager (action:destroy) | 3 | 3 | Boshqaruv → Xavfli zona (danger, tasdiq bilan) | 3 | ✅ |

## Lenta / Story / Shorts / Jonli

| Funksiya | Hozirgi joy | Hozir | Qatlam | Yangi joy | Yangi | Holat |
| --- | --- | --- | --- | --- | --- | --- |
| Post joylash | Lenta composer modal | 2 | 2 | Lenta FAB → Post | 2 | ✅ |
| Story joylash | Lenta "Story" tugma | 2 | 2 | Lenta stories qatori → Mening Story + FAB | 2 | ✅ |
| Story ko'rish | StoryViewer (5s avto) | 1 | 1 | Stories qatori (o'zgarmaydi) | 1 | ✅ |
| Story ko'ruvchilar | view hisoblagich | — | 3 | — | — | ⚠️ ro'yxat API yo'q (count bor) |
| Close friends | — | — | 3 | — | — | ⚠️ API yo'q |
| Short video joylash | Shorts → Modal | 2 | 2 | Shorts FAB | 2 | ✅ |
| Like / izoh / ulash / saqlash | PostCard amallari | 1–2 | 1 | O'zgarmaydi (tokenlar bilan) | 1–2 | ✅ |
| Saqlangan postlar | Toast only ("Saqlangan...") | 1 | 3 | Profil → Saqlangan postlar qatori | 1+ | ⚠️ saqlash API yo'q (toast bor) |
| Hashtag sahifa | /api/search tags (⌘K) | 2 | 3 | Lenta qidiruv orqali | 2 | ✅ |
| Jonli efir ko'rish | LivePanel chat info ichida | 3 | 2 | Chat info → Jonli efir | 3 | ✅ |
| Jonli ishtirokchilar boshqaruvi | LivePanel host controls | 3 | 3 | Ishtirokchilar drawer | 2–3 | ✅/⚠️ (LivePanel imkoniyatlari ichida) |
| Jonli chat moderatsiyasi | — | — | 3 | — | — | ⚠️ API yo'q |

## Profil va sozlamalar

| Funksiya | Hozirgi joy | Hozir | Qatlam | Yangi joy | Yangi | Holat |
| --- | --- | --- | --- | --- | --- | --- |
| Profil ko'rish | /app/u/:username | 2 | 2 | /app/profile (o'zim) + /u/:username (ochiq) | 1 | ➕ |
| Profil tahrirlash | Sozlamalar → Hisob | 2 | 2 | Profil → "Profilni tahrirlash" | 2 | ✅ |
| Username | Hisob formasi | 3 | 3 | Hisob | 3 | ✅ |
| Maxfiylik (oxirgi faollik, kim yoza oladi) | Sozlamalar → Maxfiylik | 2 | 3 | Sozlamalar → Maxfiylik | 2 | ✅ |
| Bloklanganlar ro'yxati | Maxfiylik → BlockedList | 2 | 3 | Maxfiylik (o'zgarmaydi) | 2 | ✅ |
| Sessiyalar | Hisob → Faol sessiyalar | 2 | 3 | Profil → Qurilmalar va sessiyalar | 2 | ✅ |
| Ikki bosqichli himoya | Hisob → 2FA toggle | 2 | 3 | Hisob (o'zgarmaydi) | 2 | ✅ |
| Tema (4 tema + accent) | Chatlar → Mavzu/Accent | 2 | 3 | Chatlar (o'zgarmaydi) | 2 | ✅ |
| Til | Hisob → Til | 3 | 3 | Chatlar → Til (spec bo'yicha ko'chirildi) | 3 | ➕ uz-Cyrl qo'shiladi |
| Xotira / kesh | Xotira va trafik | 2 | 3 | Xotira va trafik (o'zgarmaydi) | 2 | ✅ |
| Kam trafik rejimi | Xotira → dataSaver toggle | 2 | 3 | Xotira (offline task'da media'ga ulanadi) | 2 | ✅ |
| Chiqish | Yordam → Xavfli zona | 2 | 3 | Yordam (o'zgarmaydi) | 2 | ✅ |
| Hisobni o'chirish | Yordam → Xavfli zona (O'CHIRISH tasdiq) | 3 | 3 | Yordam (o'zgarmaydi) | 3 | ✅ |
| Vault (maxfiy bo'lim) | Maxfiylik → Vault'ni ochish | 2 | 3 | Maxfiylik (o'zgarmaydi) | 2 | ✅ |
| Spider Mesh | Xotira → SpiderMeshPanel | 2 | 3 | Xotira (o'zgarmaydi) | 2 | ✅ |
| Odamlar / qidiruv | /app/people + ⌘K | 2 | 2 | Chatlar header qidiruv + "Odam qidirish" empty state | 2 | ➕ |
| Kontaktlar | /app/contacts | 2 | 2 | Profil qatorlari + ⋯ menyu | 2 | ➕ |
| Tizim holati (To'r) | /app/mesh + ⋯ menyu | 2 | 3 | Profil qatorlari + ⋯ menyu | 2 | ➕ |
| MediaGrid (qo'ng'iroq konsoli) | /app/media | 2 | 2 | Qo'ng'iroqlar qatori + Profil qatorlari | 2 | ➕ |

## Navigatsiya (yangi 4 tab)

| Yangi tab | Ichida |
| --- | --- |
| Chatlar | chat ro'yxati, qo'ng'iroqlar qatori, filtr chips, yangi chat FAB |
| Lenta | feed, stories, post/story FAB, qidiruv |
| Shorts | vertikal video, FAB |
| Profil | profil, stats, qo'ng'iroqlar/sessiyalar qatorlari, Sozlamalar gear |

Eski 5-tab (Chatlar/Lenta/Shorts/Qidiruv/Profil) → yangi 4-tab: **Qidiruv** tab olib tashlanmaydi —
Chatlar va Lenta header'laridagi qidiruv ikonkasiga (⌘K palette) ko'chadi. Kontaktlar/Sozlamalar/
Odamlar/To'r/MediaGrid tab'dan **Profil qatorlari va ⋯ menyu**ga ko'chadi — hech biri yo'qolmaydi.

## Joylashtirilmagan funksiyalar (sababi bilan)

Bular **spec'da tilga olingan, lekin hozirgi backend'da API yo'q** bo'lgan imkoniyatlar.
2-hard rule (API o'zgarmaydi) tufayli yangi API yozilmaydi; UI'da soqov tugma paydo qilish
foydalanuvchini aldash bo'lgani uchun ular menyu/sheet'larga **qo'shilmadi** va bu yerda ro'yxatlandi:

1. **Ovozli xabar yozib olish** — mic ikonka UI'da bor; MediaRecorder yozib olish + yuklash API yo'q.
2. **Joylashuv / Kontakt yuborish** — attach sheet'ga qo'shish uchun DTO va API yo'q.
3. **Uzatish (forward), Tahrirlash, Faqat men uchun o'chirish, Xabarni qadash, Yulduzcha,
   Bir nechtani tanlash, Shikoyat** — message-level API yo'q (faqat delete-for-everyone bor).
4. **Arxivlash, O'qilmagan deb belgilash** — chat-level API yo'q (mute/pin/hide bor).
5. **Ban/unban/restrict, sekin rejim, chat-level "kim yoza oladi", qo'shilishni tasdiqlash,
   taklif havolalari, faollik jurnali** — guruh/kanal API'da faqat update/promote/demote/kick/
   members/destroy/clear bor.
6. **Qo'ng'iroq tarixi** — calls jurnali API yo'q; /app/media (MediaGrid) konsoli + qo'ng'iroqlar
   qatori mavjud.
7. **Story ko'ruvchilar ro'yxati, close friends, jonli chat moderatsiyasi, saqlangan postlar
   API** — count/toast darajasida; ro'yxat API yo'q.
8. **Report user** — API yo'q.

Bularning barchasi keyingi bosqich uchun API taklifi sifatida yozilishi mumkin — bu PR'da **kod yo'q**.

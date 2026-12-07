# Topilgan logika xatolari (TASK hard rule 10)

Ushbu PR davomida topilgan, lekin bu PR'da tuzatilmagan (faqat prezentatsiya qatlamiga tegilgan) xatolar.

1. **Auth API tasdiqlash kodini javobda qaytaradi** (`POST /api/auth` → `send_code` javobi `code`
   maydonini har doim qaytaradi). UI endi uni faqat development muhitida ko'rsatadi, lekin API
   javobida kod bor — tarmoq tab'da ko'rinadi. Tavsiya: API faqat dev muhitda kod qaytarsin,
   productionda SMS'ga tayanadi. (2-hard rule: API o'zgarmaydi.)

2. **Ovozli xabar tugmasi funksiyasiz** — composer'da mic ikonka bor (maydon bo'sh), lekin
   yozib olish mexanizmi yo'q (MediaRecorder + yuklash API yo'q). Foydalanuvchi bosadi —
   hech narsa bo'lmaydi. Tavsiya: API qo'shilguncha ikonkani tooltip bilan "tez orada"
   holatga o'tkazish yoki umuman yashirish.

3. **"Saqlangan postlar" faqat toast** — PostCard saqlash tugmasi toast ko'rsatadi, lekin
   saqlash API yo'q; ro'yxat hech qanday joyda saqlanmaydi.

4. **Feed "load more"** — /api/feed offset/limit pagination qo'llab-quvvatlamaydi
   (buildLenta fixed 30). Intersection observer yangilashni chaqiradi, lekin haqiqiy
   "keyingi sahifa" yo'q. Tavsiya: API'ga `before`/`limit` qo'shish.

5. **Xabar "uzatish", "yulduzcha", "tahrirlash", "faqat men uchun o'chirish"** — spec so'raydi,
   message-level API yo'q (delete faqat "hamma uchun").

6. **Arxiv / o'qilmagan deb belgilash** — chat-level API yo'q (mute/pin/hide bor).

7. **Canal "ban"/"sekin rejim"/"taklif havolalari"/"faollik jurnali"** — guruh/kanal API'da yo'q
   (update/promote/demote/kick/members/destroy/clear bor).

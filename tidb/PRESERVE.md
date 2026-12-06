# Ma'lumotlarni saqlash kafolati (deploy paytida)

Avvalgi dasturdagi **1000+ foydalanuvchi va ularning yozishmalari** yangi versiyaga
o'tganda hech qanday holatda yo'qolmaydi. Buni ta'minlaydigan qat'iy qoidalar:

| Qatlam | Nima saqlanadi | Qanday kafolatlanadi |
| --- | --- | --- |
| **TiDB Cloud** | `users`, `messages`, `chats`, `chat_members`, `posts`, `comments`, `likes`, `follows`, `blocks`, `contacts` | Migratsiya **faqat qo'shuvchi** (`drizzle-kit push` — `--force` YO'Q). Ichki import **idempotent**: `users >= 1000` bo'lsa umuman ishga tushmaydi. `ON CONFLICT DO NOTHING`. |
| **Cloudflare R2** | barcha media fayllar (rasm/video) | R2 bucket'ka deploy **tegmaydi**. `posts.media_url` havolalari o'zgarmaydi — fayllar joyida qoladi. |
| **TURN / WebRTC** | relay realm, `static-auth-secret`, portlar, mavjud mandatlar | `TURN_STATIC_AUTH_SECRET` **o'sha-o'sha** qoldiriladi → eski mandatlar amal qilishda davom etadi. Relay konteyneri `docker compose up -d` bilan yangilanadi, ma'lumot yo'qolmaydi. |
| **Ledger** | barcha bloklar va hash zanjiri | `blocks` jadvali INSERT-only; hech bir deploy qadami uni o'chirmaydi. |
| **GitHub** | eski repozitoriya tarixi | `git push` — yangi commit, tarix saqlanadi (force-push yo'q). |
| **Cloudflare Pages** | — (eski **fayllar** almashtiriladi) | Aynan shu talab qilingan: eski dastur fayllari o'rniga yangi build chiqadi. KV/D1/R2 bindinglari saqlanadi. |

## Tekshiruv mexanizmi

```bash
node scripts/preflight-data-check.mjs          # BEFORE: mavjud yozuvlar soni
bash scripts/deploy.sh                          # deploy (backup → migratsiya → verify → gate)
node scripts/preflight-data-check.mjs --after   # AFTER: har jadval KAMAYMAGANini tekshiradi
```

`--after` rejimi har bir jadval uchun `before → after` farqini hisoblaydi va **bitta yozuv ham
kamaygan bo'lsa deploy'ni FAIL qiladi** (exit 1) — konveyer avtomatik rollback qiladi.

## Zaxira

Har deploy oldidan avtomatik:
- `backups/schema-<timestamp>.sql` — to'liq sxema
- `backups/data-<timestamp>.sql[.gz]` — users/messages/chats/posts/contacts/turn_nodes ma'lumotlari

Tiklash: `TIDB_DATABASE_URL='mysql://…' bash tidb/migrate.sh` (sxema) + `backups/data-<timestamp>.sql` dumplari

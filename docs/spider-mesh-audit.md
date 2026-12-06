# 50gram Spider Mesh — arxitektura farqlari hisoboti va PR reja

Sana: 2026-12-06 · Repo: `begzodbegzodjons-crypto/50gram` · Branch baza: `main` @ `d99d7e0`

Bu hujjat master-prompt "Yakuniy z.ai ko'rsatmasi" bo'yicha 7 bandlik boshlang'ich
auditi: arxitektura farqi, qayta ishlatiladigan kod, konfliktlar, migratsiya
tartibi, PR bo'linishi, Cloudflare/TiDB ta'siri va qat'iylashtirilgan farazlar.

## 1. Arxitektura farqlari hisoboti (hozirgi → maqsad)

| Qatlam | Hozirgi holat | Spider Mesh maqsadi | Farq |
|--------|---------------|---------------------|------|
| Ledger | WebMesh hash-zanjir: `ng_blocks` + `ng_block_queue` + `appendBlock` (4 DB so'rovi + INSERT), hot path'larda sinxron | Hot path'larda **0** ledger; faqat yuqori riskli audit async navbat orqali | PR 1 (bajerildi) |
| TiDB | Foydalanuvchi/chats/messages/posts/rtc + ledger jadvallari | + kontrol-plane: `ng_storage_objects`, `ng_storage_chunks`, `ng_mesh_nodes`, `ng_mesh_replicas` (binary YO'Q) | PR 2 |
| R2 | `MEDIA` binding (`50gram-files`): yaxlit fayllar (`r2Put/r2SignedGet`) | Bosh nusxa + tiklash nusxasi; obyekt → shifrlangan chunk manifestlari | PR 3–5 |
| Qurilmalar | Faol ishtirok yo'q | Rozilik asosida shifrlangan P2P kesh tugunlari (512 MB–5 GB, off default) | PR 4 |
| Koordinatsiya | DO: `RealtimeRoom`, `SignalRoom`, `CallRoom` (qo'ng'iroq/realtime) | + `MeshCoordinator` DO (obyekt manbalari, ticket, peer tanlash) | PR 5 |
| Navbatlar | CF Queue `JOBS` → `/api/internal/jobs` consumer (ledger.append, notification.push, media.*, stats.increment) | + `mesh.*` job turlari (replicate/verify/repair/withdraw/cleanup/recalculate) | PR 5–6 |
| Transfer | Faqat HTTPS/R2 | WebRTC DataChannel → 1.5 s da R2 fallback; IP maxfiyligi rejimi | PR 5 |
| Flaglar | `MODULE_ISOLATION` kabi config'lar | `SPIDER_MESH_*` 6 flag + `SPIDER_MESH_PERCENT_ROLLOUT`, hammasi off | PR 4–6 |

## 2. Qayta ishlatiladigan mavjud kod

- `src/lib/jobs.ts` — `enqueueJob` + JOBS CF Queue (producers/consumers ikkala wrangler config'da bor) → `mesh.*` joblar shu transportda yuradi.
- `src/lib/r2.ts` — SigV4 presign (`r2SignedGet/r2SignedPut`), `r2Put/r2GetStream`, limitlar → chunk saqlash va fallback uchun bevosita ishlatiladi.
- `src/lib/rtc.ts` — HMAC ticket (WS signaling), TURN boshqaruvi → P2P DataChannel signallash shu qatlam bilan (**aralashtirilmaydi** — alohida `src/lib/spider/*`).
- `src/do/` — DO klass namunalari (SQLite-backed, migration tag an'anasi) → `MeshCoordinator.ts` shu uslubda.
- `src/lib/ratelimit.ts` (fail-open) va `src/lib/observability.ts` (`createPerf/timed`, p95 loglar) → mesh limitlar va metrikalari.
- `src/app/api/health/route.ts` modulli health naqshi → `spiderMesh` moduli shu massivga qo'shiladi (degraded ≠ fail).
- `tidb/migrate.sh` + drizzle dual-dialect (`schema.ts` ⇄ `schema.mysql.ts`, `scripts/use-dialect.mjs`) → `ng_*` jadvallari migratsiyasi.
- `scripts/selftest.mjs`, `loadtest/` → Spider Mesh integratsiya/yuk testlari bazasi.
- `docs/performance-report.md` an'anasiga p50/p95 oldin/keyin o'lchovlari.

## 3. Oldingi branchlar bilan konfliktlar

1. **"mesh" nomi to'qnashuvi**: mavjud WebMesh dashboard (`/api/mesh` route, `src/lib/mesh.ts`, `MeshClient.tsx`, `/app/console/mesh`) — bu **ko'rsatuv paneli**, Spider Mesh emas. Yangi tugun endpoint'lari `/api/mesh/nodes/*` ichida joylashadi (Next.js nested routing — to'qnashuv yo'q), hujjatarda "WebMesh (eski dashboard)" deb ajratiladi.
2. **DO migratsiyalari**: `wrangler.jsonc` (staging, tag `v1`) va `wrangler.cutover.jsonc` (prod, tag `v1-callroom`) — yangi `spider-v1` tag **davomiga** yoziladi, eski bindinglar (`REALTIME/SIGNAL/CALL_ROOMS`) o'chirilmaydi, `wrangler.jsonc` butunlay almashtirilmaydi.
3. **Prod auto-deploy**: push → `main` to'liq pipeline (staging → health → selftest → **production deploy**). Shu sababli har bir PR flag-off holatda merge qilinadi; peer storage'ni yoqish alohida qaror (7 kunlik kuzatuv darvozalari).
4. **Dual-dialect schema**: `schema.ts` va `schema.mysql.ts` parallel saqlanadi — har bir jadval IKKALA faylga yozilishi shart (bu o'tkazib yuborilsa dialect switch buziladi).
5. **TiDB Serverless throttling**: staging va prod bitta shared klaster — selftest/health transient 503'lar mavjud. Mesh verify/repair joblarida retry + pacing (200 ms) shart, aks holda "repair storm".
6. **KV CACHE kunlik limit**: prod'da `KV put() limit exceeded` kun oxirida kuzatilgan; mesh holati KV'da saqlanmaydi (DO/TiDB'da), ratelimit allaqachon fail-open.
7. **Legasi ustunlar**: `messages.blockHeight/blockHash` tarixiy qiymatlari qoladi, yangi yozuvlar `null` (UI qulf belgisi yangi xabarlarda ko'rinmaydi) — PR 1 auditiga muvofiq.

## 4. Migratsiya tartibi (aniq)

1. **PR 1 `perf/remove-ledger-hot-path`** — hot path'lardan ledger chiqariladi (hujjat: `docs/ledger-hot-path-audit.md`). DB migratsiya YO'Q.
2. **PR 2 `feat/spider-storage-schema`** — `ng_storage_objects`, `ng_storage_chunks`, `ng_mesh_nodes`, `ng_mesh_replicas` (schema + idempotent `tidb/migrations/` SQL). Kod ulanishi yo'q — xavfsiz deploy.
3. **PR 3 `feat/spider-encrypted-chunks`** — `src/lib/spider/chunks.ts` (AES-256-GCM, SHA-256 cipherHash, nonce unikal) + unit testlar. Hot path ulanishi yo'q.
4. **PR 4 `feat/spider-device-opt-in`** — retention klasslar, `mesh_nodes` ro'yxatga olish endpoint'lari (`/api/mesh/nodes/*`), sozlamalar UI, rozilik default **OFF**.
5. **PR 5 `feat/spider-peer-transfer`** — `MeshCoordinator` DO + `/api/storage/*` manifest/sources + WebRTC DataChannel moduli + R2 fallback (1.5 s byudjet) + circuit breaker.
6. **PR 6 `feat/spider-retention-budget`** — `retention.ts`, `budget.ts`, `replication.ts`, `mesh.*` queue joblar, deletion tombstone, `R2_HOT_BUDGET_BYTES` report.
7. **PR 7 `test/spider-load-security`** — integratsiya/yuk/security testlar, observability metrikalari, yakuniy hujjatlar to'plami.

Har bir PR oldingisi merge qilingan yangi `main`dan ochiladi; 1,500 qatordan ortiq biznes-logikasi bo'lsa yana bo'linadi.

## 5. Cloudflare va TiDB ta'siri (baholanmoqda)

**Cloudflare** (staging + prod x2 Worker):
- +1 DO namespace `MESH_COORDINATORS`/`MeshCoordinator` (SQLite, tag `spider-v1`) — ikkala configga.
- Queue'lar mavjud (`50gram-jobs` staging, `50gram-jobs-prod` prod) — +DLQ (`50gram-jobs-dlq`) PR 5'da.
- R2: mavjud `50gram-files` bucket kengayadi (chunk keylar `media/chunks/...`), yangi bucket YO'Q.
- Workers CPU: manifest/avtorizatsiya uchun kichik; transcode/katta video Worker xotirasiga tushmaydi (client-side chunking).
- Yangi secret'lar: `MESH_TICKET_SECRET`, `MESH_KEY_ENVELOPE_SECRET` (alohida `openssl rand -base64 48`).
- Yangi var'lar (off default): `SPIDER_MESH_*` 6 ta + budget/policy 7 ta (PR 4–6'da qo'shiladi).

**TiDB Serverless**:
- +4 jadval (`ng_storage_objects`, `ng_storage_chunks`, `ng_mesh_nodes`, `ng_mesh_replicas`) + 8 indeks.
- Hajm: metadata faqat — 1 MLN obyekt ≈ 350 MB (chunk manifestlari hisobga kiritilgan), binary YO'Q.
- Qo'shimcha yuk: heartbeat 60–120 s da DO'da to'planib ≥5 daqiqa interval bilan TiDB'ga yoziladi (har beat YO'Q).
- Migratsiya idempotent (`CREATE TABLE IF NOT EXISTS`) — ikki marta yurish xavfsiz.

## 6. Qat'iy farazlar

1. `TIDB_DATABASE_URL` GitHub Secret hali kiritilmagan — CI migratsiya qadamini o'tkazib yuboradi; secret qo'shilgach keyingi push'da `ng_*` migratsiya avtomatik yuradi.
2. Prod deploy pipeline (main push) maqsadli xatti-harakat — barcha Spider Mesh kodlari flag-off holatda merge qilinadi, peer storage prod'da yoqilmaydi.
3. "Spider Mesh" — blokcheyn emas: mining/token/konsensus yo'q; faqat shifrlangan ixtiyoriy kesh to'ri.
4. 10 GB — R2 **hot-byudjet** maqsadi, cheksiz saqlash kafolati emas; `R2_HOT_BUDGET_BYTES` orqali sozlanadi.
5. Jonli efir mediasi SFU/TURN orqali qoladi — mesh faqat replay/DVR segmentlari uchun.
6. Mobil (Flutter/native) mijoz limitlari alohida repo vazifasi — bu PR'lar server + web qismini beradi.
7. P95 maqsadlar staging'da o'lchanmaguncha "erishildi" deb e'lon qilinmaydi (o'lchovlar PR tavsiflarida keltiriladi).

## 7. Status

- [x] PR 1 — `perf/remove-ledger-hot-path` (TASK 1) — PR #3, MERGE
- [x] PR 2 — schema — PR #4, MERGE
- [x] PR 3 — chunks — PR #5, MERGE
- [x] PR 4 — device opt-in — PR #6
- [x] PR 5 — peer transfer (koordinator + breaker + tanlov; mijoz DataChannel keyingi bosqich)
- [ ] PR 6 — retention/budget
- [ ] PR 7 — testlar/hujjatlar

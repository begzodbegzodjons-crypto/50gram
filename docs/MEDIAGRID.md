# MediaGrid — Cloudflare TURN o'rnidagi ichki media tizimi

MediaGrid — 50gram qo'ng'iroqlari uchun Cloudflare TURN/WebRTC cheklovlari
(kvota, beqarorlik, bir tomonlama media) muammosini hal qiluvchi ichki
zaxira tizimi. TURN serverga UDP bog'liqlik yo'q: hammasi Worker va
signaling WebSocket ichida ishlaydi.

## Qatlamlar ( prioritat tartibida )

1. **P2P (STUN-only WebRTC)** — Google + Cloudflare STUN serverlari.
   Ko'pchilik tarmoqlarda to'g'ridan-to'g'ri ulanish (eng past kechikish).
2. **Self-healing dvigatel** (`features/calls/internal/rtc.ts`) — watchdog
   statistikasi (ovoz baytlari, video baytlari, SDP yo'nalish ziddiyati),
   ICE restart, qayta muzokara, glare rollback — cheklangan byudjetda.
3. **MediaGrid signal-relay** (`features/calls/internal/relay.ts`) — P2P
   ishlamasa qo'ng'iroq o'lmaydi: ovoz `chunk` signal kanali orqali
   MediaRecorder bo'laklari (webm/opus, 300 ms) sifatida uzatiladi va
   qabul tomonda MediaSource orqali real vaqtda ijro etiladi. Server
   payloadni o'qiy olmaydi — faqat marshrutlaydi.
4. **Cloudflare TURN** — faqat `TURN_ENABLED=true` bo'lsa oxirgi zaxira
   sifatida qo'shiladi (standart: o'chirilgan).

## Boshqaruv tekisligi (API)

- `GET /api/calls/turn` — STUN konfiguratsiyasi + `grid` maydoni:
  relay parametrlari (`maxChunkBytes`, `timesliceMs`, `playoutBufferMs`)
  va **HMAC ephemeral credential** (token + kid + exp, 6 soat).
- `GET /api/grid/status` — MediaGrid holati (versiya, qobiliyatlar).
- `POST /api/grid/verify` — HMAC credential tekshiruvi.

## Credential format

```
token = base64url(HMAC-SHA256(secret, body)) + "." + body
body  = mg1.grid-1.<iat>.<exp>
secret = GRID_SECRET || INTERNAL_SECRET || JWT_SECRET
```

Yangi kalit uchun: `npx wrangler secret put GRID_SECRET` (kamida 32 bayt).

## Qanday ishlaydi (qo'ng'iroq oqimi)

```
Qo'ng'iroq → offer/answer/ice (signaling WS)
   ├─ P2P ulanadi → oddiy WebRTC oqimi (o'z-o'zini tiklovchi watchdog)
   └─ P2P 30 s ichida o'rnamadi yoki media o'lganda
        → A: chunk{type:hello, mime} yuboradi
        → B: P2P sog'lom bo'lsa deny, aks holda accept
        → ikkala tomon MediaRecorder → chunk{type:data, seq, data(b64)}
        → qabul: MediaSource.addSourceBuffer(mime) → appendBuffer
        → kechikish 1.2 s dan oshsa currentTime suriladi
        → PC yopiladi, ovoz signal oqimi orqali davom etadi
```

Cheklovlar: relay zaxira kanali faqat **ovoz** uchun (video uchun P2P
kerak). Relay ikki tomonda ham `MediaRecorder` + `MediaSource` bo'lsa
ishlaydi (barcha zamonaviy brauzerlar).

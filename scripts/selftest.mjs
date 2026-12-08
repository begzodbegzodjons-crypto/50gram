#!/usr/bin/env node
/**
 * 50gram — to'liq funksional self-test (CI va lokal uchun)
 * Telefon + SMS kod autentifikatsiyasi, kontaktlar, chat, feed, shorts,
 * qo'ng'iroq dvigateli, redaction va Vault himoyasi — hammasi tekshiriladi.
 * Ishlatish: BASE_URL=https://app.50gram.uz node scripts/selftest.mjs
 */
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const WS_BASE = BASE.replace(/^http/, "ws");
// OWNER_KEY faqat muhitdan keladi — repoda kalit saqlanmaydi.
const OWNER_KEY = process.env.OWNER_KEY ?? "";
// TiDB Serverless shared klaster burst throttling: testlar orasida kichik pauza
// RP (Request Units) iste'molini tekislaydi — ketma-ket 500/to'qnashuvlar kamayadi.
const PACE_MS = Number(process.env.SELFTEST_PACE_MS ?? 200);
const results = [];
const httpErrors = [];
let cookie = "";
let cookieMain = "";
let cookieB = "";

async function call(path, { method = "GET", body, raw = false, anon = false } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(!anon && cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!anon) {
    for (const c of res.headers.getSetCookie?.() ?? []) cookie = c.split(";")[0];
  }
  if (raw) return { status: res.status, body: null, text: "" };
  // Tana BIR marta o'qiladi — keyin xato yig'uvchi va JSON parse shu matndan ishlaydi.
  const text = await res.text();
  if (!res.ok) {
    let j = null;
    try { j = text ? JSON.parse(text) : null; } catch {}
    if (httpErrors.length < 40) {
      httpErrors.push(`${res.status} ${method} ${path} ${(j?.error ?? j?.detail ?? "").slice(0, 70)}`);
    }
  }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, body: json, text };
}

/** Boshqa sessiya nomidan so'rov (cookie'ni vaqtincha almashtiradi). */
async function callAs(asCookie, path, opts = {}) {
  const saved = cookie;
  cookie = asCookie;
  try { return await call(path, opts); } finally { cookie = saved; }
}

/** Node 22+ native WebSocket klienti — qo'shimcha paket kerak emas. */
function wsConnect(url, { timeout = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error("WS ulanish timeout")); }, timeout);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(ws); });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("WS ulanish xatosi")); });
    ws.addEventListener("close", (ev) => { clearTimeout(timer); reject(new Error(`WS yopildi (kod ${ev.code})`)); });
  });
}

async function test(module, name, fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    results.push({ module, name, ok: Boolean(r.ok), note: r.note || "", ms: Date.now() - t0 });
  } catch (e) {
    results.push({ module, name, ok: false, note: e.message, ms: Date.now() - t0 });
  }
  // TiDB throttling pumpasi: har testdan keyin qisqa pauza (RP tekislanadi)
  if (PACE_MS > 0) await new Promise((res) => setTimeout(res, PACE_MS));
}

const rndPhone = () => `+99890${String(Math.floor(Math.random() * 10000000)).padStart(7, "0")}`;
const phoneA = rndPhone();
const phoneB = rndPhone();
const nameA = "QA Sinovchi A";
let codeA = "";
let tokenA = "";
let peerId = "";
let peerPhone = "";
let chatId = "";
let msgId = "";
let postId = "";
let callId = "";
let ticketMain = "";
let ticketB = "";
let userAId = "";

/* ---------------- yadro ---------------- */
await test("core", "Health: barcha modullar", async () => {
  const { status, body } = await call("/api/health");
  return { ok: status === 200 && body?.ok === true, note: `${body?.summary?.healthy}/${body?.summary?.total} modul sog'lom` };
});

await test("core", "Landing sahifa", async () => {
  const { status } = await call("/", { raw: true });
  return { ok: status === 200, note: `HTTP ${status}` };
});

await test("core", "Legacy ma'lumotlar bazada (1000+ foydalanuvchi)", async () => {
  // TASK 1 (perf): modul count'lari /api/health'dan /api/health/deep'ga ko'chdi
  // (public health endi cheap). CI'da OWNER_KEY env bor — x-owner-key bilan deep.
  if (!process.env.OWNER_KEY) {
    return { ok: true, note: "OWNER_KEY env yo'q — deep tekshiruv o'tkazib yuborildi" };
  }
  const res = await fetch(`${BASE}/api/health/deep`, { headers: { "x-owner-key": process.env.OWNER_KEY } });
  const body = await res.json().catch(() => null);
  const users = body?.modules?.find((m) => m.id === "auth")?.detail?.users ?? 0;
  return { ok: res.status === 200 && users >= 1000, note: `deep: HTTP ${res.status}, ${users} foydalanuvchi` };
});

/* ---------------- autentifikatsiya: telefon + SMS kod ---------------- */
await test("auth", "Kod so'rash (ilova ichida)", async () => {
  const { status, body } = await call("/api/auth", { method: "POST", body: { action: "send_code", phone: phoneA } });
  codeA = body?.code ?? "";
  return { ok: status === 200 && /^\d{6}$/.test(codeA) && body?.channel === "in-app", note: `${body?.phonePretty} · ilova ichida · kod ${codeA}` };
});

await test("auth", "Noto'g'ri kod rad etiladi", async () => {
  const { status } = await call("/api/auth", { method: "POST", body: { action: "verify_code", phone: phoneA, code: "000000" } });
  return { ok: status === 401, note: `HTTP ${status}` };
});

await test("auth", "Kod tasdiqlash → profil so'raladi", async () => {
  const { status, body } = await call("/api/auth", { method: "POST", body: { action: "verify_code", phone: phoneA, code: codeA } });
  tokenA = body?.token ?? "";
  return { ok: status === 200 && body?.status === "needs_profile" && Boolean(tokenA), note: `token berildi, login taklifi @${body?.suggestedUsername}` };
});

await test("auth", "Ro'yxatdan o'tish (ism + login)", async () => {
  const { status, body } = await call("/api/auth", { method: "POST", body: { action: "register", phone: phoneA, token: tokenA, name: nameA, city: "Toshkent" } });
  return { ok: status === 200 && body?.status === "registered" && Boolean(body?.user?.id), note: `@${body?.user?.username} · blok #${body?.block?.height}` };
});

await test("auth", "Sessiya (GET /api/auth)", async () => {
  const { body } = await call("/api/auth");
  return { ok: Boolean(body?.user?.id) && body?.user?.phoneVerified === true, note: `${body?.user?.name} · telefon tasdiqlangan` };
});

await test("auth", "Ikkinchi hisob (anon) — kontakt testi uchun", async () => {
  cookieMain = cookie; // A sessiyasini saqlab qo'yamiz
  const s1 = await call("/api/auth", { method: "POST", body: { action: "send_code", phone: phoneB }, anon: true });
  const s2 = await call("/api/auth", { method: "POST", body: { action: "verify_code", phone: phoneB, code: s1.body?.code }, anon: true });
  const s3 = await call("/api/auth", { method: "POST", body: { action: "register", phone: phoneB, token: s2.body?.token, name: "QA Sinovchi B" }, anon: true });
  peerId = s3.body?.user?.id ?? "";
  peerPhone = phoneB;
  cookieB = cookie; // B sessiyasi — WS 2-klient testi uchun
  cookie = cookieMain;
  return { ok: Boolean(peerId), note: `@${s3.body?.user?.username ?? "?"}` };
});

await test("auth", "Qayta kirish: telefon + yangi kod", async () => {
  const s1 = await call("/api/auth", { method: "POST", body: { action: "send_code", phone: phoneA } });
  const s2 = await call("/api/auth", { method: "POST", body: { action: "verify_code", phone: phoneA, code: s1.body?.code } });
  return { ok: s2.body?.status === "logged_in", note: "mavjud hisob → avtomatik kirish" };
});

await test("auth", "Noto'g'ri telefon formati rad etiladi", async () => {
  const { status } = await call("/api/auth", { method: "POST", body: { action: "send_code", phone: "12" } });
  return { ok: status === 400, note: `HTTP ${status}` };
});

/* ---------------- kontaktlar ---------------- */
await test("contacts", "Kontakt yuklash va solishtirish", async () => {
  const { body } = await call("/api/contacts", { method: "POST", body: { text: `QA Do'stim, ${phoneB}\n+998 71 000 00 00`, source: "manual" } });
  return { ok: body?.added >= 1 && body?.matched >= 1, note: `${body?.submitted} yuborildi, ${body?.added} qo'shildi, ${body?.matched} dasturda` };
});

await test("contacts", "Kontaktlar ro'yxati (match bilan)", async () => {
  const { body } = await call("/api/contacts");
  const found = body?.contacts?.find((c) => c.phone === phoneB);
  return { ok: Boolean(found?.user?.id), note: `${body?.total} kontakt, ${body?.matched} dasturda · ${found?.user?.name ?? "?"}` };
});

await test("contacts", "Kontaktdan chat ochish", async () => {
  const { body } = await call("/api/chats", { method: "POST", body: { type: "direct", peerId } });
  chatId = body?.id ?? "";
  return { ok: Boolean(chatId), note: chatId.slice(0, 8) };
});

await test("contacts", "vCard formatini taniydi", async () => {
  const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:Jasur Test\nTEL;TYPE=CELL:${phoneB}\nEND:VCARD`;
  const { body } = await call("/api/contacts", { method: "POST", body: { text: vcard, source: "vcard" } });
  return { ok: body?.submitted >= 1, note: `${body?.submitted} kontakt tahlil qilindi` };
});

/* ---------------- telefon bo'yicha qidiruv ---------------- */
await test("search", "Telefon raqami bo'yicha profil topiladi", async () => {
  const { body } = await call(`/api/users?phone=${encodeURIComponent(phoneB)}`);
  return { ok: body?.found === true && body?.user?.id === peerId, note: `${body?.user?.name ?? "?"} · ${body?.phone ?? ""}` };
});

await test("search", "Ro'yxatdan o'tmagan raqam → 404", async () => {
  const { status } = await call("/api/users?phone=%2B998991112233");
  return { ok: status === 404, note: `HTTP ${status}` };
});

await test("search", "Global qidiruvda telefon ham ishlaydi", async () => {
  const { body } = await call(`/api/search?q=${phoneB.replace(/\D/g, "").slice(-7)}`);
  return { ok: (body?.users?.length ?? 0) >= 1, note: `${body?.users?.length} odam topildi` };
});

await test("search", "Ism bo'yicha qidiruv", async () => {
  const { body } = await call("/api/search?q=QA");
  return { ok: Array.isArray(body?.users), note: `${body?.users?.length} natija` };
});

/* ---------------- chat ---------------- */
await test("chat", "Chatlar ro'yxati", async () => {
  const { body } = await call("/api/chats");
  return { ok: Array.isArray(body?.chats), note: `${body?.chats?.length} chat, ${body?.unreadTotal} o'qilmagan` };
});

await test("chat", "Xabar yuborish", async () => {
  const { body } = await call(`/api/chats/${chatId}/messages`, { method: "POST", body: { text: "QA xabar — salom!" } });
  msgId = body?.message?.id ?? "";
  return { ok: Boolean(msgId), note: body?.block ? `blok #${body.block.height}` : "yuborildi" };
});

await test("chat", "Xabarni o'qish", async () => {
  const { body } = await call(`/api/chats/${chatId}/messages`);
  return { ok: (body?.messages?.length ?? 0) > 0, note: `${body?.messages?.length} xabar` };
});

await test("chat", "Reaksiya", async () => {
  const { body } = await call(`/api/messages/${msgId}`, { method: "PATCH", body: { emoji: "🔥" } });
  return { ok: body?.added === "🔥", note: "🔥 qo'shildi" };
});

await test("chat", "Tahrirlash", async () => {
  const { body } = await call(`/api/messages/${msgId}`, { method: "PATCH", body: { text: "QA tahrirlangan xabar" } });
  return { ok: body?.message?.edited === true, note: "edited=true" };
});

await test("chat", "Media xabar (rasm)", async () => {
  const { body } = await call(`/api/chats/${chatId}/messages`, { method: "POST", body: { kind: "image", text: "Kadr", mediaUrl: "https://images.pexels.com/photos/39662656/pexels-photo-39662656.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop" } });
  return { ok: body?.message?.kind === "image", note: "rasm yuborildi" };
});

await test("chat", "Javob berish (reply)", async () => {
  const { body } = await call(`/api/chats/${chatId}/messages`, { method: "POST", body: { text: "Javob", replyToId: msgId } });
  return { ok: Boolean(body?.message?.replyPreview), note: body?.message?.replyPreview?.body?.slice(0, 24) ?? "" };
});

await test("chat", "O'chirish", async () => {
  const { body } = await call(`/api/messages/${msgId}`, { method: "DELETE" });
  return { ok: body?.ok === true, note: "soft-delete" };
});

await test("chat", "Guruh yaratish", async () => {
  const { body } = await call("/api/chats", { method: "POST", body: { type: "group", title: "QA guruh", memberIds: [peerId] } });
  return { ok: Boolean(body?.id), note: body?.id?.slice(0, 8) || "" };
});

/* ---------------- feed / stories / shorts ---------------- */
await test("feed", "Feed lentasi", async () => {
  const { body } = await call("/api/feed?kind=feed");
  postId = body?.posts?.[0]?.id ?? "";
  return { ok: (body?.posts?.length ?? 0) > 0, note: `${body?.posts?.length} post` };
});

await test("stories", "Stories", async () => {
  const { body } = await call("/api/feed?kind=story");
  return { ok: Array.isArray(body?.stories), note: `${body?.stories?.length} story` };
});

await test("shorts", "Shorts", async () => {
  const { body } = await call("/api/feed?kind=short");
  return { ok: (body?.posts?.length ?? 0) > 0, note: `${body?.posts?.length} video` };
});

await test("feed", "Layk toggle", async () => {
  const a = await call("/api/interactions", { method: "POST", body: { action: "like", targetId: postId } });
  const b = await call("/api/interactions", { method: "POST", body: { action: "like", targetId: postId } });
  return { ok: a.body?.liked === true && b.body?.liked === false, note: "on/off" };
});

await test("feed", "Izoh", async () => {
  const { body } = await call("/api/interactions", { method: "POST", body: { action: "comment", targetId: postId, body: "QA izoh" } });
  return { ok: Boolean(body?.comment?.id), note: "izoh qo'shildi" };
});

await test("people", "Follow / unfollow", async () => {
  const a = await call("/api/interactions", { method: "POST", body: { action: "follow", targetId: peerId } });
  const b = await call("/api/interactions", { method: "POST", body: { action: "unfollow", targetId: peerId } });
  return { ok: a.body?.following === true && b.body?.following === false, note: "ok" };
});

await test("people", "Odamlar ro'yxati", async () => {
  const { body } = await call("/api/users");
  return { ok: (body?.users?.length ?? 0) > 0, note: `${body?.users?.length} profil` };
});

await test("notifications", "Bildirishnomalar", async () => {
  const a = await call("/api/users?scope=notifications");
  const b = await call("/api/users", { method: "POST", body: { action: "read_all" } });
  return { ok: Array.isArray(a.body?.notifications) && b.body?.ok === true, note: `${a.body?.notifications?.length} yozuv` };
});

await test("settings", "Sozlamalar round-trip", async () => {
  const before = await call("/api/settings");
  const next = before.body?.settings?.fontScale === 100 ? 110 : 100;
  const patched = await call("/api/settings", { method: "PATCH", body: { settings: { fontScale: next } } });
  return { ok: patched.body?.settings?.fontScale === next, note: `${next}%` };
});

await test("settings", "Profilni yangilash (ism/shahar)", async () => {
  const { body } = await call("/api/settings", { method: "PATCH", body: { city: "Samarqand", bio: "QA yangilangan bio" } });
  return { ok: body?.user?.city === "Samarqand", note: body?.user?.city ?? "" };
});

await test("settings", "Maxfiylik: kim yoza oladi", async () => {
  await call("/api/settings", { method: "PATCH", body: { settings: { whoCanMessage: "nobody" } } });
  const r = await call("/api/settings", { method: "PATCH", body: { settings: { whoCanMessage: "everyone" } } });
  return { ok: r.body?.settings?.whoCanMessage === "everyone", note: "qoida o'zgartirildi va qaytarildi" };
});

/* ---------------- qo'ng'iroqlar ---------------- */
await test("calls", "TURN mandati", async () => {
  const { body } = await call("/api/rtc/credentials");
  return { ok: (body?.iceServers?.length ?? 0) > 0, note: `${body?.iceServers?.length} ICE · ${body?.relay?.name} · admission ${body?.admission?.state}` };
});

await test("calls", "Qo'ng'iroq seansi + signal maxfiyligi", async () => {
  const start = await call("/api/rtc/session", { method: "POST", body: { act: "start", peerId, kind: "video" } });
  callId = start.body?.callId ?? "";
  ticketMain = start.body?.ticket ?? ""; // WS signallash chiptasi
  // suhbatdoshga mo'ljallangan offer → menga ko'rinmasligi kerak
  await call("/api/rtc/signal", { method: "POST", body: { callId, kind: "offer", to: peerId, payload: { sdp: { type: "offer", sdp: "qa" } } } });
  // umumiy (broadcast) ICE → ko'rinadi
  await call("/api/rtc/signal", { method: "POST", body: { callId, kind: "ice", to: null, payload: { candidate: { candidate: "qa" } } } });
  const mine = await call(`/api/rtc/signal?callId=${callId}&since=0`);
  const visible = mine.body?.signals ?? [];
  const room = await call(`/api/rtc/room?callId=${callId}`);
  return {
    ok: Boolean(callId) && visible.some((s) => s.kind === "ice") && !visible.some((s) => s.kind === "offer") && (room.body?.room?.signals?.length ?? 0) >= 2,
    note: `menga ${visible.length} signal, xonada jami ${room.body?.room?.signals?.length} (offer yashirin)`,
  };
});

await test("calls", "Xona holati (room/resync)", async () => {
  const { body } = await call(`/api/rtc/room?callId=${callId}`);
  const r = body?.room;
  return { ok: Boolean(r?.callId) && Boolean(r?.timers), note: `${r?.signals?.length ?? 0} signal · policy ${r?.policyLevel}` };
});

await test("calls", "Yomon tarmoq → L4 audio-first", async () => {
  const { body } = await call("/api/rtc/stats", { method: "POST", body: { callId, metrics: { rttMs: 620, lossPct: 15, jitterMs: 140, kbps: 80, fps: 1, stalledFrames: 6, freezes: 3, iceState: "failed", connState: "failed" } } });
  const a = body?.advice;
  return { ok: a?.level === "L4" && a?.audioOnly === true && a?.relaySwitch === true, note: `${a?.level}: ${a?.reason?.slice(0, 42)}` };
});

await test("calls", "Relay switch uchun tayyor iceServers", async () => {
  const { body } = await call("/api/rtc/stats", { method: "POST", body: { callId, metrics: { rttMs: 640, lossPct: 16, jitterMs: 150, kbps: 60, fps: 0, stalledFrames: 7, freezes: 4, iceState: "failed", connState: "failed" } } });
  return { ok: Boolean(body?.relaySwitch?.iceServers?.length) || body?.relaySwitch === null, note: body?.relaySwitch ? `${body.relaySwitch.relay?.name}` : "kerak emas" };
});

await test("calls", "Policy de-eskalatsiya (gisteresis)", async () => {
  const path = [];
  for (let i = 0; i < 7; i++) {
    const r = await call("/api/rtc/stats", { method: "POST", body: { callId, metrics: { rttMs: 16, lossPct: 0.1, jitterMs: 2, kbps: 1400, fps: 30, stalledFrames: 0, freezes: 0, iceState: "connected", connState: "connected" } } });
    path.push(r.body?.level ?? "?");
    await new Promise((res) => setTimeout(res, 1200));
  }
  return { ok: path[path.length - 1] !== "L4", note: path.join("→") };
});

await test("calls", "Telemetriya (EWMA) qabul qilinadi", async () => {
  // TURN rejimida relay.id yo'q — Cloudflare TURN ishlatiladi. Telemetry
  // endpointi turn_nodes bo'yicha ishlaydi — mavjud bo'lmasa ham ok javob qaytadi.
  const a = await call("/api/rtc/telemetry", { method: "POST", body: { relayId: "qa-telemetry", rttMs: 200, lossPct: 8 } });
  const b = await call("/api/rtc/telemetry", { method: "POST", body: { relayId: "qa-telemetry", rttMs: 20, lossPct: 0.2 } });
  return { ok: a.body?.ok === true && b.body?.ok === true, note: "telemetry qabul qilindi" };
});

/* ---------------- DO WebSocket signallash (yangi asosiy yo'l) ---------------- */
await test("calls", "WS: suhbatdosh qabul qiladi → chipta beriladi", async () => {
  const me = await call("/api/auth");
  userAId = me.body?.user?.id ?? "";
  const acc = await callAs(cookieB, "/api/rtc/session", { method: "POST", body: { act: "accept", callId } });
  ticketB = acc.body?.ticket ?? "";
  return { ok: Boolean(userAId) && Boolean(ticketB), note: `A ${userAId.slice(0, 8)} · B chipta ${ticketB ? "berildi" : "yo'q"}` };
});

await test("calls", "WS: buzilgan chipta 401 — ulanish rad", async () => {
  const bad = `${Math.floor(Date.now() / 1000) + 300}.YALGON-IMZO-YALGON-IMZO`;
  const url = `${WS_BASE}/api/rtc/ws?callId=${encodeURIComponent(callId)}&u=${encodeURIComponent(userAId)}&t=${encodeURIComponent(bad)}`;
  let opened = false;
  try { await wsConnect(url, { timeout: 6000 }); opened = true; } catch { /* kutilgan rad etish */ }
  return { ok: !opened, note: opened ? "XATO: yolg'on chipta qabul qilindi" : "401 — DO'ga yo'l yo'q" };
});

await test("calls", "WS: room-state 2s ichida", async () => {
  if (!ticketMain) return { ok: false, note: "chipta yo'q (RTC_TICKET_SECRET sozlanmaganmi?)" };
  const url = `${WS_BASE}/api/rtc/ws?callId=${encodeURIComponent(callId)}&u=${encodeURIComponent(userAId)}&t=${encodeURIComponent(ticketMain)}`;
  const ws = await wsConnect(url, { timeout: 3000 });
  try {
    const first = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("room-state kelmadi (2s)")), 2000);
      ws.addEventListener("message", (ev) => {
        try { const m = JSON.parse(String(ev.data)); if (m.kind === "room-state") { clearTimeout(t); resolve(m); } } catch {}
      });
    });
    return { ok: Array.isArray(first.peers), note: `room-state · peers: ${(first.peers ?? []).length}` };
  } finally {
    try { ws.close(); } catch {}
  }
});

await test("calls", "WS: 2 klient offer↔answer DO orqali", async () => {
  if (!ticketMain || !ticketB) return { ok: false, note: "chiptalar yo'q" };
  const urlA = `${WS_BASE}/api/rtc/ws?callId=${encodeURIComponent(callId)}&u=${encodeURIComponent(userAId)}&t=${encodeURIComponent(ticketMain)}`;
  const urlB = `${WS_BASE}/api/rtc/ws?callId=${encodeURIComponent(callId)}&u=${encodeURIComponent(peerId)}&t=${encodeURIComponent(ticketB)}`;
  // transient DO cold-start/tarmoq xatosiga 1 marta qayta urinish
  const wc = async (url) => { try { return await wsConnect(url, { timeout: 3000 }); } catch { await new Promise((r) => setTimeout(r, 600)); return wsConnect(url, { timeout: 3000 }); } };
  const wsA = await wc(urlA);
  const wsB = await wc(urlB);
  try {
    const gotAnswer = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("answer kelmadi")), 3000);
      wsA.addEventListener("message", (ev) => { try { const m = JSON.parse(String(ev.data)); if (m.kind === "answer") { clearTimeout(t); resolve(m); } } catch {} });
    });
    const gotOffer = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("offer kelmadi")), 3000);
      wsB.addEventListener("message", (ev) => { try { const m = JSON.parse(String(ev.data)); if (m.kind === "offer") { clearTimeout(t); resolve(m); } } catch {} });
    });
    const t0 = Date.now();
    wsA.send(JSON.stringify({ kind: "offer", payload: { sdp: { type: "offer", sdp: "qa-offer" } }, to: peerId }));
    await gotOffer; // DO A→B ~30ms
    wsB.send(JSON.stringify({ kind: "answer", payload: { sdp: { type: "answer", sdp: "qa-answer" } }, to: userAId }));
    await gotAnswer; // DO B→A
    const ms = Date.now() - t0;
    return { ok: ms < 500, note: `offer→answer ${ms}ms (eski HTTP polling 300-2000ms edi)` };
  } finally {
    try { wsA.close(); } catch {}
    try { wsB.close(); } catch {}
  }
});

await test("calls", "Reconnect (resync)", async () => {
  const { body } = await call("/api/rtc/session", { method: "POST", body: { act: "reconnect", callId } });
  return { ok: body?.status === "active" && (body?.iceServers?.length ?? 0) > 0, note: `relay-only ${body?.iceServers?.length} server` };
});

await test("calls", "Qo'ng'iroqni tugatish", async () => {
  const { body } = await call("/api/rtc/session", { method: "POST", body: { act: "end", callId, reason: "qa", metrics: { rttMs: 20, lossPct: 0.2, kbps: 1300, fps: 30 } } });
  return { ok: body?.status === "ended", note: "sessiya yopildi" };
});

await test("media", "Boshqaruv amallari himoyalangan (403)", async () => {
  const a = await call("/api/rtc/turn", { method: "POST", body: { act: "scale", addSessions: 50 } });
  const b = await call("/api/rtc/diagnose");
  return { ok: a.status === 403 && b.status === 403, note: `turn ${a.status}, diagnose ${b.status}` };
});

await test("mesh", "Tarmoq holati (redaction)", async () => {
  const { body } = await call("/api/mesh");
  return { ok: body?.public === true && Boolean(body?.health), note: body?.health?.headline ?? "" };
});

await test("vault", "Vault qulflangan — sir ochilmaydi", async () => {
  const g = await call("/api/vault");
  const bad = await call("/api/vault", { method: "POST", body: { action: "unlock", key: "wrong-key" } });
  return { ok: g.body?.owner === true || bad.status === 403, note: g.body?.owner ? "ega rejimi" : "noto'g'ri kalit 403" };
});

await test("vault", "Ega kaliti → arxitektura + legacy hisobot", async () => {
  if (!OWNER_KEY) return { ok: false, note: "OWNER_KEY muhitda o'rnatilmagan (lokal: OWNER_KEY=… node scripts/selftest.mjs)" };
  const r = await call("/api/vault", { method: "POST", body: { action: "unlock", key: OWNER_KEY } });
  const ok = r.body?.owner === true && (r.body?.architecture?.length ?? 0) >= 6 && Boolean(r.body?.legacy);
  if (ok) await call("/api/vault", { method: "POST", body: { action: "lock" } });
  return { ok, note: ok ? `${r.body.architecture.length} bo'lim · ${r.body.legacy.users} migratsiya qilingan` : r.body?.error || "kalit qabul qilinmadi" };
});

/* ---------------- tozalash ---------------- */
await test("settings", "Hisobni o'chirish (tozalash)", async () => {
  const { status } = await call("/api/settings", { method: "DELETE" });
  return { ok: status === 200, note: `HTTP ${status}` };
});

await test("auth", "O'chirilgan hisob qayta kirishda profil so'raydi", async () => {
  const s1 = await call("/api/auth", { method: "POST", body: { action: "send_code", phone: phoneA } });
  const s2 = await call("/api/auth", { method: "POST", body: { action: "verify_code", phone: phoneA, code: s1.body?.code } });
  return { ok: s2.body?.status === "needs_profile", note: "hisob yo'q → yangi ro'yxatdan o'tish" };
});

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
console.log(`\n50gram SELF-TEST · ${BASE}\n${"─".repeat(80)}`);
for (const r of results) {
  console.log(`${r.ok ? "✅" : "❌"} [${r.module.padEnd(13)}] ${r.name.padEnd(48)} ${String(r.ms).padStart(5)}ms  ${r.note.slice(0, 42)}`);
}
console.log("─".repeat(80));
console.log(`Natija: ${passed}/${results.length} muvaffaqiyatli`);
if (httpErrors.length) {
  console.log("\nHTTP xato javoblari (tashxis uchun):");
  for (const e of httpErrors) console.log(` - ${e}`);
}
if (failed.length) {
  console.log("\nMuvaffaqiyatsiz:");
  for (const f of failed) console.log(` - ${f.module}/${f.name}: ${f.note}`);
}
process.exit(failed.length ? 1 : 0);

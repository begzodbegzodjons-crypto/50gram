#!/usr/bin/env node
/**
 * PRODRTC — ishlab chiqarishdagi qo'ng'iroq signallash e2e testi.
 * Ikki foydalanuvchi: A qo'ng'iroq qiladi → B qabul qiladi →
 * WS orqali offer/answer/ICE almashinuvi tekshiriladi.
 */
const BASE = process.env.BASE_URL || "https://www.50gram.uz";
const WS_BASE = BASE.replace(/^http/, "ws");
const PHONE_A = `+99890${String(Math.floor(Math.random() * 10000000)).padStart(7, "0")}`;
const PHONE_B = `+99891${String(Math.floor(Math.random() * 10000000)).padStart(7, "0")}`;
let cookieA = "";
let cookieB = "";

async function callAs(cookie, path, { method = "GET", body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, body: json, newCookies: setCookies.map((c) => c.split(";")[0]) };
}

async function loginAs(cookieRef, phone, name) {
  const r1 = await callAs("", "/api/auth", { method: "POST", body: { action: "send_code", phone } });
  const code = r1.body?.code;
  if (!code) throw new Error(`send_code failed: ${r1.status} ${JSON.stringify(r1.body).slice(0, 120)}`);
  const r2 = await callAs("", "/api/auth", { method: "POST", body: { action: "verify_code", phone, code } });
  const token = r2.body?.token ?? "";
  if (r2.body?.status !== "logged_in") {
    const r3 = await callAs("", "/api/auth", { method: "POST", body: { action: "register", phone, token, name, city: "Toshkent" } });
    if (r3.newCookies.length) cookieRef.value = r3.newCookies.join("; ");
  } else if (r2.newCookies.length) {
    cookieRef.value = r2.newCookies.join("; ");
  }
  const me = await callAs(cookieRef.value, "/api/auth");
  return me.body?.user ?? null;
}

function wsConnect(url, { timeout = 6000 } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error("WS timeout")); }, timeout);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(ws); });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("WS error")); });
    ws.addEventListener("close", (ev) => { clearTimeout(timer); reject(new Error(`WS closed ${ev.code}`)); });
  });
}

function waitMsg(ws, pred, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("xabar kelmadi: " + (pred.tag ?? "?"))), timeoutMs);
    const h = (ev) => {
      try {
        const m = JSON.parse(String(ev.data));
        if (pred(m)) { clearTimeout(t); ws.removeEventListener("message", h); resolve(m); }
      } catch {}
    };
    pred.tag && 0;
    ws.addEventListener("message", h);
  });
}

const log = (...a) => console.log("  ", ...a);

/* ---------- 1. ikki foydalanuvchi ---------- */
const cA = { value: "" }, cB = { value: "" };
const userA = await loginAs(cA, PHONE_A, "QA A");
const userB = await loginAs(cB, PHONE_B, "QA B");
console.log("A:", userA?.id?.slice(0, 10), userA?.username);
console.log("B:", userB?.id?.slice(0, 10), userB?.username);
if (!userA?.id || !userB?.id) { console.error("AUTH FAILED"); process.exit(1); }

/* ---------- 2. A qo'ng'iroq boshlaydi ---------- */
const start = await callAs(cA.value, "/api/rtc/session", { method: "POST", body: { act: "start", peerId: userB.id, kind: "video" } });
console.log("start:", start.status, "ticket:", Boolean(start.body?.ticket), "ice:", start.body?.iceServers?.length, "hasTurn:", start.body?.hasTurn);
if (!start.body?.callId) { console.error("START FAILED", JSON.stringify(start.body).slice(0, 200)); process.exit(1); }
const callId = start.body.callId;

/* ---------- 3. B incoming ko'radi? ---------- */
const inc = await callAs(cB.value, "/api/rtc/incoming");
console.log("incoming:", inc.status, JSON.stringify(inc.body?.incoming?.map((i) => i.callId)));

/* ---------- 4. B qabul qiladi ---------- */
const acc = await callAs(cB.value, "/api/rtc/session", { method: "POST", body: { act: "accept", callId } });
console.log("accept:", acc.status, "ticket:", Boolean(acc.body?.ticket));
if (!acc.body?.ticket) { console.error("ACCEPT TICKET YO'Q — WS signallash ishlamaydi"); }

/* ---------- 5. ikkala WS ulanadi ---------- */
const urlA = `${WS_BASE}/api/rtc/ws?callId=${callId}&u=${userA.id}&t=${encodeURIComponent(start.body.ticket ?? "")}`;
const urlB = `${WS_BASE}/api/rtc/ws?callId=${callId}&u=${userB.id}&t=${encodeURIComponent(acc.body.ticket ?? "")}`;
const wsA = await wsConnect(urlA);
const wsB = await wsConnect(urlB);
log("ikkala WS ulandi");

// A room-state oladi (B allaqachon xonada)
const rsA = await waitMsg(wsA, (m) => m.kind === "room-state" || m.kind === "peer-joined", 3000).catch(() => null);
log("A birinchi xabar:", rsA?.kind, "peers:", rsA?.peers?.length ?? "-");

/* ---------- 6. B accept signalini yuboradi (broadcast) ---------- */
wsB.send(JSON.stringify({ kind: "accept", payload: {}, to: null }));

/* ---------- 7. A accept oladi → offer yuboradi ---------- */
await waitMsg(wsA, (m) => m.kind === "accept", 4000).then(() => log("A: accept keldi — negotiate boshlanadi"));
wsA.send(JSON.stringify({ kind: "offer", payload: { sdp: { type: "offer", sdp: "v=0\r\nqa-offer\r\n" } }, to: userB.id }));

/* ---------- 8. B offer oladi → answer yuboradi ---------- */
await waitMsg(wsB, (m) => m.kind === "offer", 4000).then((m) => log("B: offer keldi, from:", m.from?.slice(0, 8)));
wsB.send(JSON.stringify({ kind: "answer", payload: { sdp: { type: "answer", sdp: "v=0\r\nqa-answer\r\n" } }, to: userA.id }));

/* ---------- 9. A answer oladi ---------- */
await waitMsg(wsA, (m) => m.kind === "answer", 4000).then(() => log("A: answer keldi — SDP almashinuvi OK"));

/* ---------- 10. ICE ikki tomonga ---------- */
wsA.send(JSON.stringify({ kind: "ice", payload: { candidate: { candidate: "candidate:1" } }, to: userB.id }));
wsB.send(JSON.stringify({ kind: "ice", payload: { candidate: { candidate: "candidate:2" } }, to: userA.id }));
await waitMsg(wsA, (m) => m.kind === "ice", 4000).then(() => log("A: ICE keldi"));
await waitMsg(wsB, (m) => m.kind === "ice", 4000).then(() => log("B: ICE keldi"));

/* ---------- 11. HTTP signal fallback ham ishlaydimi ---------- */
const sigPost = await callAs(cA.value, "/api/rtc/signal", { method: "POST", body: { callId, kind: "state", to: userB.id, payload: { muted: false } } });
console.log("signal POST (HTTP):", sigPost.status);
const sigGet = await callAs(cA.value, `/api/rtc/signal?callId=${callId}&since=0`);
console.log("signal GET (HTTP):", sigGet.status, "signals:", sigGet.body?.signals?.length, "kinds:", [...new Set((sigGet.body?.signals ?? []).map((s) => s.kind))].join(","));

/* ---------- 12. /api/rtc/room ---------- */
const room = await callAs(cA.value, `/api/rtc/room?callId=${callId}`);
console.log("room:", room.status, room.status === 200 ? `signals ${room.body?.room?.signals?.length} policy ${room.body?.room?.policyLevel}` : String(room.text).slice(0, 100));

/* ---------- 12b. /api/badges fast path ---------- */
const badges = await callAs(cA.value, "/api/badges");
console.log("badges:", badges.status, JSON.stringify(badges.body));

/* ---------- 13. tozalash ---------- */
wsA.close(); wsB.close();
const end = await callAs(cA.value, "/api/rtc/session", { method: "POST", body: { act: "end", callId, reason: "test tugadi" } });
console.log("end:", end.status, end.body?.status);
console.log("\nE2E SIGNALING: OK");
process.exit(0);

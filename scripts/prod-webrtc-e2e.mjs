/**
 * REAL WebRTC e2e — ikki Chromium konteksti, fake media qurilmalar bilan.
 * A → chats → chat(B) → "Video qo'ng'iroq"; B incoming → accept.
 * Natija: har sahifada RTCPeerConnection holati + stats + remote video.
 * Ishga tushirish: NODE_PATH=$(npm root -g) node scripts/prod-webrtc-e2e.mjs
 */
import { chromium } from "playwright";

const BASE = process.env.BASE_URL || "https://www.50gram.uz";
const PHONE_A = `+99890${String(Math.floor(Math.random() * 10000000)).padStart(7, "0")}`;
const PHONE_B = `+99891${String(Math.floor(Math.random() * 10000000)).padStart(7, "0")}`;

async function apiOn(page, path, { method = "GET", body } = {}) {
  return page.evaluate(async ({ path, method, body }) => {
    const res = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch {}
    return { status: res.status, body: json };
  }, { path, method, body });
}

/** 502/503/504 — Cloudflare resource limits; 429 — rate limit. Kutib qayta urinamiz. */
async function apiRetry(page, path, opts = {}, tries = 6) {
  for (let i = 0; i < tries; i++) {
    const r = await apiOn(page, path, opts);
    if (r.status === 502 || r.status === 503 || r.status === 504) { console.log(`    (retry ${i + 1}: ${r.status} ${path})`); await page.waitForTimeout(2500 + i * 1500); continue; }
    if (r.status === 429) { await page.waitForTimeout(6000); continue; }
    return r;
  }
  throw new Error(`retry tugadi: ${path}`);
}

async function login(page, phone, name) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  const r1 = await apiRetry(page, "/api/auth", { method: "POST", body: { action: "send_code", phone } });
  const code = r1.body?.code;
  if (!code) throw new Error(`send_code: ${r1.status} ${JSON.stringify(r1.body)}`);
  const r2 = await apiRetry(page, "/api/auth", { method: "POST", body: { action: "verify_code", phone, code } });
  if (r2.body?.status !== "logged_in") {
    const r3 = await apiRetry(page, "/api/auth", { method: "POST", body: { action: "register", phone, token: r2.body?.token, name, city: "Toshkent" } });
    if (r3.status !== 200) throw new Error(`register: ${r3.status} ${JSON.stringify(r3.body)}`);
  }
  const me = await apiRetry(page, "/api/auth");
  if (!me.body?.user?.id) throw new Error(`session yo'q: ${me.status}`);
  return me.body.user;
}

const INIT = () => {
  // addInitScript: app kodlaridan OLDIN ishlaydi — RTCPeerConnection'ni kuzatamiz
  Object.defineProperty(window, "__pcs", { value: [], writable: true });
  const Native = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Native {
    constructor(cfg) {
      super(cfg);
      window.__pcs.push(this);
      const st = () => { window.__pcState = this.connectionState; window.__iceState = this.iceConnectionState; };
      this.addEventListener("connectionstatechange", st);
      this.addEventListener("iceconnectionstatechange", st);
      st();
    }
  };
};

async function dumpStats(page, tag) {
  const data = await page.evaluate(async () => {
    const pc = window.__pcs?.[window.__pcs.length - 1];
    if (!pc) return null;
    const s = await pc.getStats();
    const out = { conn: pc.connectionState, ice: pc.iceConnectionState, sig: pc.signalingState, audio: { bytes: 0, packets: 0 }, video: { bytes: 0, frames: 0 }, pair: "" };
    s.forEach((r) => {
      if (r.type === "inbound-rtp" && r.kind === "audio") out.audio = { bytes: r.bytesReceived, packets: r.packetsReceived };
      if (r.type === "inbound-rtp" && r.kind === "video") out.video = { bytes: r.bytesReceived, frames: r.framesReceived };
      if (r.type === "candidate-pair" && (r.state === "succeeded" || r.nominated)) out.pair = `${r.currentRoundTripTime ?? "?"}ms`;
    });
    return out;
  });
  console.log(`  [${tag}]`, JSON.stringify(data));
  return data;
}

/* ---------------- boshlash ---------------- */
const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});

try {
  const ctxA = await browser.newContext({ ignoreHTTPSErrors: true });
  const ctxB = await browser.newContext({ ignoreHTTPSErrors: true });
  await ctxA.addInitScript(INIT);
  await ctxB.addInitScript(INIT);
  const pa = await ctxA.newPage();
  const pb = await ctxB.newPage();
  pa.on("console", (m) => { if (m.type() === "error") console.log("  [A console]", m.text().slice(0, 140)); });
  pb.on("console", (m) => { if (m.type() === "error") console.log("  [B console]", m.text().slice(0, 140)); });

  console.log("1) Login...");
  const userA = await login(pa, PHONE_A, "QA Videcha A");
  const userB = await login(pb, PHONE_B, "QA Videcha B");
  console.log("  A:", userA.id.slice(0, 10), userA.username, "| B:", userB.id.slice(0, 10), userB.username);

  console.log("2) Chat yaratish A→B");
  const chat = await apiRetry(pa, "/api/chats", { method: "POST", body: { type: "direct", peerId: userB.id } });
  console.log("  chat:", chat.status, chat.body?.id ?? JSON.stringify(chat.body).slice(0, 80));

  console.log("3) A: chats sahifasi → chat ochish");
  await pa.goto(BASE + "/app/chats", { waitUntil: "networkidle" });
  const chatBtn = pa.locator("button", { hasText: userB.name }).first();
  await chatBtn.waitFor({ timeout: 15000 });
  await chatBtn.click();
  console.log("  chat ochildi");

  console.log("4) A: Video qo'ng'iroq tugmasi");
  await pa.locator('button[aria-label="Video qo\'ng\'iroq"]').waitFor({ timeout: 10000 });
  await pa.locator('button[aria-label="Video qo\'ng\'iroq"]').click();
  console.log("  bosildi — outgoing");

  console.log("5) B: kiruvchi qo'ng'iroq kutish");
  await pb.goto(BASE + "/app/chats", { waitUntil: "networkidle" });
  const incoming = pb.locator("div.z-96 button").last(); // yashil accept tugmasi
  await pb.locator("div.z-96").waitFor({ timeout: 30000 });
  console.log("  kiruvchi kartochka ko'rsatildi");
  await pb.screenshot({ path: "/tmp/b-incoming.png" });
  await incoming.click();
  console.log("  accept bosildi");

  console.log("6) Ulansh kuzatilmoqda (60s)...");
  const deadline = Date.now() + 60000;
  let aState = "", bState = "";
  while (Date.now() < deadline) {
    aState = await pa.evaluate(() => ({ pc: window.__pcState, ice: window.__iceState, n: window.__pcs?.length }));
    bState = await pb.evaluate(() => ({ pc: window.__pcState, ice: window.__iceState, n: window.__pcs?.length }));
    if (aState.pc === "connected" && bState.pc === "connected") break;
    await pa.waitForTimeout(1000);
  }
  console.log("  A:", JSON.stringify(aState), "B:", JSON.stringify(bState));

  console.log("7) Stats + remote media tekshiruvi");
  await pa.waitForTimeout(3000);
  const sA = await dumpStats(pa, "A");
  const sB = await dumpStats(pb, "B");
  const remoteA = await pa.evaluate(() => {
    const v = document.querySelector('video[data-local="0"]');
    return v ? { ready: v.readyState, w: v.videoWidth, h: v.videoHeight, paused: v.paused } : null;
  });
  const remoteB = await pb.evaluate(() => {
    const v = document.querySelector('video[data-local="0"]');
    return v ? { ready: v.readyState, w: v.videoWidth, h: v.videoHeight, paused: v.paused } : null;
  });
  console.log("  A remote video:", JSON.stringify(remoteA));
  console.log("  B remote video:", JSON.stringify(remoteB));
  await pa.screenshot({ path: "/tmp/a-live.png" });
  await pb.screenshot({ path: "/tmp/b-live.png" });

  const ok = aState.pc === "connected" && bState.pc === "connected" && sA?.audio?.bytes > 0 && sB?.audio?.bytes > 0;
  console.log("\nRESULT:", ok ? "WEBRTC E2E: ULANDI ✅" : "WEBRTC E2E: ULANMADI ❌");
  if (!ok) {
    console.log("  A audio bytes:", sA?.audio, "B audio bytes:", sB?.audio);
    console.log("  yakuniy holatlar: A", aState, "B", bState);
  }
} finally {
  await browser.close();
}

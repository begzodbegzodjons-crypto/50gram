/**
 * TURN testi — produksiyadan olingan haqiqiy TURN mandatlarini Chrome ichida
 * relay-only rejimda sinaymiz: ikki PC bir sahifada loopback muzokara qiladi.
 * Agar relay kandidatlar orqali "connected" bo'lmasa — TURN buzuq → real
 * foydalanuvchilar (CGNAT orqasida) qo'ng'iroq ulanmaydi.
 * NODE_PATH=$(npm root -g) node scripts/prod-turn-check.mjs
 */
import { chromium } from "playwright";

const BASE = process.env.BASE_URL || "https://www.50gram.uz";
const browser = await chromium.launch();

try {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });

  // 1) auth: kod + verify + register (retry bilan)
  const phone = `+99890${String(Math.floor(Math.random() * 10000000)).padStart(7, "0")}`;
  const evalFetch = async (args) => page.evaluate(async ({ path, method, body }) => {
    const r = await fetch(path, { method, headers: { "Content-Type": "application/json" }, credentials: "include", body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    return { status: r.status, body: j };
  }, args);
  let r1 = null;
  for (let i = 0; i < 6; i++) {
    r1 = await evalFetch({ path: "/api/auth", method: "POST", body: { action: "send_code", phone } });
    if ([200, 400, 401].includes(r1.status)) break;
    await page.waitForTimeout(2500);
  }
  const code = r1.body?.code;
  if (!code) throw new Error(`send_code: ${r1.status} ${JSON.stringify(r1.body)}`);
  const r2 = await evalFetch({ path: "/api/auth", method: "POST", body: { action: "verify_code", phone, code } });
  if (r2.body?.status !== "logged_in") {
    await evalFetch({ path: "/api/auth", method: "POST", body: { action: "register", phone, token: r2.body?.token, name: "QA TURN", city: "Toshkent" } });
  }
  console.log("auth OK");

  // 2) credentials olish
  let cred = null;
  for (let i = 0; i < 6; i++) {
    cred = await evalFetch({ path: "/api/rtc/credentials", method: "GET" });
    if (cred.status === 200 && cred.body?.iceServers?.length) break;
    await page.waitForTimeout(2000);
  }
  cred = cred.body;
  console.log("credentials:", JSON.stringify({ hasTurn: cred?.hasTurn, count: cred?.iceServers?.length, servers: (cred?.iceServers ?? []).map((s) => ({ u: Array.isArray(s.urls) ? s.urls.join(" | ") : s.urls, user: s.username?.slice(0, 24) })) }));
  const iceServers = cred?.iceServers ?? [];
  const turnOnly = iceServers.filter((s) => (Array.isArray(s.urls) ? s.urls.join(",") : String(s.urls ?? "")).includes("turn"));
  if (!turnOnly.length) { console.log("TURN SERVERLAR YO'Q — hasTurn=false yoki bo'sh"); process.exit(2); }

  // 3) relay-only loopback: ikki PC faqat TURN bilan
  const result = await page.evaluate(async (turnOnly) => {
    const mk = () => new RTCPeerConnection({ iceServers: turnOnly, iceTransportPolicy: "relay" });
    const a = mk(), b = mk();
    const states = { a: [], b: [] };
    a.oniceconnectionstatechange = () => states.a.push(a.iceConnectionState);
    b.oniceconnectionstatechange = () => states.b.push(b.iceConnectionState);
    a.createDataChannel("t");
    const offer = await a.createOffer();
    await a.setLocalDescription(offer);
    await b.setRemoteDescription(offer);
    const answer = await b.createAnswer();
    await b.setLocalDescription(answer);
    await a.setRemoteDescription(answer);
    a.onicecandidate = (e) => { if (e.candidate) b.addIceCandidate(e.candidate).catch(() => {}); };
    b.onicecandidate = (e) => { if (e.candidate) a.addIceCandidate(e.candidate).catch(() => {}); };
    const aCands = [], bCands = [];
    a.onicecandidate = (e) => { if (e.candidate) { aCands.push(e.candidate.candidate); b.addIceCandidate(e.candidate).catch(() => {}); } };
    b.onicecandidate = (e) => { if (e.candidate) { bCands.push(e.candidate.candidate); a.addIceCandidate(e.candidate).catch(() => {}); } };
    await new Promise((res) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (a.iceConnectionState === "connected" || Date.now() - t0 > 12000) { clearInterval(iv); res(null); }
      }, 500);
    });
    return {
      a: a.iceConnectionState, b: b.iceConnectionState, statesA: states.a, statesB: states.b,
      aRelay: aCands.filter((c) => c.includes("typ relay")).length, bRelay: bCands.filter((c) => c.includes("typ relay")).length,
      aTotal: aCands.length, bTotal: bCands.length,
    };
  }, turnOnly);
  console.log("relay-only loopback:", JSON.stringify(result));
  const ok = result.a === "connected" && result.b === "connected";
  console.log(ok ? "TURN ISHLAYDI ✅" : "TURN BUZUQ ❌ — real tarmoqlarda qo'ng'iroq ulanmaydi");
  process.exit(ok ? 0 : 1);
} finally {
  await browser.close();
}

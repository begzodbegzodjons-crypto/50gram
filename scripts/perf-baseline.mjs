#!/usr/bin/env node
/**
 * TASK 0 — performance baseline (perf/system-wide-speed-fix).
 *
 * Har bir "hot" endpoint uchun min/avg/p95 o'lchaydi; x-request-id, javob
 * hajmi va status yozib boradi. Autentifikatsiya:
 *   TEST_SESSION_COOKIE=... berilsa — shu sessiya bilan o'lchanadi.
 *   Berilmasa — QA foydalanuvchi avtomatik ro'yxatdan o'tadi (in-app kod),
 *   QA peer bilan direct chat ochib 3 xabar yuboradi (messages/feed uchun data).
 *
 * Ishlatish:
 *   BASE_URL=https://50gram.uz node scripts/perf-baseline.mjs
 *   BASE_URL=... TEST_SESSION_COOKIE="g50-session=..." TEST_CHAT_ID=... node scripts/perf-baseline.mjs
 *
 * Chiqish: markdown jadval (docs/perf/current-baseline.md ga qo'yiladi) + JSON.
 */
const BASE = process.env.BASE_URL || "https://50gram.uz";
let COOKIE = process.env.TEST_SESSION_COOKIE || "";
const ARG_CHAT = process.env.TEST_CHAT_ID || "";
const stamp = Date.now().toString().slice(-8);

const STATS = [];

function hdrs() {
  return { "content-type": "application/json", "user-agent": "g50-perf/1.0", ...(COOKIE ? { cookie: COOKIE } : {}) };
}

async function call(path, init = {}) {
  const t0 = Date.now();
  let status = 0;
  let bytes = 0;
  let reqId = "";
  try {
    const res = await fetch(BASE + path, { redirect: "manual", ...init, headers: { ...hdrs(), ...(init.headers || {}) } });
    status = res.status;
    reqId = res.headers.get("x-request-id") ?? "";
    const buf = await res.arrayBuffer();
    bytes = buf.byteLength;
  } catch {
    /* network error — status 0 */
  }
  return { ms: Date.now() - t0, status, bytes, reqId };
}

function pct(arr, p) {
  const a = [...arr].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor((a.length * p) / 100))] ?? 0;
}

async function measure(name, path, times) {
  const runs = [];
  for (let i = 0; i < times; i++) runs.push(await call(path));
  const oks = runs.filter((r) => r.status >= 200 && r.status < 400);
  const msArr = (oks.length ? oks : runs).map((r) => r.ms);
  const row = {
    endpoint: path,
    requests: times,
    okPct: Math.round((oks.length / times) * 100),
    min: Math.min(...msArr),
    avg: Math.round(msArr.reduce((a, b) => a + b, 0) / msArr.length),
    p95: pct(msArr, 95),
    bytes: Math.round(runs.reduce((a, r) => a + r.bytes, 0) / times),
    status: oks.length ? oks[0].status : runs[0].status,
    requestId: (oks.length ? oks[0].reqId : "") || runs.find((r) => r.reqId)?.reqId || "-",
  };
  STATS.push(row);
  console.log(`${row.endpoint.padEnd(46)} n=${times} ok=${row.okPct}%  min=${row.min}  avg=${row.avg}  p95=${row.p95}  ${row.bytes}B  [${row.status}]`);
  return row;
}

/* --- auth yordamchisi (in-app kod) --- */
async function authRegister(phone, name) {
  const post = async (body) =>
    (await fetch(BASE + "/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual" }));
  const s = await post({ action: "send_code", phone });
  const sc = await s.json().catch(() => null);
  if (!sc?.code) throw new Error(`send_code failed: HTTP ${s.status}`);
  const v = await post({ action: "verify_code", phone, code: sc.code });
  const vb = await v.json().catch(() => null);
  const c1 = (v.headers.get("set-cookie") || "").split(";")[0];
  const r = await post({ action: "register", phone, token: vb?.token, name, city: "Toshkent" });
  const rb = await r.json().catch(() => null);
  const c2 = (r.headers.get("set-cookie") || "").split(";")[0];
  return { cookie: c2 || c1, user: rb?.user };
}

console.log(`\n=== 50gram perf baseline — ${BASE} ===\n`);

let chatId = ARG_CHAT;
let cookie = COOKIE;

if (!cookie) {
  console.log("TEST_SESSION_COOKIE berilmagan — QA sessiya yaratiladi…");
  const a = await authRegister(`+99890${stamp}11`, "QA Perf A");
  const b = await authRegister(`+99890${stamp}12`, "QA Perf B");
  COOKIE = a.cookie; // hdrs() shu o'zgaruvchidan o'qiydi
  cookie = a.cookie;
  console.log(`QA A: @${a.user?.username ?? "?"} · QA B: @${b.user?.username ?? "?"}`);
  if (!chatId) {
    const r = await fetch(BASE + "/api/chats", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ type: "direct", peerId: b.user?.id }),
    });
    const rb = await r.json().catch(() => null);
    chatId = rb?.id ?? "";
  }
  for (let i = 0; i < 3; i++) {
    await fetch(BASE + `/api/chats/${chatId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ text: `perf-baseline-${i}`, kind: "text", clientMessageId: `pb-${stamp}-${i}` }),
    }).catch(() => undefined);
  }
}

/* --- o'lchovlar (TASK 0 jadvali) --- */
await measure("health", "/api/health", 5);
if (cookie) {
  await measure("chats", "/api/chats?limit=50", 10);
  if (chatId) await measure("messages", `/api/chats/${chatId}/messages?limit=50`, 10);
  await measure("feed", "/api/feed?kind=feed&limit=20", 10);
  await measure("story", "/api/feed?kind=story", 5);
  await measure("short", "/api/feed?kind=short&limit=10", 5);
  await measure("search", "/api/search?q=a", 5);
}
await measure("rtc-health", "/api/rtc/health", 3);

/* --- markdown + JSON --- */
const md = [
  `| Endpoint | Requests | ok% | min (ms) | avg (ms) | p95 (ms) | avg size | status | x-request-id |`,
  `| --- | --- | --- | --- | --- | --- | --- | --- | --- |`,
  ...STATS.map((r) => `| \`${r.endpoint}\` | ${r.requests} | ${r.okPct}% | ${r.min} | ${r.avg} | ${r.p95} | ${r.bytes}B | ${r.status} | ${r.requestId} |`),
].join("\n");
console.log(`\n--- Markdown (docs/perf/current-baseline.md uchun) ---\n${md}\n`);
const out = process.env.PERF_OUT ? `${process.env.PERF_OUT}.json` : "/tmp/perf-baseline.json";
(await import("node:fs")).writeFileSync(out, JSON.stringify({ base: BASE, at: new Date().toISOString(), chatId, rows: STATS }, null, 2));
console.log(`JSON: ${out}`);

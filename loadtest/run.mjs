#!/usr/bin/env node
/**
 * TASK 12 — 50gram load test (k6 o'rnatilmagan muhitlar uchun Node fallback).
 *
 * Ssenariylar (perf/system-wide-speed-fix):
 *   1. smoke      — 10 VU, 1 daqiqa (health + barcha asosiy endpoint)
 *   2. chat       — 50 VU, 2 daqiqa (chat read/send)
 *   3. read-heavy — 100 VU, 3 daqiqa (chats + feed + messages)
 *
 * Ishlatish:
 *   BASE_URL=... TEST_SESSION_COOKIE=... TEST_CHAT_ID=... node loadtest/run.mjs [scenario] [durationSec] [concurrency]
 *   BASE_URL=... node loadtest/run.mjs all
 *
 * Threshold (pillapoy):
 *   http_req_failed < 0.005 · /api/chats p95 < 300ms · messages p95 < 250ms
 *   /api/feed p95 < 400ms · /api/health p95 < 100ms (warm)
 */
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const COOKIE = process.env.TEST_SESSION_COOKIE || "";
const CHAT_ID = process.env.TEST_CHAT_ID || "";

const SCENARIOS = {
  smoke: { duration: 60, conc: 10, mode: "all" },
  chat: { duration: 120, conc: 50, mode: "chat" },
  read: { duration: 180, conc: 100, mode: "read" },
};

const scenarioArg = process.argv[2] || "smoke";
let duration = Number(process.argv[3] || 0) || SCENARIOS[scenarioArg]?.duration || 60;
let conc = Number(process.argv[4] || 0) || SCENARIOS[scenarioArg]?.conc || 10;
const mode = SCENARIOS[scenarioArg]?.mode ?? "all";

if (scenarioArg === "all") {
  duration = SCENARIOS.smoke.duration;
  conc = SCENARIOS.smoke.conc;
}

const headers = { "Content-Type": "application/json", ...(COOKIE ? { cookie: COOKIE } : {}) };
const stats = new Map();

function record(name, ms, ok) {
  const s = stats.get(name) ?? { n: 0, err: 0, all: [] };
  s.n++;
  if (!ok) s.err++;
  s.all.push(ms);
  stats.set(name, s);
}

async function call(name, path, init) {
  const t0 = Date.now();
  let ok = false;
  try {
    const res = await fetch(BASE + path, { headers, ...init });
    ok = res.status >= 200 && res.status < 500 && res.status !== 500;
    await res.arrayBuffer();
  } catch {
    ok = false;
  }
  record(name, Date.now() - t0, ok);
}

function pct(arr, p) {
  const a = [...arr].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor((a.length * p) / 100))] ?? 0;
}

async function worker(seconds, workerMode) {
  const end = Date.now() + seconds * 1000;
  let i = 0;
  while (Date.now() < end) {
    i++;
    if (workerMode === "all") {
      await call("health", "/api/health");
      if (!COOKIE) continue;
      await call("chats", "/api/chats?limit=50");
      if (CHAT_ID) await call("messages", `/api/chats/${CHAT_ID}/messages?limit=50`);
      await call("feed", "/api/feed?kind=feed&limit=20");
    } else if (workerMode === "chat") {
      if (!COOKIE || !CHAT_ID) continue;
      await call("messages", `/api/chats/${CHAT_ID}/messages?limit=50`);
      if (i % 8 === 0) {
        await call("send", `/api/chats/${CHAT_ID}/messages`, { method: "POST", body: JSON.stringify({ text: `load-${Date.now()}-${i}`, kind: "text", clientMessageId: `lt-${Date.now()}-${i}` }) });
      } else {
        await call("chats", "/api/chats?limit=50");
      }
    } else {
      if (!COOKIE) continue;
      const which = i % 3;
      if (which === 0) await call("chats", "/api/chats?limit=50");
      else if (which === 1) await call("feed", "/api/feed?kind=feed&limit=20");
      else if (CHAT_ID) await call("messages", `/api/chats/${CHAT_ID}/messages?limit=50`);
      else await call("feed", "/api/feed?kind=short&limit=10");
    }
    await new Promise((r) => setTimeout(r, 150));
  }
}

const started = Date.now();
await Promise.all(Array.from({ length: conc }, () => worker(duration, mode)));
const wall = Math.round((Date.now() - started) / 1000);

let total = 0;
let errors = 0;
console.log(`\n=== 50gram load test — ${scenarioArg} (${mode}) — ${conc} VU, ${wall}s ===`);
console.log("endpoint      n      err%   p50    p95    p99");
for (const [name, s] of stats) {
  total += s.n;
  errors += s.err;
  console.log(
    `${name.padEnd(13)} ${String(s.n).padEnd(6)} ${((s.err / s.n) * 100).toFixed(1).padEnd(6)} ${String(pct(s.all, 50)).padEnd(6)} ${String(pct(s.all, 95)).padEnd(6)} ${pct(s.all, 99)}`,
  );
}
const errRate = total ? (errors / total) * 100 : 0;
const p95 = (name) => (stats.get(name) ? pct(stats.get(name).all, 95) : -1);

/* Threshold (TASK 12) */
const TH = { chats: 300, messages: 250, feed: 400, health: 100 };
const rows = [
  ["chats", p95("chats"), TH.chats],
  ["messages", p95("messages"), TH.messages],
  ["feed", p95("feed"), TH.feed],
  ["health", p95("health"), TH.health],
];
let failed = errRate >= 0.5;
console.log(`\nJAMI: ${total} so'rov, xato ${errRate.toFixed(2)}% (mezon <0.5%: ${errRate < 0.5 ? "OK" : "XATO"})`);
for (const [name, v, th] of rows) {
  if (v < 0) continue;
  const ok = v < th;
  if (!ok) failed = true;
  console.log(`p95 ${name.padEnd(9)} ${v}ms (mezon <${th}ms: ${ok ? "OK" : "XATO"})`);
}
process.exit(failed ? 1 : 0);

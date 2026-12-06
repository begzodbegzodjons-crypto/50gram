#!/usr/bin/env node
/**
 * 50gram — Node fallback load test (k6 o'rnatilmagan muhitlar uchun, TASK 11).
 * O'qish yo'naltirilgan smoke: health / chats / messages / search / feed p95 o'lchaydi.
 * Ishlatish:
 *   BASE_URL=... TEST_SESSION_COOKIE=... TEST_CHAT_ID=... node loadtest/run.mjs [durationSec] [concurrency]
 * Chiqish: endpoint bo'yicha p50/p95/p99 + xato darajasi.
 */
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const COOKIE = process.env.TEST_SESSION_COOKIE || "";
const CHAT_ID = process.env.TEST_CHAT_ID || "";
const DURATION = Number(process.argv[2] || 30);
const CONC = Number(process.argv[3] || 10);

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

async function worker(seconds) {
  const end = Date.now() + seconds * 1000;
  let i = 0;
  while (Date.now() < end) {
    i++;
    await call("health", "/api/health");
    if (!COOKIE) continue;
    await call("chats", "/api/chats?limit=100");
    if (CHAT_ID) {
      await call("messages", `/api/chats/${CHAT_ID}/messages?limit=50`);
      if (i % 10 === 0) {
        await call("send", `/api/chats/${CHAT_ID}/messages`, { method: "POST", body: JSON.stringify({ text: `load-${Date.now()}`, kind: "text" }) });
      }
    }
    await call("search", "/api/search?q=a");
    await call("feed", "/api/feed?kind=feed&limit=20");
    await new Promise((r) => setTimeout(r, 200));
  }
}

const started = Date.now();
await Promise.all(Array.from({ length: CONC }, () => worker(DURATION)));
const wall = Math.round((Date.now() - started) / 1000);

let total = 0;
let errors = 0;
console.log(`\n=== 50gram load test — ${CONC} concurrent, ${wall}s ===`);
console.log("endpoint      n      err%   p50    p95    p99");
for (const [name, s] of stats) {
  total += s.n;
  errors += s.err;
  console.log(
    `${name.padEnd(13)} ${String(s.n).padEnd(6)} ${((s.err / s.n) * 100).toFixed(1).padEnd(6)} ${String(pct(s.all, 50)).padEnd(6)} ${String(pct(s.all, 95)).padEnd(6)} ${pct(s.all, 99)}`,
  );
}
const errRate = total ? (errors / total) * 100 : 0;
console.log(`\nJAMI: ${total} so'rov, xato ${errRate.toFixed(2)}% (mezon <0.5%: ${errRate < 0.5 ? "OK" : "XATO"})`);
process.exit(errRate < 0.5 ? 0 : 1);

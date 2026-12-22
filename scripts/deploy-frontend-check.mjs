#!/usr/bin/env node
/**
 * Deploy frontend tekshiruvi: sessiya ochib, /suhbatlar chunk'larida
 * yangi qidiruv UI belgilari bor-yo'qligini ko'radi.
 * Ishlatish: node deploy-frontend-check.mjs https://www.50gram.uz
 */
const BASE = (process.argv[2] || "https://www.50gram.uz").replace(/\/$/, "");

function makeJar() {
  const jar = new Map();
  return {
    store(res) {
      const set = res.headers.getSetCookie?.() ?? [];
      for (const raw of set) {
        const [pair] = raw.split(";");
        const idx = pair.indexOf("=");
        const name = pair.slice(0, idx);
        const value = pair.slice(idx + 1);
        if (value === "") jar.delete(name);
        else jar.set(name, value);
      }
    },
    header() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

async function api(path, { method = "GET", body, jar } = {}, attempt = 0) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(jar ? { Cookie: jar.header() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  if ([502, 503, 504].includes(res.status) && attempt < 2) {
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    return api(path, { method, body, jar }, attempt + 1);
  }
  if (jar) jar.store(res);
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

const rnd = () => Math.floor(Math.random() * 10 ** 8).toString().padStart(8, "0");
const jar = makeJar();
const sorov = await api("/api/royxat", { method: "POST", body: { step: "sorov", ism: `SinovD ${rnd().slice(0, 4)}`, telefon: `90${rnd().slice(0, 7)}` }, jar });
const tasdiqlash = await api("/api/royxat", { method: "POST", body: { step: "tasdiqlash", ticket: sorov.json.ticket, kod: sorov.json.kod }, jar });
console.log("hisob:", tasdiqlash.json?.user?.username ?? "xato");

let page;
let html = "";
for (let attempt = 0; attempt < 3; attempt += 1) {
  page = await fetch(`${BASE}/suhbatlar`, { headers: { Cookie: jar.header() }, redirect: "manual" });
  html = await page.text();
  if (page.status !== 503) break;
  await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
}
console.log("/suhbatlar HTTP", page.status);

const chunks = [...new Set(html.match(/\/_next\/static\/[^"']+\.js/g) ?? [])];
let found = { foydalanuvchilar: false, retry503: false, sw: html.includes("serviceWorker") };
for (const chunk of chunks) {
  const js = await fetch(`${BASE}${chunk}`).then((r) => r.text()).catch(() => "");
  if (js.includes("Foydalanuvchilar")) found.foydalanuvchilar = true;
  if (js.includes("502") && js.includes("503")) found.retry503 = true;
}
console.log("belgilar:", JSON.stringify(found));
console.log(found.foydalanuvchilar ? "OK: Foydalanuvchilar bo'limi frontendda bor" : "EHTIYOT: chunk'lar ro'yxatida topilmadi (lazy chunk bo'lishi mumkin)");

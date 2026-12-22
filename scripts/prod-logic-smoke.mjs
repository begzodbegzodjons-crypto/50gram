#!/usr/bin/env node
/**
 * 50gram production smoke test — foydalanuvchi mantiq tekshiruvi:
 *  1) ro'yxatdan o'tish (ilova ichidagi kod bilan) ikkita hisob
 *  2) QIDIRUV: kichik harf bilan ham ro'yxatdan o'tgan foydalanuvchi topiladi (asosiy shikoyat)
 *  3) telefon raqami bo'laklari bilan qidiruv
 *  4) sahifa HTML'da GitHub/TiDB/Cloudflare eslatmalari YO'QLIGI
 *  5) health + kelayotgan qo'ng'iroq API
 * Ishlatish: node prod-logic-smoke.mjs https://www.50gram.uz
 */
const BASE = (process.argv[2] || "https://www.50gram.uz").replace(/\/$/, "");

const rnd = (n) => Math.floor(Math.random() * 10 ** n).toString().padStart(n, "0");
const randPhone = () => `90${rnd(2)}${rnd(5)}`; // 9 xonali lokal raqam
const randName = (tag) => `Sinov${tag} ${rnd(4)}`;

const INFRA_WORDS = ["github", "tidb", "cloudflare", "drizzle", "opennext", "wrangler", "postgres", "mysql"];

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
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(jar ? { Cookie: jar.header() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  if ([502, 503, 504].includes(res.status) && attempt < 2) {
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    return api(path, { method, body, jar }, attempt + 1);
  }
  if (jar) jar.store(res);
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* HTML javob */
  }
  return { status: res.status, json, text: json ? null : await res.text().catch(() => "") };
}

async function register(ism, telefon) {
  const jar = makeJar();
  const sorov = await api("/api/royxat", { method: "POST", body: { step: "sorov", ism, telefon }, jar });
  if (!sorov.json?.ok || !sorov.json?.kod) {
    throw new Error(`sorov xato: ${sorov.status} ${JSON.stringify(sorov.json)}`);
  }
  const tasdiqlash = await api("/api/royxat", {
    method: "POST",
    body: { step: "tasdiqlash", ticket: sorov.json.ticket, kod: sorov.json.kod },
    jar,
  });
  if (!tasdiqlash.json?.ok) {
    throw new Error(`tasdiqlash xato: ${tasdiqlash.status} ${JSON.stringify(tasdiqlash.json)}`);
  }
  return { ism, telefon, kod: sorov.json.kod, jar, token: tasdiqlash.json.token };
}

async function checkInfraLeak(label, html) {
  const lower = String(html || "").toLowerCase();
  const found = INFRA_WORDS.filter((word) => lower.includes(word));
  if (found.length > 0) {
    console.log(`  !! ${label}: TIZIM MA'LUMOTLARI TOPILDI: ${found.join(", ")}`);
    return false;
  }
  console.log(`  ok ${label}: tizim ma'lumotlari yo'q`);
  return true;
}

let failures = 0;
const step = (ok, msg) => {
  console.log(`${ok ? "  ok" : "  FAIL"} ${msg}`);
  if (!ok) failures += 1;
};

const telefonA = randPhone();
const telefonB = randPhone();
const ismA = randName("A");
const ismB = randName("B");

console.log("1) Ro'yxatdan o'tish (ilova ichidagi kod):");
const A = await register(ismA, telefonA);
const B = await register(ismB, telefonB);
console.log(`  ok A: ${ismA} (+998${telefonA}), kod ilovada: ${A.kod}`);
console.log(`  ok B: ${ismB} (+998${telefonB}), kod ilovada: ${B.kod}`);

console.log("2) QIDIRUV — kichik/katta harf sensizligi (asosiy shikoyat):");
{
  const qLower = ismB.toLowerCase().slice(0, 6); // kichik harflar bilan — A qidiradi (B'ni)
  const r = await api(`/api/qidiruv?q=${encodeURIComponent(qLower)}`, { jar: A.jar });
  const users = r.json?.users ?? [];
  const found = users.some((user) => String(user.name).toLowerCase() === ismB.toLowerCase());
  step(r.status === 200, `qidiruv API 200 (q=${qLower})`);
  step(found, `kichik harf bilan foydalanuvchi topildi: ${users.length} ta natija (${users.map((u) => u.name).join(", ") || "bo'sh"})`);
}
{
  // KATTA harflar bilan A qidiradi B'ni (o'zini emas — self-exclusion to'g'ri ishlashi kerak)
  const qUpper = ismB.toUpperCase().slice(0, 6);
  const r = await api(`/api/qidiruv?q=${encodeURIComponent(qUpper)}`, { jar: A.jar });
  step((r.json?.users ?? []).length > 0, `KATTA harf bilan ham topildi (${(r.json?.users ?? []).length} ta)`);
}
{
  // Telefon bo'laklari bilan qidiruv — B qidiradi A'ni
  const digits = telefonA.slice(-7);
  const r = await api(`/api/qidiruv?q=${encodeURIComponent(digits)}`, { jar: B.jar });
  step((r.json?.users ?? []).length > 0, `telefon bo'laklari bilan topildi (${digits})`);
}

console.log("3) Maxfiylik — sahifalarda tizim ma'lumotlari:");
{
  const login = await fetch(`${BASE}/kirish`, { redirect: "manual" });
  const html = await login.text();
  await checkInfraLeak("/kirish", html);
}
{
  const home = await fetch(`${BASE}/`, { redirect: "manual" });
  const html = await home.text();
  await checkInfraLeak("/", html);
}

console.log("4) API holatlari:");
{
  const h = await api("/api/health");
  step(h.json?.ok === true, `health ok (dbMs=${h.json?.dbMs})`);
  const healthLower = JSON.stringify(h.json ?? {}).toLowerCase();
  const leaks = INFRA_WORDS.filter((word) => healthLower.includes(word));
  step(leaks.length === 0, `health javobida tizim ma'lumotlari yo'q${leaks.length ? ` (${leaks.join(", ")})` : ""}`);
}
{
  const call = await api("/api/kelayotgan-qongiroq", { jar: A.jar });
  step(call.status === 200 && call.json && "active" in call.json, "kelayotgan qo'ng'iroq API javob beradi");
}
{
  const noAuth = await api("/api/qidiruv?q=test");
  step(noAuth.status === 401, "qidiruv sessiyasiz 401 (xavfsizlik)");
}

console.log(failures === 0 ? "\nNATIJA: BARCHA TEKSHIRUVLAR OK" : `\nNATIJA: ${failures} ta xato!`);
process.exit(failures === 0 ? 0 : 1);

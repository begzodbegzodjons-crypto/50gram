#!/usr/bin/env node
/**
 * Qidiruv formatlari testi — foydalanuvchi telefon raqamini har xil
 * formatlarda yozib, qidiruv natijalarini tekshiradi.
 * Ishlatish: node qidiruv-format-test.mjs https://www.50gram.uz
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
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(jar ? { Cookie: jar.header() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  // 503 (CPU-limit) — 2 marta qayta urinish (ilova klienti kabi)
  if ([502, 503, 504].includes(res.status) && attempt < 2) {
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    return api(path, { method, body, jar }, attempt + 1);
  }
  if (jar) jar.store(res);
  let json = null;
  try { json = await res.json(); } catch { /* html */ }
  return { status: res.status, json };
}

async function register(ism, telefon) {
  const jar = makeJar();
  const sorov = await api("/api/royxat", { method: "POST", body: { step: "sorov", ism, telefon }, jar });
  if (!sorov.json?.ok || !sorov.json?.kod) throw new Error(`sorov: ${JSON.stringify(sorov.json)}`);
  const tasdiqlash = await api("/api/royxat", { method: "POST", body: { step: "tasdiqlash", ticket: sorov.json.ticket, kod: sorov.json.kod }, jar });
  if (!tasdiqlash.json?.ok) throw new Error(`tasdiqlash: ${JSON.stringify(tasdiqlash.json)}`);
  return { jar, id: tasdiqlash.json.user?.id };
}

const rnd = () => Math.floor(Math.random() * 10 ** 8).toString().padStart(8, "0");

const C = await register(`SinovC ${rnd().slice(0, 4)}`, `90${rnd().slice(0, 7)}`);
const T = await register(`SinovT ${rnd().slice(0, 4)}`, `90${rnd().slice(0, 7)}`);
console.log(`Qidiruvchi C (id:${C.id}) va maqsad T yaratildi`);

const storedPhone = `+998${"90" + rnd().slice(0, 0) || ""}`; // not used
// T raqami: royxat javobida qaytmaydi — tasdiqlash user.id orqali ma'lum emas,
// shuning uchun T raqamini qidiruvdan TOPAMIZ (ism orqali), keyin formatlarni sinaymiz.
const byName = await api(`/api/qidiruv?q=${encodeURIComponent("SinovT")}`, { jar: C.jar });
const target = (byName.json?.users ?? []).find((u) => u.name?.startsWith("SinovT"));
if (!target) {
  console.log("FAIL: ism orqali maqsad topilmadi");
  process.exit(1);
}

// Username'dan telefonni tiklaymiz (@u998XXXXXXXXX format)
const digitsFull = (target.username || "").replace(/^u/, "").replace(/\D/g, "");
const local9 = digitsFull.startsWith("998") ? digitsFull.slice(3) : digitsFull;
console.log(`Maqsad: ${target.name} @${target.username} → raqam: +${digitsFull}`);

const formats = [
  ["to'liq +998 bilan", `+${digitsFull}`],
  ["bo'shliqli +998 xx xxx xx xx", `+${digitsFull.slice(0, 3)} ${digitsFull.slice(3, 5)} ${digitsFull.slice(5, 8)} ${digitsFull.slice(8, 10)} ${digitsFull.slice(10)}`],
  ["kodsiz 9 xona", local9],
  ["bo'shliqli lokal", `${local9.slice(0, 2)} ${local9.slice(2, 5)} ${local9.slice(5, 7)} ${local9.slice(7)}`],
  ["998 prefiksli", digitsFull],
  ["oxirgi 4 raqam", digitsFull.slice(-4)],
];

console.log(`\n"${target.name}" uchun qidiruv (SinovC hisobidan):`);
let fails = 0;
for (const [label, query] of formats) {
  const r = await api(`/api/qidiruv?q=${encodeURIComponent(query)}`, { jar: C.jar });
  const users = r.json?.users ?? [];
  const hit = users.some((u) => u.id === target.id);
  if (!hit) fails += 1;
  console.log(`${hit ? "ok  " : "FAIL"} ${label}: "${query}" → users=${users.length}`);
}

console.log(`\n${fails === 0 ? "NATIJA: BARCHA FORMATLAR OK" : `NATIJA: ${fails} ta format topilmadi!`}`);
process.exit(fails === 0 ? 0 : 1);

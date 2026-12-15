import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db, withReadRetry } from "@/db";
import { users } from "@/db/schema";
import { relativeRedirect } from "@/lib/http";
import {
  APPEAL_COOKIE,
  SESSION_COOKIE,
  appealTicket,
  createLoginTicket,
  generateVerifyCode,
  normalizePhone,
  sessionCookieOptions,
  sessionToken,
  touchLastSeen,
  verifyLoginTicket,
  verifyPassword,
} from "@/lib/auth";
import { getActiveRestriction, getClientGeo, isIpBlocked, logIpHistory } from "@/lib/admin-bridge";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

function errorUrl(message: string, login = ""): string {
  const params = new URLSearchParams({ xato: message });
  if (login) params.set("login", login);
  return `/kirish?${params.toString()}`;
}

function wantsJson(request: Request): boolean {
  return (request.headers.get("accept") ?? "").includes("application/json");
}

/** Telefon bo'yicha foydalanuvchini topish: avval normallashtirilgan (+998...), keyin xom ko'rinish. */
async function findUserByPhone(phone: string, rawDigits: string): Promise<typeof users.$inferSelect | null> {
  const variants = Array.from(new Set([phone, `+${rawDigits}`]));
  for (const variant of variants) {
    try {
      const rows = await withReadRetry(() => db.select().from(users).where(eq(users.phone, variant)).limit(1));
      if (rows[0]) return rows[0];
    } catch {
      /* TiDB throttling — pastdagi umumiy xatoga tushadi */
    }
  }
  return null;
}

/**
 * TELEFON + KOD BILAN KIRISH (SMS pullik — kod ILOVA ICHIDA qizil ko'rsatiladi):
 *   step=sorov       → telefon tekshiriladi, kod generatsiya qilinadi (qizil ko'rsatiladi)
 *   step=tasdiqlash  → ticket + kod tekshiriladi, sessiya ochiladi
 * Parolsiz hisoblar uchun YAGONA kirish yo'li; parolli hisoblar uchun ham ishlaydi.
 */
async function codeLogin(request: Request): Promise<NextResponse> {
  let body: Record<string, string> = {};
  try {
    body = (await request.json()) as Record<string, string>;
  } catch {
    return NextResponse.json({ ok: false, xato: "Ma'lumot noto'g'ri" }, { status: 400, headers: noStore });
  }

  if (body.step === "tasdiqlash") {
    const ticket = verifyLoginTicket(String(body.ticket ?? ""));
    if (!ticket) {
      return NextResponse.json({ ok: false, xato: "Kod muddati tugadi. Qaytadan boshlang." }, { status: 400, headers: noStore });
    }
    if (String(body.kod ?? "").trim() !== ticket.code) {
      return NextResponse.json({ ok: false, xato: "Kod noto'g'ri. Qayta kiriting." }, { status: 400, headers: noStore });
    }

    let user: typeof users.$inferSelect | null = null;
    try {
      const rows = await withReadRetry(() => db.select().from(users).where(eq(users.phone, ticket.phone)).limit(1));
      user = rows[0] ?? null;
    } catch {
      return NextResponse.json({ ok: false, xato: "Server band — 10 soniyadan keyin qayta urinib ko'ring" }, { status: 503, headers: noStore });
    }
    if (!user) {
      return NextResponse.json({ ok: false, xato: "Foydalanuvchi topilmadi" }, { status: 404, headers: noStore });
    }

    // ADMIN PANEL BLOKI: bloklangan IP yoki bloklangan hisob kirishi mumkin emas
    const geo = await getClientGeo(request);
    if (await isIpBlocked(geo.ip)) {
      return NextResponse.json({ ok: false, xato: "Sizning IP manzilingiz bloklangan", ipBlocked: true }, { status: 403, headers: noStore });
    }
    const restriction = await getActiveRestriction(user.id);
    if (restriction && restriction.kind === "ban") {
      const until = restriction.expiresAt
        ? new Date(restriction.expiresAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })
        : null;
      return NextResponse.json(
        {
          ok: false,
          xato: `Hisobingiz bloklangan. Sabab: ${restriction.reason || "ko'rsatilmagan"}${until ? `. Blok muddati: ${until} gacha` : " (doimiy)"}`,
          ban: { reason: restriction.reason, expiresAt: restriction.expiresAt },
        },
        { status: 403, headers: noStore },
      );
    }

    await logIpHistory(user.id, geo);
    await touchLastSeen(user.id);
    const token = sessionToken(user.id);
    const response = NextResponse.json({
      ok: true,
      token,
      user: { id: user.id, name: user.name, username: user.username },
      keyin: "/suhbatlar",
    }, { headers: noStore });
    response.cookies.set(SESSION_COOKIE, token, await sessionCookieOptions());
    return response;
  }

  // step=sorov: telefon bo'yicha kod chiqarish
  const phone = normalizePhone(String(body.telefon ?? ""));
  const rawDigits = String(body.telefon ?? "").replace(/\D/g, "");
  if (phone.slice(1).length < 9) {
    return NextResponse.json({ ok: false, xato: "Telefon raqamini to'liq kiriting" }, { status: 400, headers: noStore });
  }

  // ADMIN PANEL: bloklangan IP kod olishi mumkin emas
  const geo = await getClientGeo(request);
  if (await isIpBlocked(geo.ip)) {
    return NextResponse.json({ ok: false, xato: "Sizning IP manzilingiz bloklangan", ipBlocked: true }, { status: 403, headers: noStore });
  }

  let user: typeof users.$inferSelect | null = null;
  try {
    user = await findUserByPhone(phone, rawDigits);
  } catch {
    return NextResponse.json({ ok: false, xato: "Server band — 10 soniyadan keyin qayta urinib ko'ring" }, { status: 503, headers: noStore });
  }
  if (!user) {
    return NextResponse.json(
      { ok: false, xato: "Bu telefon raqami topilmadi. Avval ro'yxatdan o'ting", topilmadi: true },
      { status: 404, headers: noStore },
    );
  }

  const code = generateVerifyCode();
  const ticket = createLoginTicket(user.phone, code);
  return NextResponse.json({ ok: true, kod: code, ticket, ttl: 600, name: user.name }, { headers: noStore });
}

export async function POST(request: Request): Promise<NextResponse> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return codeLogin(request);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return relativeRedirect(errorUrl("Forma ma'lumotlari noto'g'ri"));
  }

  const rawLogin = String(formData.get("login") ?? "").trim();
  const password = String(formData.get("parol") ?? "");
  const identifier = rawLogin.toLowerCase();
  if (!identifier || !password) {
    return relativeRedirect(errorUrl("Login va parolni kiriting", rawLogin));
  }

  const digits = identifier.replace(/\D/g, "");
  const usePhone = digits.length >= 9;
  let rows: Array<typeof users.$inferSelect> = [];
  try {
    rows = usePhone
      ? await db.select().from(users).where(eq(users.phone, `+${digits}`)).limit(1)
      : await db.select().from(users).where(sql`${users.username} = ${identifier}`).limit(1);
  } catch {
    // TiDB throttling — foydalanuvchiga aniq xabar
    return NextResponse.json({ ok: false, xato: "Server band — 10 soniyadan keyin qayta urinib ko'ring" }, { status: 503, headers: noStore });
  }

  const user = rows[0];
  if (!user || !verifyPassword(password, user.passwordHash)) {
    const reason = user
      ? "Parol noto'g'ri"
      : "Bunday login topilmadi. Hisobingiz yo'q bo'lsa ro'yxatdan o'ting";
    if (wantsJson(request)) {
      return NextResponse.json({ ok: false, xato: reason }, { status: 401, headers: noStore });
    }
    return relativeRedirect(errorUrl(reason, rawLogin));
  }

  // ADMIN PANEL BLOKI: bloklangan IP yoki bloklangan hisob kirishi mumkin emas
  const geo = await getClientGeo(request);
  if (await isIpBlocked(geo.ip)) {
    const msg = "Sizning IP manzilingiz bloklangan. Apellyatsiya uchun qo'llab-quvvatlash bilan bog'laning";
    if (wantsJson(request)) return NextResponse.json({ ok: false, xato: msg, ipBlocked: true }, { status: 403, headers: noStore });
    return relativeRedirect(errorUrl(msg, rawLogin));
  }
  const restriction = await getActiveRestriction(user.id);
  if (restriction && restriction.kind === "ban") {
    const until = restriction.expiresAt ? new Date(restriction.expiresAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) : null;
    const msg = `Hisobingiz bloklangan. Sabab: ${restriction.reason || "ko'rsatilmagan"}${until ? `. Blok muddati: ${until} gacha` : " (doimiy)"}`;
    if (wantsJson(request)) {
      const response = NextResponse.json(
        { ok: false, xato: msg, ban: { reason: restriction.reason, expiresAt: restriction.expiresAt } },
        { status: 403, headers: noStore },
      );
      // Apellyatsiya bileti — 30 daqiqa, faqat apellyatsiya uchun (sessiya emas)
      response.cookies.set(APPEAL_COOKIE, appealTicket(user.id), await sessionCookieOptions());
      return response;
    }
    return relativeRedirect(errorUrl(msg.slice(0, 180), rawLogin));
  }

  // IP tarixi (davlat o'zgarishi avtomatik yoziladi) — await: isolate muzlashidan himoya
  await logIpHistory(user.id, geo);

  await touchLastSeen(user.id);
  const token = sessionToken(user.id);
  const acceptJson = wantsJson(request);

  if (acceptJson) {
    const json = NextResponse.json({
      ok: true,
      token,
      user: { id: user.id, name: user.name, username: user.username },
      keyin: "/suhbatlar",
    });
    json.cookies.set(SESSION_COOKIE, token, await sessionCookieOptions());
    return json;
  }

  const response = relativeRedirect("/suhbatlar");
  response.cookies.set(SESSION_COOKIE, token, await sessionCookieOptions());
  return response;
}

export async function GET(): Promise<NextResponse> {
  return relativeRedirect("/kirish");
}

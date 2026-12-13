import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { relativeRedirect } from "@/lib/http";
import {
  APPEAL_COOKIE,
  SESSION_COOKIE,
  appealTicket,
  sessionCookieOptions,
  sessionToken,
  touchLastSeen,
  verifyPassword,
} from "@/lib/auth";
import { getActiveRestriction, getClientGeo, isIpBlocked, logIpHistory } from "@/lib/admin-bridge";

export const dynamic = "force-dynamic";

function errorUrl(message: string, login = ""): string {
  const params = new URLSearchParams({ xato: message });
  if (login) params.set("login", login);
  return `/kirish?${params.toString()}`;
}

export async function POST(request: Request): Promise<NextResponse> {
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
    return NextResponse.json({ ok: false, xato: "Server band — 10 soniyadan keyin qayta urinib ko'ring" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const user = rows[0];
  if (!user || !verifyPassword(password, user.passwordHash)) {
    const reason = user
      ? "Parol noto'g'ri. Demo hisoblar uchun parol: 50gram"
      : "Bunday login topilmadi. Demo hisobni tanlang";
    if ((request.headers.get("accept") ?? "").includes("application/json")) {
      return NextResponse.json({ ok: false, xato: reason }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    return relativeRedirect(errorUrl(reason, rawLogin));
  }

  // ADMIN PANEL BLOKI: bloklangan IP yoki bloklangan hisob kirishi mumkin emas
  const geo = await getClientGeo(request);
  if (await isIpBlocked(geo.ip)) {
    const msg = "Sizning IP manzilingiz bloklangan. Apellyatsiya uchun qo'llab-quvvatlash bilan bog'laning";
    if (wantsJson(request)) return NextResponse.json({ ok: false, xato: msg, ipBlocked: true }, { status: 403, headers: { "Cache-Control": "no-store" } });
    return relativeRedirect(errorUrl(msg, rawLogin));
  }
  const restriction = await getActiveRestriction(user.id);
  if (restriction && restriction.kind === "ban") {
    const until = restriction.expiresAt ? new Date(restriction.expiresAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) : null;
    const msg = `Hisobingiz bloklangan. Sabab: ${restriction.reason || "ko'rsatilmagan"}${until ? `. Blok muddati: ${until} gacha` : " (doimiy)"}`;
    if (wantsJson(request)) {
      const response = NextResponse.json(
        { ok: false, xato: msg, ban: { reason: restriction.reason, expiresAt: restriction.expiresAt } },
        { status: 403, headers: { "Cache-Control": "no-store" } },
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
  const acceptJson = (request.headers.get("accept") ?? "").includes("application/json");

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

function wantsJson(request: Request): boolean {
  return (request.headers.get("accept") ?? "").includes("application/json");
}

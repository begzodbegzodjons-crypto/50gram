import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { ensureSeed } from "@/db/seed";
import { relativeRedirect } from "@/lib/http";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
  sessionToken,
  touchLastSeen,
  verifyPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

function errorUrl(message: string, login = ""): string {
  const params = new URLSearchParams({ xato: message });
  if (login) params.set("login", login);
  return `/kirish?${params.toString()}`;
}

export async function POST(request: Request): Promise<NextResponse> {
  void ensureSeed(); // fon rejimi — so'rovni bloklamaydi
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

  await touchLastSeen(user.id);
  const token = sessionToken(user.id);
  const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");

  if (wantsJson) {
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

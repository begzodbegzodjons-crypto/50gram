import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { ensureSeed } from "@/db/seed";
import { APP } from "@/lib/constants";
import { relativeRedirect } from "@/lib/http";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
  sessionToken,
  touchLastSeen,
  verifyPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Demo hisobga bir bosishda kirish.
 *  - Oddiy havola (GET): cookie o'rnatib /suhbatlar ga yo'naltiradi
 *  - `format=json` yoki `Accept: application/json`: token qaytaradi
 *    (cookie bloklangan iframe muhitlari uchun zaxira yo'l)
 */
export async function GET(request: Request): Promise<NextResponse> {
  await ensureSeed();
  const url = new URL(request.url);
  const login = (url.searchParams.get("login") ?? "ismoil").toLowerCase();
  const requestedNext = url.searchParams.get("next") ?? "/suhbatlar";
  const next = requestedNext.startsWith("/") ? requestedNext : "/suhbatlar";
  const wantsJson =
    url.searchParams.get("format") === "json" || (request.headers.get("accept") ?? "").includes("application/json");

  const rows = await db.select().from(users).where(sql`${users.username} = ${login}`).limit(1);
  const user = rows[0];
  if (!user || !verifyPassword(APP.demoPassword, user.passwordHash)) {
    if (wantsJson) {
      return NextResponse.json(
        { ok: false, xato: "Demo hisob topilmadi" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return relativeRedirect("/kirish?xato=Demo%20hisob%20topilmadi%20yoki%20parol%20o%27zgargan");
  }

  await touchLastSeen(user.id);
  const token = sessionToken(user.id);
  const options = await sessionCookieOptions();

  if (wantsJson) {
    const json = NextResponse.json({
      ok: true,
      token,
      keyin: next,
      user: { id: user.id, name: user.name, username: user.username, emoji: user.emoji, avatarColor: user.avatarColor },
    });
    json.cookies.set(SESSION_COOKIE, token, options);
    return json;
  }

  const response = relativeRedirect(next);
  response.cookies.set(SESSION_COOKIE, token, options);
  return response;
}

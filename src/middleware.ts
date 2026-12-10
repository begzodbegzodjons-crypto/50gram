import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "gram50_session";

/**
 * Preview muhitlari ko'pincha iframe ichida ishlaydi va brauzer uchinchi tomon
 * cookie'larini bloklashi mumkin. Shu sababli sessiya tokenini so'rov
 * sarlavhasiga ham uzatamiz — sahifa cookie'siz ham autentifikatsiyalangan
 * holda render bo'ladi.
 *
 * Token manbalari:
 *  1. `gram50_session` cookie
 *  2. `?s=<token>` havola parametri (cookie bloklanganda zaxira yo'l)
 */
export function middleware(request: NextRequest) {
  const tokenFromQuery = request.nextUrl.searchParams.get("s");
  const tokenFromCookie = request.cookies.get(SESSION_COOKIE)?.value;
  const token = tokenFromQuery || tokenFromCookie;

  const requestHeaders = new Headers(request.headers);
  if (token) requestHeaders.set("x-50gram-session", token);

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  if (tokenFromQuery) {
    response.cookies.set(SESSION_COOKIE, tokenFromQuery, {
      httpOnly: true,
      sameSite: "none",
      secure: true,
      partitioned: true,
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|webp|ico|txt|xml)$).*)"],
};

import { NextRequest, NextResponse } from "next/server";

/**
 * Sahifa himoyasi: admin cookie'si yo'q bo'lsa → /login.
 * To'liq JWT tekshiruvi har bir API'da (guardAdmin) bajariladi — middleware
 * edge runtime'da ishlaydi va faqat cookie mavjudligini tekshiradi.
 */
const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/auth/2fa", "/api/health", "/api/branding", "/logo.png", "/favicon.ico", "/icon.png", "/apple-icon.png"];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return NextResponse.next();
  }
  const cookie = request.cookies.get("gram50_admin")?.value;
  if (!cookie) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ ok: false, xato: "Ruxsat yo'q. Qaytadan kiring." }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png).*)"],
};

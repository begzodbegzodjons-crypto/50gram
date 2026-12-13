import { NextResponse } from "next/server";
import { ADMIN_COOKIE, sessionCookieOptions, signToken, verifyToken } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail } from "@/lib/paging";
import { verifyTotp } from "@/lib/totp";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" } as const;

/** 2-qadam: TOTP kodi. To'g'ri bo'lsa 12-soatlik sessiya cookie'i o'rnatiladi. */
export async function POST(request: Request): Promise<NextResponse> {
  let body: { tmp?: string; code?: string };
  try {
    body = (await request.json()) as { tmp?: string; code?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const payload = verifyToken(String(body.tmp ?? ""), "2fa");
  if (!payload) return NextResponse.json({ ok: false, xato: "WRONG" }, { status: 401, headers: noStore });

  const secret = process.env.ADMIN_TOTP_SECRET ?? "";
  if (!secret) return NextResponse.json({ ok: false, xato: "SERVER" }, { status: 500, headers: noStore });
  if (!verifyTotp(secret, String(body.code ?? ""))) {
    await audit({ action: "kod_xato", request });
    return NextResponse.json({ ok: false, xato: "WRONG" }, { status: 401, headers: noStore });
  }

  const session = signToken("full");
  const response = NextResponse.json({ ok: true, expiresInHours: 12 }, { headers: noStore });
  response.cookies.set(ADMIN_COOKIE, session, sessionCookieOptions());
  await audit({ action: "kirish", request });
  return response;
}

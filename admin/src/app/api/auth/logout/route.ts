import { NextResponse } from "next/server";
import { ADMIN_COOKIE, sessionCookieOptions } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  await audit({ action: "chiqish", request });
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set(ADMIN_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
  return response;
}

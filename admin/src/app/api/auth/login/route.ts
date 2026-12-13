import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { checkCredentials, loginBlocked, recordAttempt, signToken } from "@/lib/admin-auth";
import { getGeo } from "@/lib/geo";
import { fail } from "@/lib/paging";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" } as const;

/** 1-qadam: telefon + parol. To'g'ri bo'lsa 2FA oraliq tokeni qaytadi. */
export async function POST(request: Request): Promise<NextResponse> {
  let body: { phone?: string; password?: string };
  try {
    body = (await request.json()) as { phone?: string; password?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const phone = String(body.phone ?? "").trim();
  const password = String(body.password ?? "");
  if (!phone || !password) return fail("Telefon va parolni kiriting");

  const geo = await getGeo(request);
  try {
    if (await loginBlocked(geo.ip, phone)) {
      await audit({ action: "kirish_bloklandi", request, reason: "rate-limit" });
      return NextResponse.json({ ok: false, xato: "RATE_LIMIT" }, { status: 429, headers: noStore });
    }
  } catch {
    return NextResponse.json({ ok: false, xato: "SERVER" }, { status: 500, headers: noStore });
  }

  let good = false;
  try {
    good = checkCredentials(phone, password);
  } catch {
    return NextResponse.json({ ok: false, xato: "SERVER" }, { status: 500, headers: noStore });
  }
  await recordAttempt(geo.ip, phone, good);
  if (!good) {
    await audit({ action: "parol_xato", request, reason: "login yoqilgan telefon: " + phone.slice(-4) });
    return NextResponse.json({ ok: false, xato: "WRONG" }, { status: 401, headers: noStore });
  }

  return NextResponse.json({ ok: true, twoFactor: true, tmp: signToken("2fa") }, { headers: noStore });
}

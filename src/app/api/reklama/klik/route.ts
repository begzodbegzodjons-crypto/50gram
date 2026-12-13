import { NextResponse } from "next/server";
import { pool } from "@/db";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" } as const;

/** Reklama bosilishi (click tracking) — admin panelda statistika. */
export async function POST(request: Request): Promise<NextResponse> {
  const user = await getSessionUser({ allowDemo: false });
  if (!user) return NextResponse.json({ ok: false, xato: "Kirish talab qilinadi" }, { status: 401, headers: noStore });

  let body: { adId?: number };
  try {
    body = (await request.json()) as { adId?: number };
  } catch {
    body = {};
  }
  const adId = Number(body.adId ?? 0);
  if (!Number.isInteger(adId) || adId <= 0) return NextResponse.json({ ok: false, xato: "Noto'g'ri reklama" }, { status: 400, headers: noStore });

  try {
    await pool.execute("insert into ad_clicks (ad_id, user_id) values (?, ?)", [adId, user.id]);
    await pool.execute("update ads set clicks_count = clicks_count + 1 where id = ?", [adId]);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch {
    return NextResponse.json({ ok: false, xato: "Saqlanmadi" }, { status: 500, headers: noStore });
  }
}

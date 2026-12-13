import { NextResponse } from "next/server";
import { pool } from "@/db";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" } as const;

/**
 * SHIKOYAT (report) — foydalanuvchi boshqa foydalanuvchi/xabar/guruh-kanal ustidan.
 * Admin panel navbatiga tushadi.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const user = await getSessionUser({ allowDemo: false });
  if (!user) return NextResponse.json({ ok: false, xato: "Kirish talab qilinadi" }, { status: 401, headers: noStore });

  let body: { targetType?: string; targetId?: number; reason?: string };
  try {
    body = (await request.json()) as { targetType?: string; targetId?: number; reason?: string };
  } catch {
    body = {};
  }
  const targetType = String(body.targetType ?? "");
  const targetId = Number(body.targetId ?? 0);
  const reason = String(body.reason ?? "").trim().slice(0, 280);
  if (!["user", "message", "chat"].includes(targetType) || !Number.isInteger(targetId) || targetId <= 0 || reason.length < 3) {
    return NextResponse.json({ ok: false, xato: "Ma'lumot to'liq emas" }, { status: 400, headers: noStore });
  }

  try {
    await pool.execute("insert into reports (reporter_id, target_type, target_id, reason, status) values (?, ?, ?, ?, 'yangi')", [user.id, targetType, targetId, reason]);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch {
    return NextResponse.json({ ok: false, xato: "Shikoyat saqlanmadi — keyinroq urinib ko'ring" }, { status: 500, headers: noStore });
  }
}

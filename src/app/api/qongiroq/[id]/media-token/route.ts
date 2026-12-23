import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { db } from "@/db";
import { callParticipants } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

/**
 * GET /api/qongiroq/[id]/media-token — qo'ng'iroq ishtirokchisiga qisqa muddatli
 * zaxira oqim tokeni (HMAC). Tokenni faqat qo'ng'iroq a'zolari olishi mumkin.
 * Token 15 daqiqa yashaydi — ulanish uzilsa yangilab olinadi.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401, headers: noStore });

  const { id } = await context.params;
  const callId = Number(id);
  if (!Number.isInteger(callId)) return NextResponse.json({ ok: false }, { status: 400, headers: noStore });

  const rows = await db
    .select({ status: callParticipants.status })
    .from(callParticipants)
    .where(and(eq(callParticipants.callId, callId), eq(callParticipants.userId, user.id)))
    .limit(1);
  if (!rows[0]) return NextResponse.json({ ok: false }, { status: 403, headers: noStore });

  const exp = Math.floor(Date.now() / 1000) + 15 * 60;
  const payload = `${callId}.${user.id}.${exp}`;
  const sig = createHmac("sha256", process.env.AUTH_SECRET ?? "").update(payload).digest("hex");
  const token = `${payload}.${sig}`;

  return NextResponse.json({ ok: true, room: callId, t: token, exp }, { headers: noStore });
}

import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { callParticipants } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { listSignals, sendSignal, type SignalKind } from "@/lib/rtc";

type Context = { params: Promise<{ id: string }> };
const noStore = { "Cache-Control": "no-store" } as const;

const KINDS = new Set<SignalKind>(["hello", "offer", "answer", "ice", "bye"]);

async function participantOf(callId: number, userId: number) {
  const rows = await db
    .select({ status: callParticipants.status })
    .from(callParticipants)
    .where(and(eq(callParticipants.callId, callId), eq(callParticipants.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

/** GET /api/qongiroq/[id]/signal?since=N — menga kelgan signal yangilanmalari. */
export async function GET(request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const { id } = await context.params;
  const callId = Number(id);
  if (!Number.isInteger(callId)) return NextResponse.json({ xato: "Noto'g'ri qo'ng'iroq" }, { status: 400 });

  const me = await participantOf(callId, user.id);
  if (!me) return NextResponse.json({ xato: "Qo'ng'iroq a'zosi emassiz" }, { status: 403 });

  const since = Number(new URL(request.url).searchParams.get("since") ?? 0);
  const signals = await listSignals("qongiroq", callId, user.id, Number.isFinite(since) ? since : 0);
  return NextResponse.json({ signals, since: signals.at(-1)?.id ?? since }, { headers: noStore });
}

/** POST /api/qongiroq/[id]/signal { to, kind, payload } — signal yuborish. */
export async function POST(request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const { id } = await context.params;
  const callId = Number(id);
  if (!Number.isInteger(callId)) return NextResponse.json({ xato: "Noto'g'ri qo'ng'iroq" }, { status: 400 });

  let body: { to?: number; kind?: string; payload?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ xato: "Ma'lumot noto'g'ri" }, { status: 400 });
  }

  const me = await participantOf(callId, user.id);
  if (!me) return NextResponse.json({ xato: "Qo'ng'iroq a'zosi emassiz" }, { status: 403 });

  const kind = body.kind as SignalKind;
  if (!kind || !KINDS.has(kind)) return NextResponse.json({ xato: "Noma'lum signal" }, { status: 400 });
  const to = Number(body.to ?? 0);
  if (!to) return NextResponse.json({ xato: "Qabul qiluvchi ko'rsatilmagan" }, { status: 400 });

  const payloadJson = JSON.stringify(body.payload ?? null);
  if (payloadJson.length > 64_000) {
    return NextResponse.json({ xato: "Signal hajmi juda katta" }, { status: 413 });
  }

  await sendSignal("qongiroq", callId, user.id, to, kind, body.payload ?? null);
  return NextResponse.json({ ok: true }, { headers: noStore });
}

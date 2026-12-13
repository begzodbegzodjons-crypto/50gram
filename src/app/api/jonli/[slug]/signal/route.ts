import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { liveStreams } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { listSignals, sendSignal, type SignalKind } from "@/lib/rtc";

type Context = { params: Promise<{ slug: string }> };
const noStore = { "Cache-Control": "no-store" } as const;

const KINDS = new Set<SignalKind>(["hello", "offer", "answer", "ice", "bye"]);

async function streamBySlug(slug: string) {
  const rows = await db
    .select({ id: liveStreams.id, hostId: liveStreams.hostId, status: liveStreams.status })
    .from(liveStreams)
    .where(eq(liveStreams.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}

/** GET /api/jonli/[slug]/signal?since=N — menga kelgan signal + efir holati. */
export async function GET(request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const { slug } = await context.params;
  const stream = await streamBySlug(slug);
  if (!stream) return NextResponse.json({ xato: "Efir topilmadi" }, { status: 404 });

  const since = Number(new URL(request.url).searchParams.get("since") ?? 0);
  const signals = await listSignals("jonli", stream.id, user.id, Number.isFinite(since) ? since : 0);
  return NextResponse.json(
    { signals, since: signals.at(-1)?.id ?? since, status: stream.status },
    { headers: noStore },
  );
}

/** POST /api/jonli/[slug]/signal { to, kind, payload } — signal yuborish. */
export async function POST(request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const { slug } = await context.params;
  const stream = await streamBySlug(slug);
  if (!stream) return NextResponse.json({ xato: "Efir topilmadi" }, { status: 404 });

  let body: { to?: number; kind?: string; payload?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ xato: "Ma'lumot noto'g'ri" }, { status: 400 });
  }

  const kind = body.kind as SignalKind;
  if (!kind || !KINDS.has(kind)) return NextResponse.json({ xato: "Noma'lum signal" }, { status: 400 });
  const to = Number(body.to ?? 0);
  if (!to) return NextResponse.json({ xato: "Qabul qiluvchi ko'rsatilmagan" }, { status: 400 });

  const payloadJson = JSON.stringify(body.payload ?? null);
  if (payloadJson.length > 64_000) {
    return NextResponse.json({ xato: "Signal hajmi juda katta" }, { status: 413 });
  }

  await sendSignal("jonli", stream.id, user.id, to, kind, body.payload ?? null);
  return NextResponse.json({ ok: true }, { headers: noStore });
}

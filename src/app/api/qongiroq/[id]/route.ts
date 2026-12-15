import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { expireStaleCalls, getCallRoom } from "@/lib/data";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const { id } = await context.params;
  const callId = Number(id);
  if (!Number.isInteger(callId)) return NextResponse.json({ xato: "Noto'g'ri qo'ng'iroq" }, { status: 400 });
  // Qo'ng'iroq mantiqi (Telegram): muddati o'tgan jiringlar avval yopiladi
  await expireStaleCalls();
  const room = await getCallRoom(callId, user.id);
  if (!room) return NextResponse.json({ xato: "Qo'ng'iroq topilmadi" }, { status: 404 });
  return NextResponse.json(room, { headers: { "Cache-Control": "no-store" } });
}

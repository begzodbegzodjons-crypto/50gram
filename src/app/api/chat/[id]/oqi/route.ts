import { NextResponse } from "next/server";
import { getSessionUser, touchLastSeen } from "@/lib/auth";
import { markChatRead } from "@/lib/data";

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const { id } = await context.params;
  const chatId = Number(id);
  if (!Number.isInteger(chatId)) return NextResponse.json({ xato: "Noto'g'ri suhbat" }, { status: 400 });
  await markChatRead(chatId, user.id);
  await touchLastSeen(user.id);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

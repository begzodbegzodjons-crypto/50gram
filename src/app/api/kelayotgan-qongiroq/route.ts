import { NextResponse } from "next/server";
import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { callParticipants, calls, chats, users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { expireStaleCalls } from "@/lib/data";

const noStore = { "Cache-Control": "no-store" } as const;

/**
 * GET /api/kelayotgan-qongiroq — menga kelayotgan qo'ng'iroq bormi?
 * (Jiringlayotgan qo'ng'iroqda men "taklif" holatida ishtirokchiman,
 *  qo'ng'iroq 60 sekunddan yangi bo'lishi kerak — keyinchalik avtomatik "javob berilmadi".)
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ active: null }, { headers: noStore });

  // Qo'ng'iroq mantiqi (Telegram): muddati o'tgan jiringlarni avval yopamiz
  await expireStaleCalls();

  const rows = await db
    .select({
      callId: calls.id,
      kind: calls.kind,
      chatId: calls.chatId,
      chatTitle: chats.title,
      chatEmoji: chats.emoji,
      initiatorName: users.name,
      initiatorEmoji: users.emoji,
      initiatorColor: users.avatarColor,
      startedAt: calls.startedAt,
    })
    .from(callParticipants)
    .innerJoin(calls, eq(calls.id, callParticipants.callId))
    .innerJoin(chats, eq(chats.id, calls.chatId))
    .innerJoin(users, eq(users.id, calls.initiatorId))
    .where(
      and(
        eq(callParticipants.userId, user.id),
        eq(callParticipants.status, "taklif"),
        eq(calls.status, "jiringlamoqda"),
        gt(calls.startedAt, new Date(Date.now() - 60_000)),
      ),
    )
    .orderBy(desc(calls.startedAt))
    .limit(1);

  const row = rows[0];
  if (!row) return NextResponse.json({ active: null }, { headers: noStore });

  return NextResponse.json(
    {
      active: {
        callId: row.callId,
        kind: row.kind,
        chatId: row.chatId,
        chatTitle: row.chatTitle,
        chatEmoji: row.chatEmoji,
        initiatorName: row.initiatorName,
        initiatorEmoji: row.initiatorEmoji,
        initiatorColor: row.initiatorColor,
      },
    },
    { headers: noStore },
  );
}

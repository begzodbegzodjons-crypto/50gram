import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, messages } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { cacheGet, cachePut } from "@/lib/cache";

export const dynamic = "force-dynamic";

/**
 * MEDIA FAST-PATH: /m/<xabar-id>
 * Data URL bazada 5-9 MB bo'lishi mumkin — sync/polling javoblarida hech qachon
 * yuborilmaydi (o'rniga /m/<id> havolasi). Bu route kontentni oqim qilib beradi.
 *
 * KESH QATLAMI: media O'ZGARMAS — brauzer `immutable`, isolate va PoP edge
 * keshida 24 soat saqlanadi. Takroriy yuklashda hisoblash ham DB ham
 * ishlatilmaydi. Kalit foydalanuvchi doirasida (u=<id>) — xavfsizlik buzilmaydi.
 */
type Context = { params: Promise<{ id: string }> };

/** A'zolik tekshiruvi keshi (isolate, 60s) — har media so'rovida DB yurilmaydi. */
const membershipMemo = new Map<string, number>();
const MEMBERSHIP_TTL_MS = 60_000;

async function isMember(chatId: number, userId: number): Promise<boolean> {
  const memoKey = `${userId}:${chatId}`;
  const until = membershipMemo.get(memoKey);
  if (until && until > Date.now()) return true;
  const rows = await db
    .select({ userId: chatMembers.userId })
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)))
    .limit(1);
  if (rows.length > 0) {
    if (membershipMemo.size > 500) membershipMemo.clear();
    membershipMemo.set(memoKey, Date.now() + MEMBERSHIP_TTL_MS);
    return true;
  }
  return false;
}

export async function GET(_request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });

  const { id } = await context.params;
  const messageId = Number(id);
  if (!Number.isInteger(messageId) || messageId <= 0) {
    return NextResponse.json({ xato: "Noto'g'ri media" }, { status: 400 });
  }

  // EDGE KESH: hit bo'lsa — hisoblash va DB umuman ishga tushmaydi
  const key = `https://media.50gram/m/${messageId}/u/${user.id}`;
  const cached = await cacheGet(key);
  if (cached) return cached;

  const rows = await db
    .select({ mediaUrl: messages.mediaUrl, chatId: messages.chatId })
    .from(messages)
    .where(eq(messages.id, messageId))
    .limit(1);
  const row = rows[0];
  if (!row?.mediaUrl) return NextResponse.json({ xato: "Media topilmadi" }, { status: 404 });

  if (!(await isMember(row.chatId, user.id))) {
    return NextResponse.json({ xato: "Ruxsat yo'q" }, { status: 403 });
  }

  // Tashqi havola (masalan pexels) — redirect
  if (!row.mediaUrl.startsWith("data:")) {
    return NextResponse.redirect(row.mediaUrl, 302);
  }

  // data:<mime>;base64,<payload>
  const commaIndex = row.mediaUrl.indexOf(",");
  if (commaIndex < 0) return NextResponse.json({ xato: "Media buzilgan" }, { status: 500 });
  const header = row.mediaUrl.slice(5, commaIndex);
  const semicolon = header.indexOf(";");
  const mime = semicolon > 0 ? header.slice(0, semicolon) : header || "application/octet-stream";
  const base64 = row.mediaUrl.slice(commaIndex + 1);

  const bytes = Buffer.from(base64, "base64");
  const response = new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
  await cachePut(key, response, 86_400);
  return response;
}

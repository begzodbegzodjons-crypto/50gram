import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, messages } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * MEDIA FAST-PATH: /m/<xabar-id>
 * Data URL bazada 5-9 MB bo'lishi mumkin — sync/polling javoblarida hech qachon
 * yuborilmaydi (o'rniga /m/<id> havolasi). Bu route esa foydalanuvchi rasm/ovoz/
 * faylni ochganda kontentni to'g'ridan-to'g'ri oqim qilib beradi.
 * Brauzer `immutable` keshlaydi — bir marta yuklangan media qayta yuklanmaydi.
 */
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });

  const { id } = await context.params;
  const messageId = Number(id);
  if (!Number.isInteger(messageId) || messageId <= 0) {
    return NextResponse.json({ xato: "Noto'g'ri media" }, { status: 400 });
  }

  const rows = await db
    .select({ mediaUrl: messages.mediaUrl, chatId: messages.chatId })
    .from(messages)
    .where(eq(messages.id, messageId))
    .limit(1);
  const row = rows[0];
  if (!row?.mediaUrl) return NextResponse.json({ xato: "Media topilmadi" }, { status: 404 });

  const membership = await db
    .select({ userId: chatMembers.userId })
    .from(chatMembers)
    .where(and(eq(chatMembers.chatId, row.chatId), eq(chatMembers.userId, user.id)))
    .limit(1);
  if (membership.length === 0) return NextResponse.json({ xato: "Ruxsat yo'q" }, { status: 403 });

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
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { contacts } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { getOrCreateDirectChat } from "@/lib/data";

export const dynamic = "force-dynamic";

/**
 * POST /api/suhbat-yaratish — DM suhbat ochish (qidiruv/kontaktlar "Yozish" tugmasi).
 *
 * MANTIQ (CPU himoyasi): bu operatsiya server action ORQALI EMAS, API route orqali
 * bajariladi — API route React render qilmaydi, faqat JSON qaytaradi. Server action
 * RSC render bilan keladi va bepul rejadagi CPU limitiga tekkananda 503 berardi.
 * Klient natijadan keyin router.push bilan chat sahifasiga o'tadi.
 */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });

  let peerId = 0;
  try {
    const body = (await request.json()) as { peerId?: unknown };
    peerId = Number(body.peerId);
  } catch {
    /* JSON yo'q */
  }
  if (!Number.isInteger(peerId) || peerId <= 0 || peerId === user.id) {
    return NextResponse.json({ xato: "Noto'g'ri foydalanuvchi" }, { status: 400 });
  }

  const chatId = await getOrCreateDirectChat(user.id, peerId);
  if (!chatId) return NextResponse.json({ xato: "Foydalanuvchi topilmadi" }, { status: 404 });

  // Telegram mantiqi: yozishni boshlagan odam avtomatik kontaktlarga saqlanadi
  try {
    await db
      .insert(contacts)
      .values({ userId: user.id, contactId: peerId })
      .onDuplicateKeyUpdate({ set: { contactId: sql`contact_id` } });
  } catch {
    /* kontakt saqlanmasa ham suhbat ochiladi */
  }

  return NextResponse.json(
    { chatId },
    { headers: { "Cache-Control": "no-store" } },
  );
}

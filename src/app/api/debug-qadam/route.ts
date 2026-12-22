import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, chats, contacts, users } from "@/db/schema";
import { insertReturningId } from "@/db/tidb";
import { getSessionUser } from "@/lib/auth";
import { myChatIds } from "@/lib/data";

export const dynamic = "force-dynamic";

/**
 * VAQTINCHA DIAGNOSTIKA — CPU/memory limit qaysi amalda oshishini aniqlash.
 * ?qadam=peer|dmcheck|insertchat|insertmembers|insertcontact
 * Ishlagandan keyin o'chiriladi.
 */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "kirish yo'q" }, { status: 401 });
  const qadam = new URL(request.url).searchParams.get("qadam") ?? "";
  const peerId = 540001;
  const t0 = Date.now();

  if (qadam === "peer") {
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.id, peerId)).limit(1);
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0, topildi: rows.length });
  }

  if (qadam === "dmcheck") {
    const ids = await myChatIds(user.id);
    const existing = ids.length
      ? await db
          .select({ id: chats.id })
          .from(chats)
          .innerJoin(chatMembers, eq(chatMembers.chatId, chats.id))
          .where(and(eq(chats.kind, "dm"), ne(chatMembers.userId, user.id)))
          .limit(1)
      : [];
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0, ids: ids.length, dm: existing.length });
  }

  if (qadam === "insertchat") {
    const chatId = await insertReturningId(chats, {
      kind: "dm",
      title: "Debug",
      emoji: "🙂",
      avatarColor: "#3b9bff",
      ownerId: user.id,
      description: "",
    });
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0, chatId });
  }

  if (qadam === "insertmembers") {
    const rows = await db
      .select({ id: chats.id })
      .from(chats)
      .where(eq(chats.ownerId, user.id))
      .limit(1);
    if (!rows[0]) return NextResponse.json({ ok: false, qadam, xato: "chat yo'q" });
    const chatId = rows[0].id;
    await db.insert(chatMembers).values([
      { chatId, userId: user.id, role: "egasi" },
      { chatId, userId: peerId, role: "azo" },
    ]);
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0, chatId });
  }

  if (qadam === "insertcontact") {
    await db
      .insert(contacts)
      .values({ userId: user.id, contactId: peerId })
      .onDuplicateKeyUpdate({ set: { contactId: sql`contact_id` } });
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0 });
  }

  return NextResponse.json({ xato: "qadam noma'lum" }, { status: 400 });
}

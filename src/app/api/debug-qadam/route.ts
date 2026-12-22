import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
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

  // $returningId'SIZ: oddiy INSERT, id'ni alohida SELECT bilan
  if (qadam === "insertchat2") {
    await db.insert(chats).values({
      kind: "dm",
      title: "Debug2",
      emoji: "🙂",
      avatarColor: "#3b9bff",
      ownerId: user.id,
      description: "",
    });
    const rows = await db
      .select({ id: chats.id })
      .from(chats)
      .where(and(eq(chats.ownerId, user.id), eq(chats.title, "Debug2")))
      .limit(1);
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0, chatId: rows[0]?.id ?? 0 });
  }

  // XOM SQL INSERT (drizzle'siz) — drayver natijasi to'liq ko'rsatiladi
  if (qadam === "insertchat3") {
    const r1 = (await pool.execute(
      "insert into chats (kind, title, description, emoji, avatar_color, owner_id) values ('dm', 'Debug3', '', '🙂', '#3b9bff', ?)",
      [user.id],
    )) as unknown as Record<string, unknown>;
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0, resultKeys: Object.keys(r1 ?? {}), result: JSON.parse(JSON.stringify(r1 ?? {})) });
  }

  // XOM SQL INSERT + last_insert_id BITTA so'rovda (multi-statement tekshiruvi)
  if (qadam === "insertchat4") {
    const r1 = (await pool.execute(
      "insert into chats (kind, title, description, emoji, avatar_color, owner_id) values ('dm', 'Debug4', '', '🙂', '#3b9bff', ?)",
      [user.id],
    )) as unknown as Array<Record<string, unknown>>;
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0, isArray: Array.isArray(r1) });
  }

  // DRAIZZLE toSQL() + pool.execute — yakuniy yechim kandidati
  if (qadam === "insertchat5") {
    const qb = db.insert(chats).values({
      kind: "dm",
      title: "Debug5",
      emoji: "🙂",
      avatarColor: "#3b9bff",
      ownerId: user.id,
      description: "",
    });
    const built = qb.toSQL();
    const result = (await pool.execute(built.sql, built.params)) as unknown as Record<string, unknown>;
    return NextResponse.json({
      ok: true,
      qadam,
      ms: Date.now() - t0,
      keys: Object.keys(result ?? {}),
      lastInsertId: (result as { lastInsertId?: unknown })?.lastInsertId ?? null,
      rowsAffected: (result as { rowsAffected?: unknown })?.rowsAffected ?? null,
    });
  }

  // fullResults: true — drayver meta ma'lumotlari (lastInsertId?) tekshiruvi
  if (qadam === "insertchat6") {
    const qb = db.insert(chats).values({
      kind: "dm",
      title: "Debug6",
      emoji: "🙂",
      avatarColor: "#3b9bff",
      ownerId: user.id,
      description: "",
    });
    const built = qb.toSQL();
    const result = (await pool.execute(built.sql, built.params, { fullResults: true })) as unknown as Record<string, unknown>;
    return NextResponse.json({
      ok: true,
      qadam,
      ms: Date.now() - t0,
      keys: Object.keys(result ?? {}),
      lastInsertId: (result as { lastInsertId?: unknown })?.lastInsertId ?? null,
      rowsAffected: (result as { rowsAffected?: unknown })?.rowsAffected ?? null,
    });
  }

  // TRANZAKSIYA: begin + insert + LAST_INSERT_ID + commit (sessiya bir xil bo'lsa ishonchli)
  if (qadam === "insertchat7") {
    const qb = db.insert(chats).values({
      kind: "dm",
      title: "Debug7",
      emoji: "🙂",
      avatarColor: "#3b9bff",
      ownerId: user.id,
      description: "",
    });
    const built = qb.toSQL();
    const tx = await pool.begin();
    await tx.execute(built.sql, built.params);
    const rows = (await tx.execute("select last_insert_id() as id")) as unknown as Array<{ id: number }>;
    await tx.commit();
    return NextResponse.json({ ok: true, qadam, ms: Date.now() - t0, chatId: Number(rows?.[0]?.id ?? 0) });
  }

  return NextResponse.json({ xato: "qadam noma'lum" }, { status: 400 });
}

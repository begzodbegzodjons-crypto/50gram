import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, chats, messages } from "@/db/schema";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ chatId: string }> };

async function memberOf(chatId: string, userId: string) {
  const rows = await db.select().from(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId))).limit(1);
  return rows[0] ?? null;
}

/** Obuna bo'lish (ochiq kanal/guruh) yoki tark etish. */
export async function PUT(req: Request, ctx: Ctx) {
  const me = await requireUser();
  const { chatId } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { action?: string };
  const [chat] = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
  if (!chat) return Response.json({ error: "Chat topilmadi" }, { status: 404 });
  const member = await memberOf(chatId, me.id);

  if ((b.action ?? "join") === "join") {
    if (member) return Response.json({ ok: true, already: true });
    if (!chat.isPublic) return Response.json({ error: "Bu kanal yopiq — faqat taklif bilan kiriladi" }, { status: 403 });
    const { newId } = await import("@/lib/crypto");
    await db.insert(chatMembers).values({ id: newId(), chatId, userId: me.id, role: "member", joinedAt: new Date() });
    await db.update(chats).set({ membersCount: sql`${chats.membersCount} + 1` }).where(eq(chats.id, chatId));
    return Response.json({ ok: true, joined: true });
  }

  if (!member) return Response.json({ error: "Siz a'zo emassiz" }, { status: 403 });
  if (chat.ownerId === me.id) return Response.json({ error: "Ega kanalni tark eta olmaydi — avval o'chiring yoki egani almashtiring" }, { status: 403 });
  await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, me.id)));
  await db.update(chats).set({ membersCount: sql`GREATEST(${chats.membersCount} - 1, 0)` }).where(eq(chats.id, chatId));
  return Response.json({ ok: true, left: true });
}

/** Chatni yashirish / tark etish / butunlay o'chirish. */
export async function DELETE(req: Request, ctx: Ctx) {
  const me = await requireUser();
  const { chatId } = await ctx.params;
  const url = new URL(req.url);
  const mode = url.searchParams.get("mode") ?? "hide"; // hide | leave | destroy
  const member = await memberOf(chatId, me.id);
  if (!member) return Response.json({ error: "Siz bu chat a'zosi emassiz" }, { status: 403 });

  const [chat] = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
  const isOwner = chat?.ownerId === me.id;

  if (mode === "destroy" && isOwner) {
    await db.delete(messages).where(eq(messages.chatId, chatId));
    await db.delete(chatMembers).where(eq(chatMembers.chatId, chatId));
    await db.delete(chats).where(eq(chats.id, chatId));
    return Response.json({ ok: true, mode: "destroy", deleted: true });
  }

  if (mode === "leave" || chat?.type !== "direct") {
    await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, me.id)));
    await db.update(chats).set({ membersCount: sql`GREATEST(${chats.membersCount} - 1, 0)` }).where(eq(chats.id, chatId));
    return Response.json({ ok: true, mode: "leave" });
  }

  await db.update(chatMembers).set({ hidden: true }).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, me.id)));
  return Response.json({ ok: true, mode: "hide" });
}

/** Amallar: clear (tarixni tozalash), unhide, pin, mute. */
export async function POST(req: Request, ctx: Ctx) {
  const me = await requireUser();
  const { chatId } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { action?: string };
  const member = await memberOf(chatId, me.id);
  if (!member) return Response.json({ error: "Siz bu chat a'zosi emassiz" }, { status: 403 });
  const [chat] = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
  const isOwner = chat?.ownerId === me.id;

  // ---- Kanal/guruh boshqaruvi (ega yoki admin) ----
  const isAdmin = isOwner || member.role === "admin";

  if (b.action === "update") {
    if (!isAdmin) return Response.json({ error: "Faqat egasi yoki admin tahrirlay oladi" }, { status: 403 });
    const bb = b as { title?: string; about?: string; avatarUrl?: string; isPublic?: boolean };
    const patch: Record<string, unknown> = {};
    if (typeof bb.title === "string" && bb.title.trim()) patch.title = bb.title.trim().slice(0, 200);
    if (typeof bb.about === "string") patch.about = bb.about.slice(0, 500);
    if (typeof bb.avatarUrl === "string") patch.avatarUrl = bb.avatarUrl.slice(0, 1024);
    if (typeof bb.isPublic === "boolean") patch.isPublic = bb.isPublic;
    if (!Object.keys(patch).length) return Response.json({ error: "O'zgartirish yo'q" }, { status: 400 });
    await db.update(chats).set(patch).where(eq(chats.id, chatId));
    return Response.json({ ok: true, updated: Object.keys(patch) });
  }

  if (b.action === "promote" || b.action === "demote") {
    if (!isOwner) return Response.json({ error: "Faqat kanal/guruh egasi admin tayinlay oladi" }, { status: 403 });
    const targetId = String((b as { userId?: string }).userId ?? "");
    const role = b.action === "promote" ? "admin" : "member";
    await db.update(chatMembers).set({ role }).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, targetId)));
    return Response.json({ ok: true, role });
  }

  if (b.action === "kick") {
    if (!isAdmin) return Response.json({ error: "Faqat egasi yoki admin chiqara oladi" }, { status: 403 });
    const targetId = String((b as { userId?: string }).userId ?? "");
    if (targetId === me.id) return Response.json({ error: "O'zingizni chiqara olmaysiz" }, { status: 400 });
    const t = await memberOf(chatId, targetId);
    if (t?.role === "owner") return Response.json({ error: "Egasini chiqarib bo'lmaydi" }, { status: 403 });
    await db.delete(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, targetId)));
    await db.update(chats).set({ membersCount: sql`GREATEST(${chats.membersCount} - 1, 0)` }).where(eq(chats.id, chatId));
    return Response.json({ ok: true, kicked: targetId });
  }

  if (b.action === "members") {
    const rows = await db.select().from(chatMembers).where(eq(chatMembers.chatId, chatId)).limit(200);
    const { users: usersTbl } = await import("@/db/schema");
    const people = rows.length
      ? await db.select().from(usersTbl).where(sql`${usersTbl.id} IN (${rows.map((r) => r.userId).map((x) => sql`${x}`).reduce((a, c) => sql`${a}, ${c}` as never)})`)
      : [];
    const map = new Map(people.map((u) => [u.id, u]));
    return Response.json({
      members: rows.map((r) => {
        const u = map.get(r.userId);
        return { userId: r.userId, role: r.role, joinedAt: r.joinedAt ? new Date(r.joinedAt).toISOString() : null, name: u?.name ?? null, username: u?.username ?? null, avatarUrl: u?.avatarUrl ?? null };
      }),
      isAdmin,
      isOwner,
    });
  }

  if (b.action === "destroy") {
    if (!isOwner) return Response.json({ error: "Faqat egasi o'chira oladi" }, { status: 403 });
    await db.delete(messages).where(eq(messages.chatId, chatId));
    await db.delete(chatMembers).where(eq(chatMembers.chatId, chatId));
    await db.delete(chats).where(eq(chats.id, chatId));
    return Response.json({ ok: true, destroyed: true });
  }

  if (b.action === "clear") {
    if (chat?.type === "direct" || isOwner) {
      await db.update(messages).set({ deleted: true, body: null }).where(eq(messages.chatId, chatId));
      return Response.json({ ok: true, cleared: true });
    }
    return Response.json({ error: "Faqat chat egasi tarixni tozalay oladi" }, { status: 403 });
  }
  if (b.action === "unhide") {
    await db.update(chatMembers).set({ hidden: false }).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, me.id)));
    return Response.json({ ok: true });
  }
  if (b.action === "pin" || b.action === "unpin") {
    await db.update(chatMembers).set({ pinned: b.action === "pin" }).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, me.id)));
    return Response.json({ ok: true, pinned: b.action === "pin" });
  }
  if (b.action === "mute" || b.action === "unmute") {
    await db.update(chatMembers).set({ muted: b.action === "mute" }).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, me.id)));
    return Response.json({ ok: true, muted: b.action === "mute" });
  }
  if (b.action === "delete-message") {
    const id = String((b as { messageId?: string }).messageId ?? "");
    const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
    const msg = rows[0];
    if (!msg) return Response.json({ error: "Xabar topilmadi" }, { status: 404 });
    if (msg.senderId !== me.id && !isOwner && member.role !== "admin") {
      return Response.json({ error: "Faqat muallif yoki admin o'chira oladi" }, { status: 403 });
    }
    await db.update(messages).set({ deleted: true, body: null }).where(eq(messages.id, id));
    return Response.json({ ok: true });
  }
  return Response.json({ error: "noma'lum action" }, { status: 400 });
}

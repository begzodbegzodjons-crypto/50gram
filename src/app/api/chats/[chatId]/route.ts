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

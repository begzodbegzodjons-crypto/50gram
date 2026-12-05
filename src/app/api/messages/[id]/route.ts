import { and, eq } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { messages, reactions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { appendBlock } from "@/lib/ledger";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { text?: string; emoji?: string };

  const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
  const msg = rows[0];
  if (!msg) return Response.json({ error: "Xabar topilmadi" }, { status: 404 });

  if (body.emoji) {
    const existing = await db
      .select()
      .from(reactions)
      .where(and(eq(reactions.messageId, id), eq(reactions.userId, user.id), eq(reactions.emoji, body.emoji)))
      .limit(1);
    if (existing.length) {
      await db.delete(reactions).where(eq(reactions.id, existing[0]!.id));
      return Response.json({ ok: true, removed: body.emoji });
    }
    await insertReturning(reactions, { messageId: id, userId: user.id, emoji: body.emoji });
    const block = await appendBlock({ kind: "reaction", refId: `${id}:${user.id}`, payload: { emoji: body.emoji } }).catch(() => null);
    return Response.json({ ok: true, added: body.emoji, block: block ? { height: block.height } : null });
  }

  if (msg.senderId !== user.id) return Response.json({ error: "Faqat o'z xabaringizni tahrirlay olasiz" }, { status: 403 });
  const text = (body.text ?? "").trim();
  if (!text) return Response.json({ error: "Matn bo'sh" }, { status: 400 });
  const [updated] = await updateReturning(messages, { body: text, edited: true }, eq(messages.id, id));
  return Response.json({ message: updated });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { id } = await ctx.params;
  const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
  const msg = rows[0];
  if (!msg) return Response.json({ error: "Xabar topilmadi" }, { status: 404 });
  if (msg.senderId !== user.id) return Response.json({ error: "Ruxsat yo'q" }, { status: 403 });

  // Zanjirdagi yozuv o'chmaydi — faqat belgilanadi (immutable ledger)
  await db.update(messages).set({ deleted: true, body: null }).where(eq(messages.id, id));
  const block = await appendBlock({ kind: "chat", refId: id, payload: { event: "message.deleted" } }).catch(() => null);
  return Response.json({ ok: true, sealed: Boolean(block), height: block?.height ?? null });
}

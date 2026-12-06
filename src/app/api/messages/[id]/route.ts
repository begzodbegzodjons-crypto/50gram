import { and, eq } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { messages, reactions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { enqueueJob } from "@/lib/jobs";
import { apiErrorByCode } from "@/lib/api-error";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { text?: string; emoji?: string };

  const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
  const msg = rows[0];
  if (!msg) return apiErrorByCode("Xabar topilmadi", "NOT_FOUND");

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
    // Muhr navbatdan keyin qo'yiladi (async) — height keyinchalik to'ladi
    const queued = await enqueueJob({ kind: "ledger.append", payload: { kind: "reaction", refId: `${id}:${user.id}`, emoji: body.emoji } });
    return Response.json({ ok: true, added: body.emoji, block: queued ? { height: null } : null });
  }

  if (msg.senderId !== user.id) return apiErrorByCode("Faqat o'z xabaringizni tahrirlay olasiz", "FORBIDDEN");
  const text = (body.text ?? "").trim();
  if (!text) return apiErrorByCode("Matn bo'sh", "VALIDATION_ERROR");
  const [updated] = await updateReturning(messages, { body: text, edited: true }, eq(messages.id, id));
  return Response.json({ message: updated });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  const { id } = await ctx.params;
  const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
  const msg = rows[0];
  if (!msg) return apiErrorByCode("Xabar topilmadi", "NOT_FOUND");
  if (msg.senderId !== user.id) return apiErrorByCode("Faqat o'z xabaringizni boshqara olasiz", "FORBIDDEN");

  // Zanjirdagi yozuv o'chmaydi — faqat belgilanadi (immutable ledger)
  await db.update(messages).set({ deleted: true, body: null }).where(eq(messages.id, id));
  const queued = await enqueueJob({ kind: "ledger.append", payload: { kind: "chat", refId: id, event: "message.deleted" } });
  return Response.json({ ok: true, sealed: queued, height: null });
}

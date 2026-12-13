import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Guruh/kanal amallari: nom o'zgartirish, egani almashtirish, admin qo'shish/olish,
 * muzlatish, yopish, username bo'shatish. Har biri jurnalga yoziladi.
 */
export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const chatId = Number(id);
  if (!Number.isInteger(chatId)) return fail("Noto'g'ri ID");

  let body: { op?: string; reason?: string; title?: string; userId?: number };
  try {
    body = (await request.json()) as { op?: string; reason?: string; title?: string; userId?: number };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const op = String(body.op ?? "");
  const reason = String(body.reason ?? "").slice(0, 280);

  try {
    const chat = await prisma.chat.findUnique({ where: { id: chatId }, select: { id: true, title: true, username: true, ownerId: true } });
    if (!chat) return fail("Topilmadi", 404);

    switch (op) {
      case "nom_ozgartirish": {
        const title = String(body.title ?? "").trim().slice(0, 140);
        if (title.length < 2) return fail("Nom kamida 2 belgi");
        await prisma.chat.update({ where: { id: chatId }, data: { title } });
        break;
      }
      case "ega_almashtirish": {
        const userId = Number(body.userId ?? 0);
        const member = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId } } });
        if (!member) return fail("Bu foydalanuvchi a'zo emas");
        await prisma.chat.update({ where: { id: chatId }, data: { ownerId: userId } });
        await prisma.chatMember.update({ where: { chatId_userId: { chatId, userId } }, data: { role: "egasi" } });
        if (chat.ownerId && chat.ownerId !== userId) {
          const old = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId: chat.ownerId } } });
          if (old && old.role === "egasi") await prisma.chatMember.update({ where: { chatId_userId: { chatId, userId: chat.ownerId } }, data: { role: "admin" } });
        }
        break;
      }
      case "admin_qoshish": {
        const userId = Number(body.userId ?? 0);
        const member = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId } } });
        if (!member) return fail("Bu foydalanuvchi a'zo emas");
        await prisma.chatMember.update({ where: { chatId_userId: { chatId, userId } }, data: { role: "admin" } });
        break;
      }
      case "admin_olish": {
        const userId = Number(body.userId ?? 0);
        const member = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId } } });
        if (!member) return fail("A'zo topilmadi");
        if (chat.ownerId === userId) return fail("Egasini roldan olib bo'lmaydi — avval egasini o'zgartiring");
        await prisma.chatMember.update({ where: { chatId_userId: { chatId, userId } }, data: { role: "azo" } });
        break;
      }
      case "muzlatish": {
        if (!reason) return fail("REASON_REQUIRED");
        await prisma.chatModeration.upsert({
          where: { chatId },
          create: { chatId, state: "muzlatilgan", reason, updatedAt: new Date() },
          update: { state: "muzlatilgan", reason, updatedAt: new Date() },
        });
        break;
      }
      case "yopish": {
        if (!reason) return fail("REASON_REQUIRED");
        await prisma.chatModeration.upsert({
          where: { chatId },
          create: { chatId, state: "yopilgan", reason, updatedAt: new Date() },
          update: { state: "yopilgan", reason, updatedAt: new Date() },
        });
        break;
      }
      case "ochish": {
        await prisma.chatModeration.deleteMany({ where: { chatId } });
        break;
      }
      case "username_boshlash": {
        if (!chat.username) return fail("Bu chatda username yo'q");
        await prisma.chat.update({ where: { id: chatId }, data: { username: null } });
        break;
      }
      default:
        return fail("Noma'lum amal");
    }

    await audit({ action: `chat_${op}`, targetType: "chat", targetId: chatId, reason, details: { title: chat.title }, request });
    return ok({ done: true, op });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

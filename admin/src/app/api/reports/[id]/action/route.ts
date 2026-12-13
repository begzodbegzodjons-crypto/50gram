import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Op = "korish" | "yechish" | "rad" | "kontent_ochirish" | "ogohlantirish" | "mute_1h" | "mute_1d" | "ban_7d" | "ban_doimiy";

/**
 * Shikoyat amallari: ko'rishga olish, kontentni o'chirish, ogohlantirish/ovozsiz/blok,
 * yechilgan/rad deb belgilash. Har bir amal jurnalga yoziladi.
 */
export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const reportId = Number(id);
  if (!Number.isInteger(reportId)) return fail("Noto'g'ri ID");

  let body: { op?: string; reason?: string };
  try {
    body = (await request.json()) as { op?: string; reason?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const op = String(body.op ?? "") as Op;
  const reason = String(body.reason ?? "").slice(0, 280);
  const now = new Date();

  try {
    const report = await prisma.report.findUnique({ where: { id: reportId } });
    if (!report) return fail("Shikoyat topilmadi", 404);
    const targetUserId =
      report.targetType === "user"
        ? report.targetId
        : report.targetType === "message"
          ? (await prisma.message.findUnique({ where: { id: report.targetId }, select: { senderId: true } }))?.senderId
          : report.targetType === "reel"
            ? (await prisma.reel.findUnique({ where: { id: report.targetId }, select: { userId: true } }))?.userId
            : report.targetType === "story"
              ? (await prisma.story.findUnique({ where: { id: report.targetId }, select: { userId: true } }))?.userId
              : report.targetType === "live"
                ? (await prisma.liveStream.findUnique({ where: { id: report.targetId }, select: { hostId: true } }))?.hostId
                : undefined;

    let resolution = "";
    switch (op) {
      case "korish":
        await prisma.report.update({ where: { id: reportId }, data: { status: "korilmoqda" } });
        break;
      case "yechish":
        resolution = reason || "Yechilgan";
        await prisma.report.update({ where: { id: reportId }, data: { status: "yechilgan", resolution, resolvedAt: now } });
        break;
      case "rad":
        resolution = reason || "Asossiz deb rad etildi";
        await prisma.report.update({ where: { id: reportId }, data: { status: "rad", resolution, resolvedAt: now } });
        break;
      case "kontent_ochirish": {
        if (report.targetType === "message") {
          await prisma.message.update({ where: { id: report.targetId }, data: { deleted: true } }).catch(() => undefined);
        } else if (report.targetType === "reel") {
          await prisma.reel.update({ where: { id: report.targetId }, data: { status: "ochirilgan" } }).catch(() => undefined);
        } else if (report.targetType === "story") {
          await prisma.story.update({ where: { id: report.targetId }, data: { status: "ochirilgan" } }).catch(() => undefined);
        } else if (report.targetType === "live") {
          const stream = await prisma.liveStream.findUnique({ where: { id: report.targetId }, select: { chatId: true } });
          if (stream) {
            await prisma.liveStream.update({ where: { id: report.targetId }, data: { status: "tugadi", endedAt: now } }).catch(() => undefined);
            await prisma.chat.update({ where: { id: stream.chatId }, data: { isLive: false } }).catch(() => undefined);
          }
        } else {
          return fail("Bu turdagi kontent o'chirilmaydi — foydalanuvchi ustida amal qo'llang");
        }
        resolution = `Kontent o'chirildi${reason ? ": " + reason : ""}`;
        await prisma.report.update({ where: { id: reportId }, data: { status: "yechilgan", resolution, resolvedAt: now } });
        break;
      }
      case "ogohlantirish":
      case "mute_1h":
      case "mute_1d":
      case "ban_7d":
      case "ban_doimiy": {
        if (!targetUserId) return fail("Ob'ekt foydalanuvchisi topilmadi");
        if (!reason) return fail("REASON_REQUIRED");
        if (op === "ogohlantirish") {
          await prisma.userWarning.create({ data: { userId: targetUserId, reason: `Shikoyat #${reportId}: ${reason}` } });
          resolution = `Foydalanuvchi ogohlantirildi: ${reason}`;
        } else {
          const expires = op === "mute_1h" ? new Date(now.getTime() + 3_600_000) : op === "mute_1d" ? new Date(now.getTime() + 86_400_000) : op === "ban_7d" ? new Date(now.getTime() + 7 * 86_400_000) : null;
          await prisma.userBan.create({
            data: { userId: targetUserId, kind: op.startsWith("mute") ? "mute" : "ban", reason: `Shikoyat #${reportId}: ${reason}`, expiresAt: expires, active: true },
          });
          resolution = op.startsWith("mute") ? `Ovozsiz (${op === "mute_1h" ? "1 soat" : "1 kun"})` : op === "ban_7d" ? "7 kun blok" : "Doimiy blok";
          if (op === "ban_doimiy" || op === "ban_7d") {
            await prisma.sessionRevocation.upsert({ where: { userId: targetUserId }, create: { userId: targetUserId, revokedBefore: now, updatedAt: now }, update: { revokedBefore: now, updatedAt: now } });
          }
        }
        await prisma.report.update({ where: { id: reportId }, data: { status: "yechilgan", resolution, resolvedAt: now } });
        break;
      }
      default:
        return fail("Noma'lum amal");
    }

    await audit({ action: `report_${op}`, targetType: "report", targetId: reportId, reason, details: { targetType2: report.targetType, targetId2: report.targetId }, request });
    return ok({ done: true, op, resolution });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

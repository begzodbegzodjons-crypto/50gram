import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Ops =
  | "ogohlantirish"
  | "mute_1h"
  | "mute_1d"
  | "ban_7d"
  | "ban_doimiy"
  | "unban"
  | "sessiya_uzish"
  | "parol_tiklash"
  | "hisob_ochirish";

/**
 * Foydalanuvchi ustida barcha amallar BITTA joyda.
 * Har bir amal admin_logs'ga yoziladi. Bloklar user_bans'ga (messenger kirishda tekshiradi).
 */
export async function POST(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0) return fail("Noto'g'ri ID");

  let body: { op?: string; reason?: string; password?: string };
  try {
    body = (await request.json()) as { op?: string; reason?: string; password?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const op = String(body.op ?? "") as Ops;
  const reason = String(body.reason ?? "").slice(0, 280);
  const now = new Date();

  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, username: true } });
    if (!user) return fail("Foydalanuvchi topilmadi", 404);

    switch (op) {
      case "ogohlantirish": {
        if (!reason) return fail("REASON_REQUIRED");
        await prisma.userWarning.create({ data: { userId, reason } });
        break;
      }
      case "mute_1h":
      case "mute_1d": {
        if (!reason) return fail("REASON_REQUIRED");
        const expires = new Date(now.getTime() + (op === "mute_1h" ? 60 * 60_000 : 24 * 60 * 60_000));
        await prisma.userBan.create({ data: { userId, kind: "mute", reason, expiresAt: expires, active: true } });
        break;
      }
      case "ban_7d":
      case "ban_doimiy": {
        if (!reason) return fail("REASON_REQUIRED");
        const expires = op === "ban_7d" ? new Date(now.getTime() + 7 * 24 * 60 * 60_000) : null;
        await prisma.userBan.create({ data: { userId, kind: "ban", reason, expiresAt: expires, active: true } });
        // Doimiy blokda sessiyalarni ham uzamiz (mudrolik uchun)
        await prisma.sessionRevocation.upsert({
          where: { userId },
          create: { userId, revokedBefore: now, updatedAt: now },
          update: { revokedBefore: now, updatedAt: now },
        });
        break;
      }
      case "unban": {
        await prisma.userBan.updateMany({ where: { userId, active: true }, data: { active: false, liftedAt: now } });
        break;
      }
      case "sessiya_uzish": {
        await prisma.sessionRevocation.upsert({
          where: { userId },
          create: { userId, revokedBefore: now, updatedAt: now },
          update: { revokedBefore: now, updatedAt: now },
        });
        break;
      }
      case "parol_tiklash": {
        const password = String(body.password ?? "");
        if (password.length < 8) return fail("Parol kamida 8 belgi bo'lishi kerak");
        const salt = randomSalt();
        const hash = pbkdf2(password, salt);
        await prisma.user.update({ where: { id: userId }, data: { passwordHash: `pbkdf2$25000$${salt}$${hash}` } });
        // Barcha sessiyalarni uzamiz — eski parol bilan qolgan qurilmalar chiqadi
        await prisma.sessionRevocation.upsert({
          where: { userId },
          create: { userId, revokedBefore: now, updatedAt: now },
          update: { revokedBefore: now, updatedAt: now },
        });
        break;
      }
      case "hisob_ochirish": {
        // Mavjud FK'lar CASCADE/SET NULL bilan xabarlar va a'zoliklarni tozalaydi;
        // admin jadvallari (ban/ogohlantirish/IP tarixi) ham tozalanadi.
        await prisma.userBan.deleteMany({ where: { userId } });
        await prisma.userWarning.deleteMany({ where: { userId } });
        await prisma.userIpHistory.deleteMany({ where: { userId } });
        await prisma.sessionRevocation.deleteMany({ where: { userId } });
        await prisma.appeal.deleteMany({ where: { userId } });
        await prisma.broadcastDelivery.deleteMany({ where: { userId } });
        await prisma.user.delete({ where: { id: userId } });
        break;
      }
      default:
        return fail("Noma'lum amal");
    }

    await audit({
      action: `user_${op}`,
      targetType: "user",
      targetId: userId,
      reason,
      details: { username: user.username, name: user.name, op },
      request,
    });

    return ok({ done: true, op });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

/* ---- PBKDF2 (messenger bilan bir xil format: pbkdf2$25000$salt$hash) ---- */
import { pbkdf2Sync, randomBytes } from "node:crypto";

function randomSalt(): string {
  return randomBytes(16).toString("hex");
}

function pbkdf2(password: string, salt: string): string {
  return pbkdf2Sync(password, salt, 25_000, 32, "sha256").toString("hex");
}

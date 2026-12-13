import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$/;

/** Bloklangan IP'lar ro'yxati. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const rows = await prisma.blockedIp.findMany({ orderBy: { id: "desc" }, take: 500 });
  return ok({ rows: rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString() })) });
}

/** IP bloklash (messenger kirishda tekshiriladi). */
export async function POST(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  let body: { ip?: string; reason?: string };
  try {
    body = (await request.json()) as { ip?: string; reason?: string };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const ip = String(body.ip ?? "").trim();
  const reason = String(body.reason ?? "").slice(0, 280);
  if (!IP_RE.test(ip)) return fail("Noto'g'ri IP format (masalan: 84.54.12.34)");
  await prisma.blockedIp.upsert({ where: { ip }, create: { ip, reason }, update: { reason } });
  await audit({ action: "ip_blok", targetType: "ip", targetId: ip, reason, request });
  return ok({ done: true });
}

/** Blokdan olish. */
export async function DELETE(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const ip = (new URL(request.url).searchParams.get("ip") ?? "").trim();
  if (!ip) return fail("IP ko'rsatilmagan");
  await prisma.blockedIp.deleteMany({ where: { ip } });
  await audit({ action: "ip_blok_olish", targetType: "ip", targetId: ip, request });
  return ok({ done: true });
}

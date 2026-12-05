import { requireUser } from "@/lib/auth";
import { blockUser, listBlocked, unblockUser } from "@/lib/blocks";
import { users } from "@/db/schema";
import { db } from "@/db";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await requireUser();
  const list = await listBlocked(me.id);
  return Response.json({ blocked: list, count: list.length });
}

export async function POST(req: Request) {
  const me = await requireUser();
  const b = (await req.json().catch(() => ({}))) as { userId?: string; reason?: string };
  const target = String(b.userId ?? "");
  if (!target) return Response.json({ error: "userId kerak" }, { status: 400 });
  const exists = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, target)).limit(1);
  if (!exists.length) return Response.json({ error: "Foydalanuvchi topilmadi" }, { status: 404 });
  if (target === me.id) return Response.json({ error: "O'zingizni bloklay olmaysiz" }, { status: 400 });
  await blockUser(me.id, target, b.reason);
  return Response.json({ ok: true, blocked: true, name: exists[0]!.name });
}

export async function DELETE(req: Request) {
  const me = await requireUser();
  const b = (await req.json().catch(() => ({}))) as { userId?: string };
  const target = String(b.userId ?? "");
  if (!target) return Response.json({ error: "userId kerak" }, { status: 400 });
  await unblockUser(me.id, target);
  return Response.json({ ok: true, blocked: false });
}

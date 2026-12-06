import { and, desc, eq } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { chatMembers, messages, posts, sessions, users } from "@/db/schema";
import { destroySession, publicUser, requireUser } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import { enqueueJob } from "@/lib/jobs";
import { DEFAULT_SETTINGS, mergeSettings } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await requireUser();
  const sessionRows = await db
    .select()
    .from(sessions)
    .where(eq(sessions.userId, user.id))
    .orderBy(desc(sessions.createdAt))
    .limit(8);

  return Response.json({
    settings: mergeSettings(user.settings),
    defaults: DEFAULT_SETTINGS,
    profile: publicUser(user),
    sessions: sessionRows.map((s) => ({
      id: s.id,
      device: s.device,
      region: s.region,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
    })),
  });
}

export async function PATCH(req: Request) {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const nextSettings = mergeSettings({ ...(user.settings as object), ...((body.settings as object) ?? {}) });

  const patch: Partial<typeof users.$inferInsert> = { settings: nextSettings as unknown as Record<string, unknown> };

  for (const key of ["name", "bio", "city", "avatarUrl", "coverUrl", "phone", "email"] as const) {
    if (typeof body[key] === "string") patch[key] = body[key] as string;
  }

  // Profil rasmi yangilansa — lentada ko'rsatish uchun vaqt belgilanadi
  if (typeof body.avatarUrl === "string" && body.avatarUrl.trim() && body.avatarUrl !== user.avatarUrl) {
    patch.avatarUpdatedAt = new Date();
  }

  if (typeof body.username === "string") {
    const uname = body.username.trim().toLowerCase().replace(/^@/, "");
    if (!/^[a-z0-9_]{3,24}$/.test(uname)) return Response.json({ error: "Login formati noto'g'ri" }, { status: 400 });
    const clash = await db.select({ id: users.id }).from(users).where(eq(users.username, uname)).limit(1);
    if (clash.length && clash[0]!.id !== user.id) return Response.json({ error: "Bu login band" }, { status: 409 });
    patch.username = uname;
  }

  if (typeof body.newPassword === "string" && body.newPassword.length >= 6) {
    const ok = await verifyPassword(String(body.currentPassword ?? ""), user.passwordHash);
    if (!ok) return Response.json({ error: "Joriy parol noto'g'ri" }, { status: 403 });
    patch.passwordHash = await hashPassword(body.newPassword);
  }

  const [updated] = await updateReturning(users, patch, eq(users.id, user.id));
  // TASK 1 (Spider Mesh): profil yangilanishi — oddiy DB yozuvi manba (ledger YO'Q)

  return Response.json({ user: { ...publicUser(updated!), settings: nextSettings }, settings: nextSettings });
}

export async function DELETE(req: Request) {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { sessionId?: string };
  if (body.sessionId) {
    await db.delete(sessions).where(and(eq(sessions.id, body.sessionId), eq(sessions.userId, user.id)));
    return Response.json({ ok: true, revoked: body.sessionId });
  }

  // Yuqori riskli hodisa (HISOBDAN O'CHIRISH) — audit NAVBATDA QOLADI (async; navbat yo'q bo'lsa warn log, request yiqilmaydi)
  await enqueueJob({ kind: "ledger.append", payload: { kind: "system", refId: user.id, event: "account.deleted", username: user.username } });
  await db.delete(messages).where(eq(messages.senderId, user.id));
  await db.delete(posts).where(eq(posts.authorId, user.id));
  await db.delete(chatMembers).where(eq(chatMembers.userId, user.id));
  await db.delete(sessions).where(eq(sessions.userId, user.id));
  await db.delete(users).where(eq(users.id, user.id));
  await destroySession();

  return Response.json({ ok: true });
}

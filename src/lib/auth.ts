import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { sessions, users } from "@/db/schema";

export const SESSION_COOKIE = "gram50_session";
export const SESSION_TTL_DAYS = 30;

export type CurrentUser = typeof users.$inferSelect;

export async function createSession(userId: string, device?: string) {
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 864e5);
  const [row] = await insertReturning(sessions, { userId, expiresAt, device: device ?? "web", region: "Tashkent · CF-Edge" });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, row!.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return row!;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, token));
  jar.delete(SESSION_COOKIE);
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await db
    .select({ user: users, session: sessions })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, token))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.session.expiresAt.getTime() < Date.now()) {
    await db.delete(sessions).where(eq(sessions.id, token));
    return null;
  }
  return row.user;
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  return user;
}

export function publicUser(u: CurrentUser) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    avatarUrl: u.avatarUrl,
    coverUrl: u.coverUrl,
    bio: u.bio,
    city: u.city,
    verified: u.verified,
    premium: u.premium,
    owner: u.owner,
    phoneVerified: u.phoneVerified,
    migrated: u.migrated,
    status: u.status,
    lastSeen: u.lastSeen ? new Date(u.lastSeen).toISOString() : null,
    settings: (u.settings ?? {}) as Record<string, unknown>,
    createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString(),
  };
}

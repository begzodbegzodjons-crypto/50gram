/**
 * 50gram — Arzon deterministik takliflar (4-bosqich, TASK 3).
 * ORDER BY RAND() to'liq skan + sort qiladi (1M user'da o'lim).
 * O'rniga: tasodifiy pivot ID atrofidagi indeksli oyna + o'rash.
 */
import { and, asc, gt, ne, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

export async function suggestedUsers(opts: {
  userId: string;
  excludeIds?: string[];
  limit?: number;
}) {
  const limit = Math.min(Math.max(opts.limit ?? 12, 1), 24);
  const exclude = Array.from(new Set([opts.userId, ...(opts.excludeIds ?? [])]));
  // tasodifiy lekin deterministik pivot — CHAR(36) ID maydonida leksik oyna
  const pivot = crypto.randomUUID();

  const whereParts = [ne(users.id, opts.userId), gt(users.id, pivot)];
  if (exclude.length > 0) whereParts.push(notInArray(users.id, exclude));

  let rows = await db
    .select({
      id: users.id,
      username: users.username,
      name: users.name,
      avatarUrl: users.avatarUrl,
      verified: users.verified,
      premium: users.premium,
      status: users.status,
      bio: users.bio,
      city: users.city,
    })
    .from(users)
    .where(and(...whereParts))
    .orderBy(asc(users.id))
    .limit(limit);

  if (rows.length < limit) {
    const wrapWhere =
      exclude.length > 0
        ? and(ne(users.id, opts.userId), notInArray(users.id, exclude))
        : ne(users.id, opts.userId);

    const extra = await db
      .select({
        id: users.id,
        username: users.username,
        name: users.name,
        avatarUrl: users.avatarUrl,
        verified: users.verified,
        premium: users.premium,
        status: users.status,
        bio: users.bio,
        city: users.city,
      })
      .from(users)
      .where(wrapWhere)
      .orderBy(asc(users.id))
      .limit(limit - rows.length);

    rows = [...rows, ...extra];
  }

  return rows;
}

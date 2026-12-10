import { db } from "@/db";
import { users } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { ensureSeed } from "@/db/seed";
import { verifyPassword } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** VAQTINCHALIK diagnostika (keyin o'chiriladi). */
export async function GET() {
  const steps: Array<{ step: string; ok: boolean; error?: string; data?: unknown }> = [];

  const run = async (name: string, fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      steps.push({ step: name, ok: true });
    } catch (e) {
      steps.push({ step: name, ok: false, error: String((e as Error)?.message ?? e).slice(0, 600) });
    }
  };

  await run("1-select1", () => db.execute(sql`select 1`));
  await run("2-users-full", () => db.select().from(users).limit(2));
  await run("3-users-partial", () =>
    db.select({ id: users.id, username: users.username, verified: users.verified }).from(users).limit(2),
  );
  await run("4-users-eq", () => db.select().from(users).where(eq(users.username, "ismoil")).limit(1));
  await run("5-users-sql", () => db.select().from(users).where(sql`${users.username} = ${"ismoil"}`).limit(1));
  await run("6-verify", async () => {
    const rows = await db.select().from(users).where(eq(users.username, "ismoil")).limit(1);
    if (!rows[0]) return "user topilmadi";
    return { verify: verifyPassword("50gram", rows[0].passwordHash) };
  });
  await run("7-emoji-full-row", async () => {
    const rows = await db.select().from(users);
    return rows.map((r) => `${r.username}:${r.emoji.length}`).join(",");
  });

  const okCount = steps.filter((s) => s.ok).length;
  return Response.json(
    { allOk: okCount === steps.length, steps },
    { headers: { "Cache-Control": "no-store" } },
  );
}

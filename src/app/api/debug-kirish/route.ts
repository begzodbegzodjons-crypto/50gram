import { db } from "@/db";
import { users } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { ensureSeed } from "@/db/seed";
import { verifyPassword, getSessionUser } from "@/lib/auth";
import { getSeedDiagnostics } from "@/db/seed";

export const dynamic = "force-dynamic";

/** VAQTINCHALIK diagnostika (keyin o'chiriladi). */
export async function GET() {
  const steps: Array<{ step: string; ok: boolean; error?: string; data?: string }> = [];

  const run = async (name: string, fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      steps.push({ step: name, ok: true, data: typeof data === "string" ? data.slice(0, 120) : undefined });
    } catch (e) {
      steps.push({ step: name, ok: false, error: String((e as Error)?.message ?? e).slice(0, 600) });
    }
  };

  await run("0-ensureSeed", async () => {
    await ensureSeed();
    return "seed promise resolved";
  });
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
  await run("8-kirish-exact-select", () =>
    db
      .select({
        id: users.id,
        username: users.username,
        name: users.name,
        emoji: users.emoji,
        avatarColor: users.avatarColor,
        bio: users.bio,
        verified: users.verified,
      })
      .from(users),
  );
  await run("9-getSessionUser-noDemo", async () => {
    const u = await getSessionUser({ allowDemo: false });
    return u ? `user:${u.username}` : "null (cookie yo'q)";
  });
  await run("10-getSessionUser-demo", async () => {
    const u = await getSessionUser();
    return u ? `user:${u.username}` : "null";
  });
  await run("11-seed-state", async () => {
    const { seedState } = await import("@/db/schema");
    const rows = await db.select().from(seedState);
    return rows.map((r) => `${r.id}:${r.status}`).join(",");
  });

  // Burst test: 20 ta ketma-ket so'rov — throttling xususiyatini o'lchash
  await run("12-burst-20", async () => {
    let ok = 0;
    const errors: string[] = [];
    for (let i = 0; i < 20; i++) {
      try {
        await db.execute(sql`select 1`);
        ok++;
      } catch (e) {
        let msg = "";
        let cur: unknown = e;
        for (let d2 = 0; cur && d2 < 4; d2++) {
          msg += " -> " + String((cur as Error)?.message ?? cur).slice(0, 160);
          cur = (cur as Error)?.cause;
        }
        errors.push(msg);
      }
    }
    return `ok=${ok}/20 errors=${JSON.stringify(errors.slice(0, 3))}`;
  });

  // Raw drayver testi — aniq xato kodini olish (cause zanjiri bilan)
  await run("13-raw-claim", async () => {
    const { pool } = await import("@/db");
    const raw = pool as unknown as { execute: (q: string, args?: unknown, opts?: { fullResult?: boolean }) => Promise<{ rows: unknown[]; rowsAffected: number | null; lastInsertId: string | null }>; };
    try {
      const res = await raw.execute(
        "insert into seed_state (id, status, updated_at) values (?, ?, ?) on duplicate key update status = if(status = 'mukammal' or updated_at < now(3) - interval 180 second, 'jarayonda', status), updated_at = if(status = 'mukammal' or updated_at < now(3) - interval 180 second, now(3), updated_at)",
        [1, "jarayonda", new Date()],
        { fullResult: true },
      );
      return `rowsAffected=${res.rowsAffected} lastInsertId=${res.lastInsertId}`;
    } catch (e) {
      const parts: string[] = [];
      let cur: unknown = e;
      for (let d2 = 0; cur && d2 < 5; d2++) {
        const err = cur as { message?: string; status?: number; code?: string; cause?: unknown };
        parts.push(`[${err.status ?? err.code ?? "?"}] ${String(err.message ?? cur).slice(0, 200)}`);
        cur = err.cause;
      }
      throw new Error(parts.join(" || "));
    }
  });

  const okCount = steps.filter((s) => s.ok).length;
  const seedDiag = getSeedDiagnostics();
  return Response.json(
    { allOk: okCount === steps.length, seed: seedDiag, steps },
    { headers: { "Cache-Control": "no-store" } },
  );
}

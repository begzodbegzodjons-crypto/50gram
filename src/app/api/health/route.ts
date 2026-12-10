import { db } from "@/db";
import { count, sql } from "drizzle-orm";
import { users } from "@/db/schema";

export const dynamic = "force-dynamic";

/** Health check: TiDB ulanishi. Deploy gate buni tekshiradi. */
export async function GET() {
  const start = Date.now();
  try {
    await db.execute(sql`select 1`);
    let usersTotal = 0;
    try {
      const rows = await db.select({ total: count() }).from(users);
      usersTotal = Number(rows[0]?.total ?? 0);
    } catch {
      // jadvallar hali yaratilmagan bo'lsa ham health ok
    }
    return Response.json(
      { ok: true, db: "tidb", users: usersTotal, dbMs: Date.now() - start },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { ok: false, error: String(error).slice(0, 200), dbMs: Date.now() - start },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

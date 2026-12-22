import { db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

/**
 * Health check — deploy gate tekshiradi.
 * MAXFIYLIK: javobda infratuzilma nomlari (baza turi, dasturchi stack'i) YO'Q —
 * bu ommaviy endpoint, biznes tizimi haqida hech qanday izoh bermaydi.
 */
export async function GET() {
  const start = Date.now();
  try {
    await db.execute(sql`select 1`);
    return Response.json(
      { ok: true, dbMs: Date.now() - start },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { ok: false, dbMs: Date.now() - start },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

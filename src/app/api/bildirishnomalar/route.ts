import { NextResponse } from "next/server";
import { pool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { broadcastsForUser, recordBroadcastDelivery } from "@/lib/admin-bridge";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" } as const;

/**
 * OMMVIY XABARLAR (admin panel → ilova ichida rasmiy bildirishnoma).
 * GET: foydalanuvchiga tegishli xabarlar + yetkazish yozuvi.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const user = await getSessionUser({ allowDemo: false });
  if (!user) return NextResponse.json({ ok: false, xato: "Kirish talab qilinadi" }, { status: 401, headers: noStore });

  const url = new URL(request.url);
  const since = Number(url.searchParams.get("since") ?? 0) || 0;

  const rows = await broadcastsForUser(user.id, new Date(user.createdAt), false);
  const list = rows.filter((row) => row.id > since);
  if (list.length > 0) {
    await recordBroadcastDelivery(
      user.id,
      list.map((row) => row.id),
    );
  }

  return NextResponse.json(
    {
      ok: true,
      broadcasts: list.map((row) => ({ id: row.id, title: row.title, body: row.body, ts: row.createdAt })),
      cursor: rows[0]?.id ?? since,
    },
    { headers: noStore },
  );
}

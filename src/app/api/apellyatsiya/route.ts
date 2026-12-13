import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { pool } from "@/db";
import { APPEAL_COOKIE, getSessionUser, parseAppealTicket } from "@/lib/auth";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" } as const;

/** Kim apellyatsiya yuborayotganini aniqlash: sessiya YOKI blok ekran bileti. */
async function appealUserId(): Promise<number | null> {
  const user = await getSessionUser({ allowDemo: false });
  if (user) return user.id;
  try {
    const store = await cookies();
    return parseAppealTicket(store.get(APPEAL_COOKIE)?.value);
  } catch {
    return null;
  }
}

/** Bloklangan foydalanuvchi apellyatsiyasi (admin panel javob beradi). */
export async function GET(): Promise<NextResponse> {
  const userId = await appealUserId();
  if (!userId) return NextResponse.json({ ok: false, xato: "Kirish talab qilinadi" }, { status: 401, headers: noStore });
  try {
    const rows = (await pool.execute(
      "select id, message, reply, status, unix_timestamp(created_at) ts, unix_timestamp(replied_at) rts from appeals where user_id = ? order by id desc limit 5",
      [userId],
    )) as unknown as Array<Record<string, unknown>>;
    return NextResponse.json(
      {
        ok: true,
        appeals: (rows ?? []).map((row) => ({
          id: Number(row.id),
          message: String(row.message ?? ""),
          reply: row.reply ? String(row.reply) : null,
          status: String(row.status ?? ""),
          createdAt: Number(row.ts ?? 0),
          repliedAt: Number(row.rts ?? 0),
        })),
      },
      { headers: noStore },
    );
  } catch {
    return NextResponse.json({ ok: true, appeals: [] }, { headers: noStore });
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: { message?: string };
  try {
    body = (await request.json()) as { message?: string };
  } catch {
    body = {};
  }
  const message = String(body.message ?? "").trim().slice(0, 2000);

  const userId = await appealUserId();
  if (!userId) return NextResponse.json({ ok: false, xato: "Kirish talab qilinadi" }, { status: 401, headers: noStore });
  if (message.length < 10) {
    return NextResponse.json({ ok: false, xato: "Murojaat kamida 10 belgidan iborat bo'lishi kerak" }, { status: 400, headers: noStore });
  }

  try {
    // Bir foydalanuvchi bir vaqtda 1 ta ochiq apellyatsiya
    const existing = (await pool.execute("select id from appeals where user_id = ? and status in ('ochiq','javob') limit 1", [userId])) as unknown as Array<Record<string, unknown>>;
    if ((existing?.length ?? 0) > 0) {
      return NextResponse.json({ ok: false, xato: "Sizda allaqachon ochiq apellyatsiya bor — javob kuting" }, { status: 409, headers: noStore });
    }
    const inserted = (await pool.execute("insert into appeals (user_id, message, status) values (?, ?, 'ochiq')", [userId, message], { fullResult: true })) as unknown as {
      lastInsertId?: number | string | null;
    };
    return NextResponse.json({ ok: true, id: Number(inserted?.lastInsertId ?? 0) }, { headers: noStore });
  } catch {
    return NextResponse.json({ ok: false, xato: "Apellyatsiya saqlanmadi — keyinroq urinib ko'ring" }, { status: 500, headers: noStore });
  }
}

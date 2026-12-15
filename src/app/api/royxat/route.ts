import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, pool, withReadRetry } from "@/db";
import { users } from "@/db/schema";
import { relativeRedirect } from "@/lib/http";
import {
  PASSWORDLESS_HASH,
  SESSION_COOKIE,
  createRegisterTicket,
  generateVerifyCode,
  normalizePhone,
  sessionCookieOptions,
  sessionToken,
  verifyRegisterTicket,
} from "@/lib/auth";
import { getActiveRestriction, getClientGeo, isIpBlocked, logIpHistory } from "@/lib/admin-bridge";

// Ish maydoni (saved chat + xizmat suhbati) bu so'rovda yaratilmaydi —
// Workers bepul rejasida 10ms CPU limit bor va u 1102 "server xatoligi"ni
// beradi. (app)/layout.tsx ensureWorkspaceLazy() bilan birinchi renderda
// yaratadi (idempotent + isolate keshi).


function errorChain(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    const err = current as Error & { cause?: unknown };
    parts.push(`${err?.name ?? "Error"}: ${String(err?.message ?? current).slice(0, 300)}`);
    current = err?.cause;
  }
  return parts.join("  <<  ");
}

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

/**
 * Ro'yxatdan o'tish — IKKI qadam (SMS pullik, shuning uchun tasdiqlash kodi
 * ILOVA ICHIDA qizil raqamlar bilan ko'rsatiladi):
 *   1-qadam: step=sorov  → ism + telefon tekshiriladi, kod generatsiya qilinadi,
 *            javobda { kod, ticket } qaytadi (kod foydalanuvchiga qizil ko'rsatiladi)
 *   2-qadam: step=tasdiqlash → ticket + kod tekshiriladi, hisob yaratiladi
 *
 * FORMA FAQAT: ism familiya + telefon. Login avtomatik generatsiya qilinadi
 * (u<telefon>), parol berilmaydi — bunday hisoblar TELEFON + KOD bilan kiradi.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let body: Record<string, string> = {};
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      body = (await request.json()) as Record<string, string>;
    } catch {
      return NextResponse.json({ ok: false, xato: "Ma'lumot noto'g'ri" }, { status: 400, headers: noStore });
    }
  } else {
    try {
      const formData = await request.formData();
      body = Object.fromEntries([...formData.entries()].map(([key, value]) => [key, String(value)]));
    } catch {
      return relativeRedirect(`/kirish?royxat=1&xato=Forma%20ma%27lumotlari%20noto%27g%27ri`);
    }
  }

  const step = body.step === "tasdiqlash" ? "tasdiqlash" : "sorov";
  const wantsJson = contentType.includes("application/json") || step === "tasdiqlash";

  if (step === "tasdiqlash") {
    const ticket = verifyRegisterTicket(String(body.ticket ?? ""));
    if (!ticket) {
      return NextResponse.json(
        { ok: false, xato: "Kod muddati tugadi. Qaytadan boshlang." },
        { status: 400, headers: noStore },
      );
    }
    if (String(body.kod ?? "").trim() !== ticket.code) {
      return NextResponse.json({ ok: false, xato: "Kod noto'g'ri. Qayta kiriting." }, { status: 400, headers: noStore });
    }

    // CPU-LIMIT STRATEGIYASI (Workers bepul: 10ms CPU, 1102 = "server xatoligi"):
    // drizzle qatlami o'rniga XOM drayver ishlatiladi (har bir drizzle so'rovi
    // ~0.5-1ms CPU oladi). Faqat 3 ta xom SQL: clash + INSERT + INSERT IGNORE.
    const client = pool;
    let createdId = 0;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const clash = (await client.execute(
          "select id from users where username = ? or phone = ? limit 1",
          [ticket.username, ticket.phone],
        )) as unknown as Array<{ id: number }>;
        if (Array.isArray(clash) && clash[0]) {
          if (attempt === 1) {
            return NextResponse.json({ ok: false, xato: "Bu login yoki telefon allaqachon band" }, { status: 409, headers: noStore });
          }
          // 2-3 urinish: bu bizning qismiy yozuvimiz — shu hisob bilan davom etamiz
          createdId = Number(clash[0].id);
          break;
        }
        const inserted = (await client.execute(
          "insert into users (username, name, phone, password_hash, bio, emoji, avatar_color) values (?, ?, ?, ?, ?, ?, ?)",
          [ticket.username, ticket.name, ticket.phone, ticket.hash, "50gram'da yangi a'zo 🚀", "🙂", "#3b9bff"],
          { fullResult: true },
        )) as unknown as { lastInsertId?: number | string | null; rowsAffected?: number | null };
        createdId = Number(inserted?.lastInsertId ?? 0);
        if (createdId) break;
      } catch (createError) {
        const message = String((createError as Error)?.message ?? createError);
        const transient = /429|too many|5\d\d|fetch failed|ETIMEDOUT|ECONNRESET|Duplicate entry/i.test(message);
        if (attempt === 3 || !transient) {
          // "Duplicate entry" — birinchi urinishda yozilgan, id topilmagan holat:
          // shu login bilan topib davom etamiz.
          if (/Duplicate entry/i.test(message)) {
            try {
              const mine = (await client.execute(
                "select id from users where username = ? limit 1",
                [ticket.username],
              )) as unknown as Array<{ id: number }>;
              if (Array.isArray(mine) && mine[0]) {
                createdId = Number(mine[0].id);
                break;
              }
            } catch {
              /* pastdagi umumiy xatoga tushadi */
            }
          }
          const dbg = new URL(request.url).searchParams.get("dbg");
          if (dbg && dbg === (process.env.MIGRATE_KEY ?? "")) {
            return NextResponse.json(
              { ok: false, xato: "Server xatosi", debug: errorChain(createError).slice(0, 900) },
              { status: 500, headers: noStore },
            );
          }
          return NextResponse.json({ ok: false, xato: "Hisob yaratilmadi. Qayta urinib ko'ring." }, { status: 500, headers: noStore });
        }
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }
    if (!createdId) {
      return NextResponse.json({ ok: false, xato: "Hisob yaratilmadi" }, { status: 500, headers: noStore });
    }

    // ADMIN PANEL: yangi hisob IP tarixi (await) + bloklangan IP tekshiruvi
    const geo = await getClientGeo(request);
    await logIpHistory(createdId, geo);
    if (await isIpBlocked(geo.ip)) {
      return NextResponse.json({ ok: false, xato: "Sizning IP manzilingiz bloklangan" }, { status: 403, headers: noStore });
    }
    const restriction = await getActiveRestriction(createdId);
    if (restriction && restriction.kind === "ban") {
      return NextResponse.json({ ok: false, xato: "Hisobingiz bloklangan", ban: { reason: restriction.reason, expiresAt: restriction.expiresAt } }, { status: 403, headers: noStore });
    }

    // Sozlamalar yozuvi — xom INSERT IGNORE (1 ta statement). ISH MAYDONI BU YERDA
    // YARATILMAYDI: Workers bepul rejasida 10ms CPU limit bor (1102 = "server xatoligi").
    // ensureWorkspaceLazy() birinchi /suhbatlar renderida o'zi yaratadi.
    try {
      await client.execute("insert ignore into user_settings (user_id) values (?)", [createdId]);
    } catch {
      // getSettings() default qaytaradi — muhim emas
    }

    const token = sessionToken(createdId);
    const response = NextResponse.json({ ok: true, keyin: "/suhbatlar", token }, { headers: noStore });
    response.cookies.set(SESSION_COOKIE, token, await sessionCookieOptions());
    return response;
  }

  // 1-qadam: ma'lumotlarni tekshirish va kod chiqarish
  const name = String(body.ism ?? "").trim();
  const phone = normalizePhone(String(body.telefon ?? ""));
  const phoneDigits = phone.slice(1);

  const fail = (message: string): NextResponse => {
    if (wantsJson) return NextResponse.json({ ok: false, xato: message }, { status: 400, headers: noStore });
    const params = new URLSearchParams({ royxat: "1", xato: message });
    return relativeRedirect(`/kirish?${params.toString()}`);
  };

  if (name.length < 2) return fail("Ism kamida 2 belgidan iborat bo'lishi kerak");
  if (phoneDigits.length < 9) return fail("Telefon raqamini to'liq kiriting");

  // ADMIN PANEL: bloklangan IP'dan ro'yxatdan o'tish mumkin emas
  {
    const geo = await getClientGeo(request);
    if (await isIpBlocked(geo.ip)) {
      return fail("Sizning IP manzilingiz bloklangan — ro'yxatdan o'tish mumkin emas");
    }
  }

  // Telefon band yoki username clash — bitta so'rov bilan tekshiriladi.
  // TiDB bepul tarifda so'rovlar to'satdan 429/5xx bo'lishi mumkin — qayta urinish.
  let username = `u${phoneDigits}`.slice(0, 40);
  let existing: Array<{ phone: string; username: string }> = [];
  try {
    existing = await withReadRetry(() =>
      db
        .select({ phone: users.phone, username: users.username })
        .from(users)
        .where(sql`${users.phone} = ${phone} or ${users.username} = ${username}`)
        .limit(1),
    );
  } catch {
    // Tekshiruv o'tmadi — baribir kod beramiz, tasdiqlashda clash yana tekshiriladi
    existing = [];
  }
  if (existing.length > 0) {
    const row = existing[0];
    if (row.phone === phone) {
      if (wantsJson) {
        return NextResponse.json(
          { ok: false, xato: "Bu telefon allaqachon ro'yxatdan o'tgan — kod bilan kiring", telefonBand: true },
          { status: 409, headers: noStore },
        );
      }
      const params = new URLSearchParams({
        xato: "Bu telefon allaqachon ro'yxatdan o'tgan — «Kod bilan kirish»dan foydalaning",
        kod: "1",
        telefon: phoneDigits,
      });
      return relativeRedirect(`/kirish?${params.toString()}`);
    }
    // Telefon bo'sh, lekin u<telefon> username band — qo'shimcha raqam bilan generatsiya
    username = `u${phoneDigits}${Math.floor(Math.random() * 90 + 10)}`.slice(0, 40);
  }

  const code = generateVerifyCode();
  const ticket = createRegisterTicket({
    name,
    username,
    phone,
    hash: PASSWORDLESS_HASH,
    code,
  });

  if (wantsJson) {
    return NextResponse.json({ ok: true, kod: code, ticket, ttl: 600 }, { headers: noStore });
  }

  // JSON bo'lmagan (oddiy form POST) — kodni sahifada ko'rsatish uchun qayta yo'naltirish
  return relativeRedirect(`/kirish?royxat=1&kod=${code}&ticket=${encodeURIComponent(ticket)}`);
}

export async function GET(): Promise<NextResponse> {
  return relativeRedirect("/kirish?royxat=1");
}

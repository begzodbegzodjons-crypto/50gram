import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, withReadRetry } from "@/db";
import { userSettings, users } from "@/db/schema";
import { relativeRedirect } from "@/lib/http";
import {
  SESSION_COOKIE,
  createRegisterTicket,
  generateVerifyCode,
  hashPassword,
  sessionCookieOptions,
  sessionToken,
  verifyRegisterTicket,
} from "@/lib/auth";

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
 *   1-qadam: step=sorov  → ma'lumotlar tekshiriladi, kod generatsiya qilinadi,
 *            javobda { kod, ticket } qaytadi (kod foydalanuvchiga qizil ko'rsatiladi)
 *   2-qadam: step=tasdiqlash → ticket + kod tekshiriladi, hisob yaratiladi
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

    // Yaratish bloki — TiDB bepul tarifining tranzient xatolarida (429/5xx) qayta urinish.
    // Qayta urinishda o'zimizning qismiy yozuvimiz topilsa — davom ettiriladi (idempotent).
    let createdId = 0;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const clashRows = await db
          .select({ id: users.id })
          .from(users)
          .where(sql`${users.username} = ${ticket.username} or ${users.phone} = ${ticket.phone}`)
          .limit(1);
        if (clashRows[0]) {
          if (attempt === 1) {
            return NextResponse.json({ ok: false, xato: "Bu login yoki telefon allaqachon band" }, { status: 409, headers: noStore });
          }
          // 2-3 urinish: bu bizning qismiy yozuvimiz — shu hisob bilan davom etamiz
          createdId = Number(clashRows[0].id);
          break;
        }
        const inserted = await db
          .insert(users)
          .values({
            name: ticket.name,
            username: ticket.username,
            phone: ticket.phone,
            passwordHash: ticket.hash,
            emoji: "🙂",
            avatarColor: "#3b9bff",
            bio: "50gram'da yangi a'zo 🚀",
          })
          .$returningId();
        createdId = Number(Object.values(inserted[0] ?? {})[0] ?? 0);
        if (createdId) break;
      } catch (createError) {
        const message = String((createError as Error)?.message ?? createError);
        const transient = /429|too many|5\d\d|fetch failed|ETIMEDOUT|ECONNRESET/i.test(message);
        if (attempt === 3 || !transient) {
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

    // Sozlamalar yozuvi — 1 ta INSERT. ISH MAYDONI BU YERDA YARATILMAYDI:
    // Workers bepul rejasida 10ms CPU limit bor (1102 xatosi = "server xatoligi").
    // ensureWorkspaceLazy() birinchi /suhbatlar renderida o'zi yaratadi.
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await db.insert(userSettings).values({ userId: createdId }).onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
        break;
      } catch (workspaceError) {
        const message = String((workspaceError as Error)?.message ?? workspaceError);
        const transient = /429|too many|5\d\d|fetch failed|ETIMEDOUT|ECONNRESET/i.test(message);
        if (attempt === 3 || !transient) {
          // Sozlamalar yozuvi muhim emas — getSettings() default qaytaradi. Davom etamiz.
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }

    const token = sessionToken(createdId);
    const response = NextResponse.json({ ok: true, keyin: "/suhbatlar", token }, { headers: noStore });
    response.cookies.set(SESSION_COOKIE, token, await sessionCookieOptions());
    return response;
  }

  // 1-qadam: ma'lumotlarni tekshirish va kod chiqarish
  const name = String(body.ism ?? "").trim();
  const username = String(body.login ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  const phoneDigits = String(body.telefon ?? "").replace(/\D/g, "");
  const password = String(body.parol ?? "");

  const fail = (message: string): NextResponse => {
    if (wantsJson) return NextResponse.json({ ok: false, xato: message }, { status: 400, headers: noStore });
    const params = new URLSearchParams({ royxat: "1", xato: message });
    return relativeRedirect(`/kirish?${params.toString()}`);
  };

  if (name.length < 2) return fail("Ism kamida 2 belgidan iborat bo'lishi kerak");
  if (username.length < 3) return fail("Login kamida 3 belgidan iborat bo'lishi kerak (lotin harflari)");
  if (phoneDigits.length < 9) return fail("Telefon raqamini to'liq kiriting");
  if (password.length < 4) return fail("Parol kamida 4 belgidan iborat bo'lishi kerak");

  const phone = `+${phoneDigits}`;
  // TiDB bepul tarifda so'rovlar to'satdan 429/5xx bo'lishi mumkin — qayta urinish
  let existing: Array<{ id: number }> = [];
  try {
    existing = await withReadRetry(() =>
      db
        .select({ id: users.id })
        .from(users)
        .where(sql`${users.username} = ${username} or ${users.phone} = ${phone}`)
        .limit(1),
    );
  } catch {
    // Tekshiruv o'tmadi — baribir kod beramiz, tasdiqlashda clash yana tekshiriladi
    existing = [];
  }
  if (existing.length > 0) return fail("Bu login yoki telefon allaqachon band");

  const code = generateVerifyCode();
  const ticket = createRegisterTicket({
    name,
    username,
    phone,
    hash: hashPassword(password),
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

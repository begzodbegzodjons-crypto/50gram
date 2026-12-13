import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { userSettings, users } from "@/db/schema";
import { ensureSeed } from "@/db/seed";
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
import { ensureUserWorkspace } from "@/lib/data";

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
  await ensureSeed();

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

    // Ticket davomida login band bo'lib qolgan bo'lishi mumkin
    const clash = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`${users.username} = ${ticket.username} or ${users.phone} = ${ticket.phone}`)
      .limit(1);
    if (clash.length > 0) {
      return NextResponse.json({ ok: false, xato: "Bu login yoki telefon allaqachon band" }, { status: 409, headers: noStore });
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
    const createdId = Number(Object.values(inserted[0] ?? {})[0] ?? 0);
    if (!createdId) {
      return NextResponse.json({ ok: false, xato: "Hisob yaratilmadi" }, { status: 500, headers: noStore });
    }

    await db.insert(userSettings).values({ userId: createdId }).onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
    await ensureUserWorkspace(createdId);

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
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.username} = ${username} or ${users.phone} = ${phone}`)
    .limit(1);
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

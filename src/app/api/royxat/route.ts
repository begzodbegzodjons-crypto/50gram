import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { users, userSettings } from "@/db/schema";
import { insertReturningId } from "@/db/tidb";
import { ensureSeed } from "@/db/seed";
import { relativeRedirect } from "@/lib/http";
import {
  SESSION_COOKIE,
  hashPassword,
  sessionCookieOptions,
  sessionToken,
} from "@/lib/auth";
import { ensureUserWorkspace } from "@/lib/data";

export const dynamic = "force-dynamic";

function fail(message: string): NextResponse {
  const params = new URLSearchParams({ royxat: "1", xato: message });
  return relativeRedirect(`/kirish?${params.toString()}`);
}

export async function POST(request: Request): Promise<NextResponse> {
  void ensureSeed(); // fon rejimi
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return fail("Forma ma'lumotlari noto'g'ri");
  }

  const name = String(formData.get("ism") ?? "").trim();
  const username = String(formData.get("login") ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  const phoneDigits = String(formData.get("telefon") ?? "").replace(/\D/g, "");
  const password = String(formData.get("parol") ?? "");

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

  const createdId = await insertReturningId(users, {
    name,
    username,
    phone,
    passwordHash: hashPassword(password),
    emoji: "🙂",
    avatarColor: "#3b9bff",
    bio: "50gram'da yangi a'zo 🚀",
  });

  await db.insert(userSettings).values({ userId: createdId }).onDuplicateKeyUpdate({ set: { userId: sql`user_id` } });
  await ensureUserWorkspace(createdId);

  const response = relativeRedirect("/suhbatlar");
  response.cookies.set(SESSION_COOKIE, sessionToken(createdId), await sessionCookieOptions());
  return response;
}

export async function GET(): Promise<NextResponse> {
  return relativeRedirect("/kirish?royxat=1");
}

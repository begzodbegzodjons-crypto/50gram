/**
 * 50gram — VAPID ochiq kalitni mijozga berish (pushManager.subscribe uchun).
 * Ochiq kalit maxfiy emas — har bir mijoz obuna paytida kerak.
 *
 * TUZATISH: requireUser() Response obyektini throw qiladi — bu route'da
 * ushlanmagani uchun anonim so'rovlar 500 qaytarardi. Endi 401 qaytadi.
 */
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function authed(): Promise<{ id: string } | null> {
  try {
    return await requireUser();
  } catch {
    return null; // thrown Response / xato — anonim so'rov
  }
}

export async function GET() {
  const me = await authed();
  if (!me) return Response.json({ error: "unauthorized" }, { status: 401 });
  const publicKey = process.env.WEBPUSH_PUBLIC_KEY ?? process.env.VAPID_PUBLIC_KEY ?? null;
  return Response.json({ publicKey, supported: Boolean(publicKey) });
}

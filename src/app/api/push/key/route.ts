/**
 * 50gram — VAPID ochiq kalitni mijozga berish (pushManager.subscribe uchun).
 * Ochiq kalit maxfiy emas — har bir mijoz obuna paytida kerak.
 */
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  await requireUser();
  const publicKey = process.env.WEBPUSH_PUBLIC_KEY ?? process.env.VAPID_PUBLIC_KEY ?? null;
  return Response.json({ publicKey, supported: Boolean(publicKey) });
}

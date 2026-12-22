import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { searchEverything } from "@/lib/data";
import { cacheGet, cachePut, staleGet, staleKeep } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** Qidiruv natijasi 45s yangi bo'ladi — takroriy qidiruvlar hisoblashsiz javob oladi. */
const SEARCH_TTL_SECONDS = 45;

/**
 * Qidiruv kaliti normalizatsiyasi: "90 123 45 67", "+998901234567",
 * "998901234567" va "901234567" — BITTA kalit (kesh samaradorligi uchun).
 */
function normalizeQuery(raw: string): string {
  const trimmed = raw.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80);
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("998")) return digits.slice(3);
  return trimmed;
}

/** Keshdan kelgan javob sarlavhasini belgilash (Response immutable). */
function labeled(response: Response, label: string): Response {
  const headers = new Headers(response.headers);
  headers.set("X-50-Kesh", label);
  return new Response(response.body, { status: response.status, headers });
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });

  const query = new URL(request.url).searchParams.get("q") ?? "";
  if (query.trim().length < 1) {
    return NextResponse.json({ chats: [], messages: [], users: [], public: [] });
  }

  // KESH: har bir foydalanuvchi doirasida (u=<id>) — javoblar aralashmaydi
  const key = `https://qidiruv.50gram/n/${encodeURIComponent(normalizeQuery(query))}/u/${user.id}`;
  const cached = await cacheGet(key);
  if (cached) return labeled(cached, "edge");

  try {
    const results = await searchEverything(user.id, query.trim().slice(0, 80));
    const response = NextResponse.json(results, {
      headers: { "Cache-Control": `private, max-age=${SEARCH_TTL_SECONDS}` },
    });
    staleKeep(key, response);
    await cachePut(key, response, SEARCH_TTL_SECONDS);
    return labeled(response, "fresh");
  } catch {
    // Bazadagi vaqtinchalik xatolik — oxirgi yaxshi natija qaytariladi
    // (foydalanuvchi "topilmadi" o'rniga eski natijani ko'radi)
    const stale = staleGet(key);
    if (stale) return labeled(stale, "stale");
    return NextResponse.json(
      { xato: "Server vaqtincha band", band: true },
      { status: 503, headers: { "Retry-After": "1", "Cache-Control": "no-store" } },
    );
  }
}

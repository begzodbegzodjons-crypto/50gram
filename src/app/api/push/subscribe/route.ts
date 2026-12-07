/**
 * 50gram — Web Push obunasi boshqaruvi.
 *
 * POST   — obunani saqlash/yangilash { endpoint, keys: { p256dh, auth } }
 * DELETE — obunani o'chirish { endpoint }
 *
 * id = sha256(endpoint) — deterministik, qayta obuna dedupe qilinadi.
 */
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { pushConfigured } from "@/lib/webpush";

/** requireUser() Response throw qiladi — ushlab 401 qilamiz (500 o'rniga). */
async function authed() {
  try {
    return await requireUser();
  } catch {
    return null;
  }
}

export const dynamic = "force-dynamic";

function subId(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

export async function POST(req: Request) {
  const me = await authed();
  if (!me) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!pushConfigured()) return Response.json({ ok: false, error: "Web push sozlanmagan" }, { status: 503 });

  const b = (await req.json().catch(() => ({}))) as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  };
  const endpoint = String(b.endpoint ?? "");
  if (!endpoint.startsWith("https://")) return Response.json({ error: "endpoint noto'g'ri" }, { status: 400 });
  const p256dh = String(b.keys?.p256dh ?? "").slice(0, 255) || null;
  const auth = String(b.keys?.auth ?? "").slice(0, 255) || null;
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 255) || null;

  try {
    await db
      .insert(pushSubscriptions)
      .values({ id: subId(endpoint), userId: me.id, endpoint, p256dh, auth, userAgent: ua, updatedAt: new Date() })
      .onDuplicateKeyUpdate({
        set: { userId: me.id, p256dh, auth, userAgent: ua, updatedAt: new Date() },
      });
    return Response.json({ ok: true });
  } catch (e) {
    console.error("[50gram][push:subscribe]", e instanceof Error ? e.message : e);
    return Response.json({ error: "Obuna saqlanmadi" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const me = await authed();
  if (!me) return Response.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { endpoint?: string };
  const endpoint = String(b.endpoint ?? "");
  if (!endpoint) return Response.json({ error: "endpoint kerak" }, { status: 400 });
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.id, subId(endpoint)), eq(pushSubscriptions.userId, me.id)))
    .catch(() => undefined);
  return Response.json({ ok: true });
}

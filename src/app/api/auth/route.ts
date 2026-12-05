import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, destroySession, getCurrentUser, publicUser } from "@/lib/auth";
import { hashPassword, randomToken } from "@/lib/crypto";
import { appendBlock } from "@/lib/ledger";
import { ensureMeshCapacity } from "@/lib/mesh";
import { ensureLegacyImport } from "@/lib/legacy";
import { mergeSettings } from "@/lib/types";
import {
  consumeRegisterToken,
  createRegisterToken,
  issueCode,
  normalizePhone,
  prettyPhone,
  suggestUsername,
  uniqueUsername,
  userByPhone,
  verifyCode,
} from "@/lib/authflow";

export const dynamic = "force-dynamic";

type Body = {
  action?: string;
  phone?: string;
  code?: string;
  token?: string;
  name?: string;
  username?: string;
  city?: string;
};

async function statsFor(id: string) {
  const [row] = await db
    .select({
      chats: sql<number>`(select count(*)::int from chat_members where user_id = ${id})`,
      posts: sql<number>`(select count(*)::int from posts where author_id = ${id})`,
      followers: sql<number>`(select count(*)::int from follows where following_id = ${id})`,
      following: sql<number>`(select count(*)::int from follows where follower_id = ${id})`,
      messages: sql<number>`(select count(*)::int from messages where sender_id = ${id})`,
      contacts: sql<number>`(select count(*)::int from contacts where user_id = ${id})`,
    })
    .from(users)
    .where(eq(users.id, id));
  return row ?? { chats: 0, posts: 0, followers: 0, following: 0, messages: 0, contacts: 0 };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ user: null });
  const stats = await statsFor(user.id);
  await db.update(users).set({ status: "online", lastSeen: new Date() }).where(eq(users.id, user.id));
  return Response.json({ user: { ...publicUser(user), settings: mergeSettings(user.settings) }, stats });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const action = b.action ?? "send_code";

  /* ---------------- 1. Kod yuborish ---------------- */
  if (action === "send_code") {
    await ensureLegacyImport().catch(() => null);
    const phone = normalizePhone(b.phone ?? "");
    if (!phone) return Response.json({ error: "Telefon raqam noto'g'ri. Masalan: +998 90 123 45 67" }, { status: 400 });

    const existing = await userByPhone(phone);
    const issued = await issueCode(phone, existing ? "login" : "register");
    if (!issued.ok) return Response.json({ error: issued.error }, { status: 429 });

    return Response.json({
      ok: true,
      phone,
      phonePretty: prettyPhone(phone),
      exists: Boolean(existing),
      channel: "in-app",
      // Kod doim ilova ichida ko'rsatiladi — SMS yuborilmaydi
      code: issued.code,
      expiresAt: issued.expiresAt.toISOString(),
      expiresInSec: 300,
      hint: "Tasdiqlash kodi ilova ichida ko'rsatildi",
    });
  }

  /* ---------------- 2. Kodni tasdiqlash ---------------- */
  if (action === "verify_code" || action === "login") {
    const phone = normalizePhone(b.phone ?? "");
    const code = String(b.code ?? "").trim();
    if (!phone) return Response.json({ error: "Telefon raqam noto'g'ri" }, { status: 400 });
    if (!/^\d{4,8}$/.test(code)) return Response.json({ error: "Kod 6 xonali raqam bo'lsin" }, { status: 400 });

    const existing = await userByPhone(phone);
    const check = await verifyCode(phone, code, existing ? "login" : "register");
    if (!check.ok) return Response.json({ error: check.error, attemptsLeft: "attemptsLeft" in check ? check.attemptsLeft : undefined }, { status: 401 });

    if (existing) {
      await createSession(existing.id, req.headers.get("user-agent") ?? "web");
      await db.update(users).set({ status: "online", lastSeen: new Date(), phoneVerified: true }).where(eq(users.id, existing.id));
      await appendBlock({ kind: "profile", refId: existing.id, payload: { event: "user.login.phone" } }).catch(() => null);
      return Response.json({
        status: "logged_in",
        user: { ...publicUser(existing), settings: mergeSettings(existing.settings) },
        stats: await statsFor(existing.id),
      });
    }

    const token = await createRegisterToken(phone);
    return Response.json({ status: "needs_profile", phone, token, suggestedUsername: suggestUsername(phone) });
  }

  /* ---------------- 3. Profilni to'ldirish (ro'yxatdan o'tish) ---------------- */
  if (action === "register") {
    const phone = normalizePhone(b.phone ?? "");
    const name = (b.name ?? "").trim().replace(/\s+/g, " ");
    if (!phone) return Response.json({ error: "Telefon raqam noto'g'ri" }, { status: 400 });
    if (name.length < 3) return Response.json({ error: "Ism va familiyani to'liq kiriting (kamida 3 belgi)" }, { status: 400 });
    if (!/^[A-Za-zА-Яа-яЁёOoGg'ʼ\- ]+$/.test(name)) return Response.json({ error: "Ism faqat harflardan iborat bo'lsin" }, { status: 400 });

    const already = await userByPhone(phone);
    if (already) return Response.json({ error: "Bu raqam allaqachon ro'yxatdan o'tgan — kod bilan kiring" }, { status: 409 });

    const tokenOk = await consumeRegisterToken(phone, String(b.token ?? ""));
    if (!tokenOk) return Response.json({ error: "Tasdiqlash muddati tugadi — qaytadan kod oling" }, { status: 401 });

    const username = await uniqueUsername(b.username?.trim() ? b.username.trim() : suggestUsername(phone));
    const [row] = await db
      .insert(users)
      .values({
        username,
        name,
        phone,
        phoneVerified: true,
        email: null,
        passwordHash: await hashPassword(randomToken(20)),
        city: b.city?.trim() || "Toshkent",
        bio: "50gram'da yangiman — salom!",
        settings: mergeSettings({}),
        status: "online",
      })
      .returning();

    await createSession(row!.id, req.headers.get("user-agent") ?? "web");
    const mesh = await ensureMeshCapacity().catch(() => null);
    const block = await appendBlock({ kind: "profile", refId: row!.id, payload: { event: "user.registered.phone", username } });

    return Response.json({
      status: "registered",
      user: { ...publicUser(row!), settings: mergeSettings(row!.settings) },
      stats: await statsFor(row!.id),
      block: { height: block.height, hash: block.hash },
      mesh: mesh ? { nodes: mesh.totalNodes } : null,
    });
  }

  /* ---------------- 4. Chiqish ---------------- */
  if (action === "logout") {
    await destroySession();
    return Response.json({ ok: true });
  }

  return Response.json({ error: "noma'lum action" }, { status: 400 });
}

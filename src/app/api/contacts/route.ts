import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { contacts, follows, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { userLite } from "@/lib/dto";
import { normalizePhone, prettyPhone } from "@/lib/authflow";
import { ensureChatExists } from "@/lib/legacy";
import { appendBlock } from "@/lib/ledger";

export const dynamic = "force-dynamic";

type ContactIn = { phone: string; name?: string | null };

function parseBulk(raw: unknown): ContactIn[] {
  if (Array.isArray(raw)) {
    return raw
      .map((r) => {
        const o = (r ?? {}) as Record<string, unknown>;
        const phone = normalizePhone(String(o.phone ?? o.value ?? ""));
        return phone ? { phone, name: String(o.name ?? "").trim() || null } : null;
      })
      .filter(Boolean) as { phone: string; name: string | null }[];
  }
  // Matn / CSV / vCard ko'rinishidagi yuklama
  const text = String(raw ?? "");
  const out: { phone: string; name: string | null }[] = [];
  const lines = text.split(/\r?\n/);
  let vName: string | null = null;
  for (const line of lines) {
    if (/^BEGIN:VCARD/i.test(line)) vName = null;
    const fn = line.match(/^FN;?:?(.*)$/i);
    if (fn) vName = fn[1]!.trim();
    const tel = line.match(/TEL[^:]*:(.+)/i);
    const candidate = tel ? tel[1]! : line;
    const phone = normalizePhone(candidate.replace(/[^+\d]/g, " "));
    if (phone) {
      const nameFromCsv = line.includes(",") ? line.split(",")[0]!.trim() : null;
      out.push({ phone, name: vName ?? (nameFromCsv && nameFromCsv.length > 1 && !/^\+?\d+$/.test(nameFromCsv) ? nameFromCsv : null) });
    }
  }
  return out;
}

export async function GET(req: Request) {
  const me = await requireUser();
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") ?? "all";

  const mine = await db.select().from(contacts).where(eq(contacts.userId, me.id)).orderBy(sql`(${contacts.name} IS NULL), ${contacts.name}`);
  const phones = mine.map((c) => c.phone);
  const matchedUsers = phones.length ? await db.select().from(users).where(inArray(users.phone, phones)) : [];
  const byPhone = new Map(matchedUsers.map((u) => [u.phone, u]));

  const followingRows = await db.select().from(follows).where(eq(follows.followerId, me.id));
  const following = new Set(followingRows.map((f) => f.followingId));

  const list = mine.map((c) => {
    const u = c.phone !== me.phone ? byPhone.get(c.phone) : undefined;
    return {
      id: c.id,
      phone: c.phone,
      phonePretty: prettyPhone(c.phone),
      name: c.name ?? u?.name ?? null,
      source: c.source,
      createdAt: c.createdAt.toISOString(),
      user: u ? { ...userLite(u, { isFollowing: following.has(u.id) }) } : null,
    };
  });

  const matched = list.filter((c) => c.user);
  const invited = list.filter((c) => !c.user);

  return Response.json({
    total: list.length,
    matched: matched.length,
    invited: invited.length,
    contacts: scope === "matched" ? matched : scope === "invited" ? invited : list,
  });
}

export async function POST(req: Request) {
  const me = await requireUser();
  const b = (await req.json().catch(() => ({}))) as { contacts?: unknown; source?: string; text?: string };
  const parsed = parseBulk(b.contacts ?? b.text);
  if (!parsed.length) return Response.json({ error: "Kontakt topilmadi. Raqam +998XXXXXXXXX ko'rinishida bo'lsin" }, { status: 400 });

  const source = String(b.source ?? "manual").slice(0, 12);
  const seen = new Map<string, string | null>();
  for (const c of parsed) if (!seen.has(c.phone)) seen.set(c.phone, c.name ?? null);

  const rows = Array.from(seen.entries()).map(([phone, name]) => ({ userId: me.id, phone, name, source }));
  let added = 0;
  for (let i = 0; i < rows.length; i += 300) {
    for (const r of rows.slice(i, i + 300)) {
      await db.insert(contacts).values(r).onDuplicateKeyUpdate({ set: { id: sql`id` } });
      added += 1;
    }
  }

  const phones = rows.map((r) => r.phone);
  const matchedUsers = phones.length ? await db.select().from(users).where(inArray(users.phone, phones)) : [];
  await appendBlock({
    kind: "profile",
    refId: `${me.id}:contacts`,
    payload: { event: "contacts.synced", added, matched: matchedUsers.length, source },
  }).catch(() => null);

  return Response.json({ ok: true, submitted: rows.length, added, matched: matchedUsers.length });
}

export async function DELETE(req: Request) {
  const me = await requireUser();
  const b = (await req.json().catch(() => ({}))) as { phone?: string; id?: string };
  if (b.id) {
    await db.delete(contacts).where(and(eq(contacts.id, b.id), eq(contacts.userId, me.id)));
    return Response.json({ ok: true, removed: 1 });
  }
  if (b.phone) {
    const phone = normalizePhone(b.phone ?? "");
    await db.delete(contacts).where(and(eq(contacts.phone, phone ?? b.phone), eq(contacts.userId, me.id)));
    return Response.json({ ok: true, removed: 1 });
  }
  await db.delete(contacts).where(eq(contacts.userId, me.id));
  return Response.json({ ok: true, removed: "all" });
}

/** Kontaktdagi foydalanuvchi bilan chat ochish (qo'ng'iroq/yozishma uchun). */
export async function openChatWithPhone(meId: string, phone: string) {
  const rows = await db.select().from(users).where(eq(users.phone, phone)).limit(1);
  const u = rows[0];
  if (!u) return null;
  return ensureChatExists(meId, u.id);
}

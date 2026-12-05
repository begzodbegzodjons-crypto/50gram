import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { contacts, follows, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { userLite } from "@/lib/dto";
import { prettyPhone } from "@/lib/authflow";
import { ContactsClient } from "@/components/ContactsClient";
import { isolate } from "@/modules/registry";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const me = await getCurrentUser();
  if (!me) return null;

  const mine = await isolate("people", () => db.select().from(contacts).where(eq(contacts.userId, me.id)).orderBy(sql`(${contacts.name} IS NULL), ${contacts.name}`), [], 1200);
  const phones = mine.map((c) => c.phone);
  const matchedUsers = phones.length ? await isolate("people", () => db.select().from(users).where(inArray(users.phone, phones)), [], 1200) : [];
  const byPhone = new Map(matchedUsers.map((u) => [u.phone, u]));
  const following = new Set((await isolate("people", () => db.select().from(follows).where(eq(follows.followerId, me.id)), [], 1000)).map((f) => f.followingId));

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

  return (
    <ContactsClient
      initial={{
        contacts: list,
        total: list.length,
        matched: list.filter((l) => l.user).length,
        invited: list.filter((l) => !l.user).length,
      }}
    />
  );
}

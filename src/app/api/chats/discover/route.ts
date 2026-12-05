import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, chats } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { isolate } from "@/modules/registry";

export const dynamic = "force-dynamic";

/** Ochiq kanallar/guruhlar: nom bo'yicha qidiruv + mening a'zoligim. */
export async function GET(req: Request) {
  const me = await requireUser();
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();

  const data = await isolate(
    "chat",
    async () => {
      const rows = await db
        .select()
        .from(chats)
        .where(
          and(
            eq(chats.isPublic, true),
            q ? or(like(chats.title, `%${q}%`), like(chats.about, `%${q}%`)) : sql`1=1`,
          ),
        )
        .orderBy(sql`${chats.membersCount} desc`)
        .limit(40);

      if (!rows.length) return { channels: [], groups: [], query: q };
      const mine = await db.select().from(chatMembers).where(and(eq(chatMembers.userId, me.id), inArray(chatMembers.chatId, rows.map((r) => r.id))));
      const mineSet = new Map(mine.map((m) => [m.chatId, m]));

      const list = rows.map((c) => ({
        id: c.id,
        type: c.type,
        title: c.title ?? "Kanalsiz",
        about: c.about,
        avatarUrl: c.avatarUrl,
        membersCount: c.membersCount,
        joined: mineSet.has(c.id),
        role: mineSet.get(c.id)?.role ?? null,
        lastMessageAt: c.lastMessageAt ? new Date(c.lastMessageAt).toISOString() : null,
      }));

      return { channels: list.filter((x) => x.type === "channel"), groups: list.filter((x) => x.type === "group"), query: q };
    },
    { channels: [] as never[], groups: [] as never[], query: q },
    1500,
  );
  return Response.json(data);
}

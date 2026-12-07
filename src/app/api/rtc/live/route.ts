import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers, chats, rtcEvents, rtcSessions, rtcSignals, turnNodes, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { newId } from "@/lib/crypto";
import { iceServersFor, pickRelay, type Relay } from "@/lib/rtc";

export const dynamic = "force-dynamic";

async function memberOf(chatId: string, userId: string) {
  const rows = await db.select().from(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId))).limit(1);
  return rows[0] ?? null;
}

/** Jonli efir: global ro'yxat (list=all) yoki bitta kanal holati. */
export async function GET(req: Request) {
  const me = await requireUser();
  const url = new URL(req.url);

  /* Global faol efirlar ro'yxati — ochiq kanallar + men a'zo bo'lgan kanallar */
  if (url.searchParams.get("list") === "all") {
    const rows = await db
      .select({
        callId: rtcSessions.id,
        chatId: rtcSessions.chatId,
        hostId: rtcSessions.callerId,
        startedAt: rtcSessions.startedAt,
        chatTitle: chats.title,
        chatAbout: chats.about,
        isPublic: chats.isPublic,
        chatType: chats.type,
      })
      .from(rtcSessions)
      .innerJoin(chats, eq(chats.id, rtcSessions.chatId))
      .where(and(eq(rtcSessions.kind, "live"), sql`${rtcSessions.status} in ('ringing','active')`))
      .orderBy(desc(rtcSessions.startedAt))
      .limit(50);

    const mineRows = await db.select({ chatId: chatMembers.chatId }).from(chatMembers).where(eq(chatMembers.userId, me.id));
    const mine = new Set(mineRows.map((m) => m.chatId));
    const visible = rows.filter((r) => r.isPublic || (r.chatId && mine.has(r.chatId)));

    const hostIds = Array.from(new Set(visible.map((r) => r.hostId).filter((x): x is string => Boolean(x))));
    const hosts = hostIds.length
      ? await db.select({ id: users.id, name: users.name, avatarUrl: users.avatarUrl }).from(users).where(inArray(users.id, hostIds))
      : [];
    const hostMap = new Map(hosts.map((h) => [h.id, h]));

    const lives = [];
    for (const r of visible) {
      const viewers = await db
        .select({ c: sql<number>`count(*)` })
        .from(rtcEvents)
        .where(and(eq(rtcEvents.callId, r.callId), eq(rtcEvents.type, "viewer")));
      lives.push({
        callId: r.callId,
        chatId: r.chatId,
        title: r.chatTitle ?? "Jonli efir",
        about: r.chatAbout,
        hostName: r.hostId ? hostMap.get(r.hostId)?.name ?? "Egasiz" : "Egasiz",
        hostAvatar: r.hostId ? hostMap.get(r.hostId)?.avatarUrl ?? null : null,
        viewers: Number(viewers[0]?.c ?? 0),
        startedAt: r.startedAt ? new Date(r.startedAt).toISOString() : null,
      });
    }
    return Response.json({ lives });
  }

  const chatId = url.searchParams.get("chatId") ?? "";
  if (!chatId) return Response.json({ live: null });
  const member = await memberOf(chatId, me.id);
  if (!member) return Response.json({ error: "Siz bu kanal a'zosi emassiz" }, { status: 403 });

  const rows = await db
    .select()
    .from(rtcSessions)
    .where(and(eq(rtcSessions.chatId, chatId), eq(rtcSessions.kind, "live"), sql`${rtcSessions.status} in ('ringing','active')`))
    .orderBy(desc(rtcSessions.startedAt))
    .limit(1);
  const live = rows[0];
  if (!live) return Response.json({ live: null, isHost: member.role === "owner" || member.role === "admin" });

  const viewers = await db
    .select({ c: sql<number>`count(*)` })
    .from(rtcEvents)
    .where(and(eq(rtcEvents.callId, live.id), eq(rtcEvents.type, "viewer")));
  return Response.json({
    live: {
      callId: live.id,
      hostId: live.callerId,
      startedAt: live.startedAt ? new Date(live.startedAt).toISOString() : null,
      relayId: live.relayId,
      viewers: Number(viewers[0]?.c ?? 0),
    },
    isHost: member.role === "owner" || member.role === "admin",
    iAmHost: live.callerId === me.id,
  });
}

/** Jonli efir: start / join / leave / end. */
export async function POST(req: Request) {
  const me = await requireUser();
  const b = (await req.json().catch(() => ({}))) as { act?: string; chatId?: string; callId?: string; title?: string };
  const act = String(b.act ?? "start");

  if (act === "start") {
    const chatId = String(b.chatId ?? "");
    const member = await memberOf(chatId, me.id);
    if (!member) return Response.json({ error: "Siz bu kanal a'zosi emassiz" }, { status: 403 });
    if (member.role !== "owner" && member.role !== "admin") {
      return Response.json({ error: "Jonli efirni faqat kanal egasi yoki admin boshlay oladi" }, { status: 403 });
    }
    const picked = await pickRelay();
    const relay = picked.relay as Relay | null;
    await db
      .insert(rtcSessions)
      .values({
        id: newId(),
        chatId,
        kind: "live",
        callerId: me.id,
        calleeId: null,
        status: "active",
        relayId: relay?.id ?? null,
        relayHistory: relay ? [relay.id] : [],
        resyncToken: newId(),
        answeredAt: new Date(),
      } as never)
      .onDuplicateKeyUpdate({ set: { id: sql`id` } });
    const id = (await db.select().from(rtcSessions).where(and(eq(rtcSessions.chatId, chatId), eq(rtcSessions.kind, "live"), eq(rtcSessions.status, "active"))).orderBy(desc(rtcSessions.startedAt)).limit(1))[0]!;
    // barcha a'zolarga signal
    await db.insert(rtcSignals).values({ callId: id.id, fromUserId: me.id, toUserId: null, kind: "live-start", payload: { chatId, title: String(b.title ?? "Jonli efir") } });
    const { iceServers, credential } = await iceServersFor(me.id);
    return Response.json({ ok: true, callId: id.id, iceServers, credential: null, relay: relay ? { id: relay.id, name: relay.name } : null });
  }

  const callId = String(b.callId ?? "");
  if (act === "join") {
    const rows = await db.select().from(rtcSessions).where(eq(rtcSessions.id, callId)).limit(1);
    const live = rows[0];
    if (!live) return Response.json({ error: "Efir topilmadi" }, { status: 404 });
    const member = await memberOf(live.chatId ?? "", me.id);
    if (!member) return Response.json({ error: "Siz bu kanal a'zosi emassiz" }, { status: 403 });
    await db.insert(rtcEvents).values({ id: newId(), callId, userId: me.id, type: "viewer", payload: { event: "viewer.joined" } });
    await db.insert(rtcSignals).values({ callId, fromUserId: me.id, toUserId: live.callerId, kind: "viewer-join", payload: { viewerId: me.id, name: me.name } });
    const relay = live.relayId ? (await db.select().from(turnNodes).where(eq(turnNodes.id, live.relayId)).limit(1))[0] ?? null : (await pickRelay()).relay;
    const { iceServers } = await iceServersFor(me.id);
    return Response.json({ ok: true, callId, hostId: live.callerId, iceServers });
  }

  if (act === "leave") {
    await db.insert(rtcEvents).values({ id: newId(), callId, userId: me.id, type: "viewer-left", payload: {} });
    await db.insert(rtcSignals).values({ callId, fromUserId: me.id, toUserId: null, kind: "viewer-leave", payload: { viewerId: me.id } });
    return Response.json({ ok: true });
  }

  if (act === "end") {
    const rows = await db.select().from(rtcSessions).where(eq(rtcSessions.id, callId)).limit(1);
    const live = rows[0];
    if (!live) return Response.json({ error: "Efir topilmadi" }, { status: 404 });
    if (live.callerId !== me.id) return Response.json({ error: "Faqat efir egasi to'xtata oladi" }, { status: 403 });
    await db.update(rtcSessions).set({ status: "ended", endedAt: new Date(), endedReason: "efir tugadi" }).where(eq(rtcSessions.id, callId));
    await db.insert(rtcSignals).values({ callId, fromUserId: me.id, toUserId: null, kind: "live-end", payload: {} });
    return Response.json({ ok: true, ended: true });
  }

  return Response.json({ error: "noma'lum act" }, { status: 400 });
}

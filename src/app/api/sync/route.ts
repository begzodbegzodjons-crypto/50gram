import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { calls, callParticipants, chats, liveStreams, messages, users } from "@/db/schema";
import { getSessionUser, parseSessionIssuedAt, SESSION_COOKIE, touchLastSeen } from "@/lib/auth";
import { isSessionRevoked } from "@/lib/admin-bridge";
import { expireStaleCalls, getChatSummaries, messageLiteColumns, myChatIds, type MessageView } from "@/lib/data";
import { listSignals, type SignalScope } from "@/lib/rtc";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

/**
 * BIRLASHTIRILGAN UZUN-POLL SYNC — Cloudflare bepul reja cheklovlarini aylanib o'tish:
 *
 *  - Durable Objects / WebSocket yo'q: TiDB ustida uzun-poll (server yangi ma'lumot
 *    paydo bo'lgunda DARHOL qaytaradi, aks holda ~11s kutadi).
 *  - Bir so'rov = xabarlar + suhbat ro'yxati + kelayotgan qo'ng'iroq + WebRTC
 *    signalari + onlayn holat. 4-5 alohida interval o'rniga BITTA ulanish.
 *  - Workers 100k kunlik limit: klient kuniga ~7k so'rovda qoladi.
 *  - Subrequest limiti (50/so'rov): iteratsiyada ~2-3 so'rov × ~9 iteratsiya.
 *  - TiDB RU: har iteratsiya 2 ta indeksli xanda so'rov.
 *
 * Parametr: since (oxirgi ko'rilgan xabar id), rtc=scope:id + rsince (signal kursori).
 */

type IncomingCallInfo = {
  callId: number;
  kind: string;
  chatId: number;
  chatTitle: string;
  chatEmoji: string;
  initiatorName: string;
  initiatorEmoji: string;
  initiatorColor: string;
};

/**
 * LASTSEEN YANGILASH KESHI (isolate, 30s): har sync so'rovida UPDATE yurilmaydi.
 * Onlayn chegarasi 90s — 30s da bir yangilash "onlayn" holatni uzluksiz saqlaydi,
 * DB yozuvlari ~3 baravar kamayadi (bepul reja limitlaridan himoya).
 */
const lastSeenTouchMap = new Map<number, number>();

function touchLastSeenThrottled(userId: number): void {
  const now = Date.now();
  const last = lastSeenTouchMap.get(userId) ?? 0;
  if (now - last < 30_000) return;
  if (lastSeenTouchMap.size > 500) {
    const oldest = lastSeenTouchMap.keys().next();
    if (!oldest.done) lastSeenTouchMap.delete(oldest.value);
  }
  lastSeenTouchMap.set(userId, now);
  void touchLastSeen(userId).catch(() => undefined);
}

async function incomingCallFor(userId: number): Promise<IncomingCallInfo | null> {
  const rows = await db
    .select({
      callId: calls.id,
      kind: calls.kind,
      chatId: calls.chatId,
      chatTitle: chats.title,
      chatEmoji: chats.emoji,
      initiatorName: users.name,
      initiatorEmoji: users.emoji,
      initiatorColor: users.avatarColor,
    })
    .from(callParticipants)
    .innerJoin(calls, eq(calls.id, callParticipants.callId))
    .innerJoin(chats, eq(chats.id, calls.chatId))
    .innerJoin(users, eq(users.id, calls.initiatorId))
    .where(
      and(
        eq(callParticipants.userId, userId),
        eq(callParticipants.status, "taklif"),
        eq(calls.status, "jiringlamoqda"),
        gt(calls.startedAt, new Date(Date.now() - 60_000)),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/** Qo'ng'iroq xonasi yengil holati — 1 so'rovda holat + ishtirokchilar. */
async function roomLite(callId: number, userId: number) {
  const rows = await db
    .select({
      status: calls.status,
      duration: calls.duration,
      userId: callParticipants.userId,
      pStatus: callParticipants.status,
    })
    .from(callParticipants)
    .innerJoin(calls, eq(calls.id, callParticipants.callId))
    .where(eq(callParticipants.callId, callId));
  if (!rows.some((row) => row.userId === userId)) return null;
  const call = rows[0];
  if (!call) return null;
  return {
    callId,
    status: call.status,
    duration: call.duration,
    participants: rows.map((row) => ({ userId: row.userId, status: row.pStatus })),
  };
}

async function streamStatus(streamId: number): Promise<string | null> {
  const rows = await db
    .select({ status: liveStreams.status })
    .from(liveStreams)
    .where(eq(liveStreams.id, streamId))
    .limit(1);
  return rows[0]?.status ?? null;
}

type RoomLite = {
  callId: number;
  status: string;
  duration: number;
  participants: Array<{ userId: number; status: string }>;
};

type SyncPayload = {
  ok: true;
  cursor: number;
  messages: MessageView[];
  chats: Awaited<ReturnType<typeof getChatSummaries>> | null;
  unread: number | null;
  call: IncomingCallInfo | null | undefined;
  signals: Array<{ id: number; kind: string; from: number; payload: unknown }>;
  rsig: number;
  room: RoomLite | null;
  live: { status: string } | null;
};

export async function GET(request: Request) {
  const started = Date.now();
  const url = new URL(request.url);
  const since = Math.max(0, Math.floor(Number(url.searchParams.get("since") ?? 0) || 0));
  const rsince = Math.max(0, Math.floor(Number(url.searchParams.get("rsince") ?? 0) || 0));
  const rtcRaw = url.searchParams.get("rtc") ?? "";

  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401, headers: noStore });

  // ADMIN PANEL: "barcha sessiyalarni uzish" — revocation'dan eski token o'ladi.
  // 60s kesh bilan (admin-bridge) — har so'rovda DB yurilmaydi.
  try {
    const store = await cookies();
    const issuedAt = parseSessionIssuedAt(store.get(SESSION_COOKIE)?.value);
    if (await isSessionRevoked(user.id, issuedAt)) {
      return NextResponse.json({ xato: "Sessiya administrator tomonidan uzilgan", revoked: true }, { status: 401, headers: noStore });
    }
  } catch {
    /* cookie mavjud bo'lmasa (header sessiya) davom */
  }

  let rtcScope: SignalScope | null = null;
  let rtcId = 0;
  if (rtcRaw) {
    const [scopePart, idPart] = rtcRaw.split(":");
    const idNum = Number(idPart);
    if ((scopePart === "qongiroq" || scopePart === "jonli") && Number.isInteger(idNum) && idNum > 0) {
      rtcScope = scopePart;
      rtcId = idNum;
    }
  }

  // A'zoliklar keshdan (15s) — har uzun-poll'da DB yurilmaydi (CPU/TiDB himoyasi)
  const chatIds = await myChatIds(user.id);

  // Qo'ng'iroq mantiqi (Telegram): javob berilmagan qo'ng'iroqlar 60s dan keyin
  // avtomatik "o'tkazib yuborilgan" bo'ladi — bu yerda har sync so'rovida tekshiriladi.
  await expireStaleCalls();

  const heartbeat: SyncPayload = {
    ok: true,
    cursor: since,
    messages: [],
    chats: null,
    unread: null,
    call: null,
    signals: [],
    rsig: rsince,
    room: null,
    live: null,
  };

  // Onlayn holat: keshlangan yangilash (30s da bir marta DB'ga yoziladi)
  touchLastSeenThrottled(user.id);

  // Subrequest byudjeti: har invocation ~20-24 so'rov — xavfsiz chegarada.
  // Klient javob olish bilanoq darhol qayta so'raydi — push-effekt saqlanadi.
  const deadline = started + 10_500;
  const step = 1_500;

  if (chatIds.length === 0) {
    // MUHIM (so'rov bo'roniga qarshi): suhbatsiz foydalanuvchi uchun bo'sh
    // heartbeatni DARHOL qaytarmaymiz — klient javob bilanoq darhol qayta
    // so'raydi va bepul rejadagi CPU limiti tugaydi (1102 → barcha so'rovlar
    // 503 bo'ladi). Shuning uchun deadline'gacha kichik uyqu bilan kutamiz:
    // uzun-poll bir xil tezlikda ishlaydi, foydalanuvchi kuniga ~7k so'rovda qoladi.
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await new Promise((resolve) => setTimeout(resolve, Math.min(step, remaining)));
    }
    return NextResponse.json(heartbeat, { headers: noStore });
  }

  let iter = 0;

  while (Date.now() < deadline) {
    iter += 1;

    // 1) Yangi xabarlar (global kursor — barcha suhbatlarim bo'yicha)
    const fresh = await db
      .select(messageLiteColumns)
      .from(messages)
      .where(and(inArray(messages.chatId, chatIds), gt(messages.id, since), eq(messages.deleted, false)))
      .orderBy(asc(messages.id))
      .limit(40);

    if (fresh.length > 0) {
      const senderIds = [...new Set(fresh.map((row) => row.senderId).filter((id): id is number => !!id))];
      const senderRows = senderIds.length > 0 ? await db.select().from(users).where(inArray(users.id, senderIds)) : [];
      const senderMap = new Map(senderRows.map((row) => [row.id, row]));

      const replyIds = [...new Set(fresh.map((row) => row.replyToId).filter((id): id is number => !!id))];
      const replyRows =
        replyIds.length > 0
          ? await db
              .select({ id: messages.id, senderId: messages.senderId, body: messages.body, kind: messages.kind })
              .from(messages)
              .where(inArray(messages.id, replyIds))
          : [];
      const replyMap = new Map(replyRows.map((row) => [row.id, row]));

      const chatTitleRows = await db
        .select({ id: chats.id, title: chats.title })
        .from(chats)
        .where(inArray(chats.id, chatIds));
      const chatTitleMap = new Map(chatTitleRows.map((row) => [row.id, row.title]));

      const views: MessageView[] = fresh.map((row) => {
        const sender = row.senderId ? senderMap.get(row.senderId) : null;
        const reply = row.replyToId ? replyMap.get(row.replyToId) : null;
        const replySender = reply?.senderId ? senderMap.get(reply.senderId) : null;
        return {
          id: row.id,
          chatId: row.chatId,
          body: row.body,
          kind: row.kind,
          mediaUrl: row.mediaUrl,
          fileName: row.fileName,
          fileSize: row.fileSize,
          meta: row.meta ?? null,
          createdAt: new Date(row.createdAt).getTime(),
          senderId: row.senderId,
          senderName: sender?.name ?? chatTitleMap.get(row.chatId) ?? "Xabar",
          senderEmoji: sender?.emoji ?? "👤",
          senderColor: sender?.avatarColor ?? "#3b9bff",
          own: row.senderId === user.id,
          forwardedFrom: row.forwardedFrom,
          edited: !!row.editedAt,
          read: false,
          replyTo: reply
            ? {
                name: replySender?.name ?? "Xabar",
                body: reply.kind === "rasm" ? "Rasm" : reply.body,
                kind: reply.kind,
              }
            : null,
          reactions: [],
        };
      });

      const chatsList = await getChatSummaries(user.id);
      const unread = chatsList.reduce((total, chat) => total + chat.unread, 0);
      const call = rtcScope ? null : await incomingCallFor(user.id);
      const payload: SyncPayload = {
        ...heartbeat,
        cursor: fresh[fresh.length - 1].id,
        messages: views,
        chats: chatsList,
        unread,
        call,
      };
      return NextResponse.json(payload, { headers: noStore });
    }

    // 2) RTC rejim: signalari + xona/efir holati
    if (rtcScope) {
      const signals = await listSignals(rtcScope, rtcId, user.id, rsince);

      if (iter === 1 || iter % 3 === 0) {
        let room: RoomLite | null = null;
        let live: { status: string } | null = null;
        if (rtcScope === "qongiroq") {
          room = await roomLite(rtcId, user.id);
        } else {
          const status = await streamStatus(rtcId);
          live = status ? { status } : null;
        }
        if (iter > 1 && (room || live)) {
          // Xona holati mavjud — holat o'zgarishini aniqlash keyingi iteratsiyalarda
          const payload: SyncPayload = { ...heartbeat, signals, rsig: signals.at(-1)?.id ?? rsince, room, live };
          if (signals.length > 0 || (room && room.status !== "jiringlamoqda") || (live && live.status !== "jonli")) {
            return NextResponse.json(payload, { headers: noStore });
          }
        }
      }

      if (signals.length > 0) {
        const payload: SyncPayload = {
          ...heartbeat,
          signals,
          rsig: signals.at(-1)?.id ?? rsince,
        };
        return NextResponse.json(payload, { headers: noStore });
      }
    } else {
      // 3) Oddiy rejim: kelayotgan qo'ng'iroq kuzatuvi
      const call = await incomingCallFor(user.id);
      if (call) {
        const payload: SyncPayload = { ...heartbeat, call };
        return NextResponse.json(payload, { headers: noStore });
      }
    }

    // Onlayn holatni davriy yangilash (keshlangan — 30s da bir marta DB'ga yozadi)
    touchLastSeenThrottled(user.id);

    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(step, remaining)));
  }

  // Timeout — bo'sh yurak urishi (klient darhol qayta so'raydi)
  return NextResponse.json(heartbeat, { headers: noStore });
}

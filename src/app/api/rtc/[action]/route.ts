import { createHmac } from "node:crypto";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { rtcEvents, rtcSessions, rtcSignals, turnNodes, users } from "@/db/schema";
import { publicUser, requireUser } from "@/lib/auth";
import { randomToken } from "@/lib/crypto";
import {
  addSimulatedCalls,
  cleanupSignals,
  diagnosePath,
  ENGINE_VERSION,
  ensureTurnCapacity,
  ephemeralCredentials,
  failoverRelay,
  iceServersFor,
  myActiveCalls,
  pickRelay,
  policyStep,
  POLICY_LEVELS,
  qualityScore,
  recordRelayTelemetry,
  relaySnapshot,
  roomState,
  SESSIONS_PER_RELAY,
  verifyCredential,
  type Metrics,
  type PolicyState,
  type Relay,
} from "@/lib/rtc";
import { isOwner, publicCallQuality } from "@/lib/vault";
import { isBlockedBetween } from "@/lib/blocks";
import { enqueueJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ action: string }> };
type RelayRow = typeof turnNodes.$inferSelect;

async function body(req: Request): Promise<Record<string, unknown>> {
  return (await req.json().catch(() => ({}))) as Record<string, unknown>;
}

function relayPublic(r: RelayRow | null, owner: boolean) {
  if (!r) return null;
  if (!owner) return { id: r.id, name: `MediaGrid #${r.id.slice(-2)}`, score: Math.round(r.score) };
  return {
    id: r.id, name: r.name, host: r.host, port: r.port, city: r.city, region: r.region, zone: r.zone,
    protocol: r.protocol, transport: r.transport, rttMs: r.rttMs, loadPct: r.loadPct, score: r.score,
    ewmaRttMs: r.ewmaRttMs, ewmaLossPct: r.ewmaLossPct, failures: r.failures,
    activeSessions: r.activeSessions, softLimit: r.softLimit, hardLimit: r.hardLimit,
  };
}

/**
 * Signallash chiptasi (ticket): /api/rtc/ws ga ulanish uchun qisqa umrli HMAC.
 * Format: "<exp>.<base64url(HMAC-SHA256(secret, callId:userId:exp))>".
 * Worker (worker-entry.js) aynan shu formatni tekshiradi. Siri faqat muitdan.
 */
export function signalingTicket(callId: string, userId: string, ttlSeconds = 600): string {
  const secret = process.env.RTC_TICKET_SECRET ?? process.env.TURN_STATIC_AUTH_SECRET;
  if (!secret) throw new Error("RTC_TICKET_SECRET is not set");
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = createHmac("sha256", secret)
    .update(`${callId}:${userId}:${exp}`)
    .digest("base64url");
  return `${exp}.${sig}`;
}

/* ================================================================== */
/*  GET                                                                */
/* ================================================================== */

export async function GET(req: Request, ctx: Ctx) {
  const me = await requireUser();
  const owner = isOwner(me);
  const { action } = await ctx.params;
  const url = new URL(req.url);

  if (action === "credentials") {
    const exclude = url.searchParams.get("exclude")?.split(",").filter(Boolean) ?? [];
    const callId = url.searchParams.get("callId") ?? undefined;
    const relayOnly = url.searchParams.get("relayOnly") === "1";
    const zone = url.searchParams.get("zone") ?? undefined;

    const picked = await pickRelay({ exclude, zone, callId });
    const relay = picked.relay;

    if (callId && relay) {
      const rows = await db.select().from(rtcSessions).where(eq(rtcSessions.id, callId)).limit(1);
      const session = rows[0];
      if (session && session.relayId !== relay.id) {
        await db
          .update(rtcSessions)
          .set({ relayId: relay.id, relayHistory: [...(session.relayHistory ?? []), `${session.relayId ?? "none"}->${relay.id}`], reconnects: sql`${rtcSessions.reconnects} + 1` })
          .where(eq(rtcSessions.id, callId));
        await insertReturning(rtcEvents, { callId, userId: me.id, type: "switch", payload: { from: session.relayId, to: relay.id, exclude } });
      }
    }

    const { iceServers, credential, hasTurn } = await iceServersFor(me.id, { relayOnly });
    return Response.json({
      engine: ENGINE_VERSION,
      iceServers,
      hasTurn,
      credential: owner ? credential : null,
      relay: relayPublic(relay, owner),
      relayOnly,
      admission: picked.admission,
      matrix: owner ? picked.matrix : undefined,
      policy: { audioFirst: true, autoHeal: true, levels: Object.keys(POLICY_LEVELS) },
    });
  }

  if (action === "signal") {
    const callId = url.searchParams.get("callId") ?? "";
    const since = Number(url.searchParams.get("since") ?? 0);
    if (!callId) return Response.json({ signals: [] });
    if (Math.random() < 0.05) void cleanupSignals();
    const rows = await db
      .select()
      .from(rtcSignals)
      .where(and(eq(rtcSignals.callId, callId), gt(rtcSignals.id, since)))
      .orderBy(rtcSignals.id)
      .limit(120);
    return Response.json({
      signals: rows
        .filter((r) => r.toUserId === me.id || r.toUserId === null)
        .map((r) => ({ id: r.id, callId: r.callId, from: r.fromUserId, kind: r.kind, payload: r.payload, at: (r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()) })),
    });
  }

  if (action === "incoming") {
    /* 60 soniyadan eski "ringing" sessiyalar javobsiz qolgan — avtomatik "missed".
       CPU DIET (Error 1102 "Worker exceeded resource limits"): bu UPDATE har
       2s'lik polling'da yozildi — endi faqat ?sweep=1 bilan (klient ~12s'da bir).
       Oddiy polling FAQAT 1 SELECT qiladi. */
    if (url.searchParams.get("sweep") === "1") {
      await db
        .update(rtcSessions)
        .set({ status: "missed", endedAt: new Date(), endedReason: "javobsiz qoldi" })
        .where(and(eq(rtcSessions.status, "ringing"), sql`${rtcSessions.startedAt} < ${new Date(Date.now() - 60_000)}`))
        .catch(() => undefined);
    }

    const rows = await db
      .select({ s: rtcSessions, u: users })
      .from(rtcSessions)
      .innerJoin(users, eq(users.id, rtcSessions.callerId))
      .where(and(eq(rtcSessions.calleeId, me.id), eq(rtcSessions.status, "ringing"), sql`${rtcSessions.startedAt} > ${new Date(Date.now() - 60_000)}`))
      .orderBy(desc(rtcSessions.startedAt))
      .limit(3);
    const active = await myActiveCalls(me.id);
    const activePeers = active.length
      ? await db.select().from(users).where(inArray(users.id, active.map((a) => a.peerId).filter(Boolean) as string[]))
      : [];
    return Response.json({
      incoming: rows.map((r) => ({ callId: r.s.id, kind: r.s.kind, chatId: r.s.chatId, caller: publicUser(r.u), startedAt: r.s.startedAt.toISOString() })),
      resumable: active
        .filter((a) => a.status === "active")
        .map((a) => ({ callId: a.callId, kind: a.kind, peer: activePeers.find((p) => p.id === a.peerId) ? publicUser(activePeers.find((p) => p.id === a.peerId)!) : null })),
    });
  }

  if (action === "room") {
    const callId = url.searchParams.get("callId") ?? "";
    const room = await roomState(callId, me.id);
    if (!room) return Response.json({ error: "Xona topilmadi yoki ruxsat yo'q" }, { status: 404 });
    return Response.json({ room });
  }

  if (action === "session") {
    const callId = url.searchParams.get("callId") ?? "";
    const rows = await db.select().from(rtcSessions).where(eq(rtcSessions.id, callId)).limit(1);
    const s = rows[0];
    if (!s) return Response.json({ error: "Qo'ng'iroq topilmadi" }, { status: 404 });
    if (s.callerId !== me.id && s.calleeId !== me.id && !owner) return Response.json({ error: "forbidden" }, { status: 403 });
    const events = await db.select().from(rtcEvents).where(eq(rtcEvents.callId, callId)).orderBy(desc(rtcEvents.createdAt)).limit(40);
    const people = await db.select().from(users).where(inArray(users.id, [s.callerId, s.calleeId].filter(Boolean) as string[]));
    return Response.json({
      session: { ...s, startedAt: s.startedAt.toISOString(), answeredAt: s.answeredAt?.toISOString() ?? null, endedAt: s.endedAt?.toISOString() ?? null },
      events: events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
      people: people.map((p) => publicUser(p)),
      policy: POLICY_LEVELS,
    });
  }

  if (action === "diagnose") {
    if (!owner) return Response.json({ error: "forbidden" }, { status: 403 });
    return Response.json(await diagnosePath(me.id));
  }

  if (action === "turn") {
    await ensureTurnCapacity().catch(() => null);
    if (!owner) return Response.json({ public: true, quality: await publicCallQuality(me.id) });
    const snap = await relaySnapshot();
    return Response.json({
      ...snap,
      rule: `Har ${SESSIONS_PER_RELAY} parallel qo'ng'iroq → +1 TURN relay · limit yo'q`,
      config: {
        engine: ENGINE_VERSION,
        secretRef: "TURN_STATIC_AUTH_SECRET",
        secretConfigured: Boolean(process.env.TURN_STATIC_AUTH_SECRET),
        credentialScheme: "HMAC-SHA1 / HMAC-SHA256 · ephemeral (coturn use-auth-secret mos)",
        ttlSec: 43200,
        audioFirst: true,
        policyLevels: POLICY_LEVELS,
        congestion: "policy state-machine L0..L4 + hysteresis 5s",
        transport: ["udp:3478", "tcp:3478", "tls:5349"],
        admission: "soft/hard limit + avto-provisioning",
        unlimitedScale: true,
      },
      live: snap.summary.active,
    });
  }

  return Response.json({ error: "noma'lum action" }, { status: 400 });
}

/* ================================================================== */
/*  POST                                                               */
/* ================================================================== */

export async function POST(req: Request, ctx: Ctx) {
  const me = await requireUser();
  const owner = isOwner(me);
  const { action } = await ctx.params;
  const b = await body(req);

  /* ---------------- seans boshqaruvi ---------------- */
  if (action === "session") {
    const kind = String(b.kind ?? "video");

    if (b.act === "start") {
      try {
      const peerId = String(b.peerId ?? "");
      let peerRow: typeof users.$inferSelect | undefined;
      if (peerId && peerId !== me.id) {
        /* CPU DIET: blok + peer so'rovlari PARALLEL (ketma-ket emas) */
        const [blocked, peer] = await Promise.all([
          isBlockedBetween(me.id, peerId),
          db.select().from(users).where(eq(users.id, peerId)).limit(1),
        ]);
        if (blocked) return Response.json({ error: "Bu foydalanuvchi bilan qo'ng'iroq bloklangan" }, { status: 403 });
        peerRow = peer[0];
      }
      /* CPU DIET: start'da pickRelay OLIB TASHLANDI (3-4 DB so'rov).
         Media relay ICE tomonidan tanlanadi (Cloudflare TURN) — relay
         raqami credentials/heal chaqiruvlarida belgilanadi. */
      const row = (await insertReturning(rtcSessions, {
          chatId: (b.chatId as string) ?? null,
          kind: peerId && peerId !== me.id ? kind : "loopback",
          callerId: me.id,
          calleeId: peerRow?.id ?? me.id,
          status: "ringing",
          relayId: null,
          relayHistory: [],
          resyncToken: randomToken(16),
          policyLevel: "L0",
          quality: 100,
        }))[0];

      await insertReturning(rtcSignals, { callId: row!.id, fromUserId: me.id, toUserId: peerRow?.id ?? me.id, kind: "ring", payload: { callerName: me.name, kind } });

      /* Kiruvchi qo'ng'iroq push'i — ilova yopiq/fonda turganda ham jiringlaydi.
         CPU DIET: push NAVBAT orqali (rtc.push job) — pushToUser DB so'rovi va
         aes128gcm shifrlash request CPU'ridan chiqadi (waitUntil ham CPU hisoblanadi).
         O'z-o'ziga qo'ng'iroq (loopback) push qilmaymiz. Urgency very-high + TTL 65s. */
      const calleeIdForPush = row!.calleeId;
      if (calleeIdForPush && calleeIdForPush !== me.id) {
        void enqueueJob({
          kind: "rtc.push",
          payload: {
            userId: calleeIdForPush,
            push: {
              type: "call",
              callId: row!.id,
              callKind: kind,
              callerName: me.name,
              callerUsername: me.username,
              callerAvatar: me.avatarUrl ?? undefined,
              ts: Date.now(),
            },
            opts: { urgency: "very-high", ttlSec: 65 },
          },
        });
      }
      // TASK 1 (Spider Mesh): qo'ng'iroq boshlanishida sinxron ledger MUHR YO'Q.
      // Manba: rtc_sessions tranzaksiya yozuvi. Strukturali log yetarli.
      console.info(JSON.stringify({ level: "info", domain: "rtc", event: "session.started", callId: row!.id, kind }));

      const { iceServers, credential, hasTurn } = await iceServersFor(me.id);
      return Response.json({
        callId: row!.id,
        status: row!.status,
        resyncToken: row!.resyncToken,
        relay: null,
        iceServers,
        hasTurn,
        credential: owner ? credential : null,
        admission: { state: "open" },
        policy: POLICY_LEVELS,
        ticket: signalingTicket(row!.id, me.id),
      });
      } catch (e) {
        const err = e as Error & { cause?: { sqlMessage?: string; message?: string } };
        const detail = [err?.message ?? String(e), err?.cause ? String(err.cause.sqlMessage ?? err.cause.message ?? err.cause) : ""].filter(Boolean).join(" | ");
        console.error("[50gram][rtc:start]", detail);
        return Response.json({ error: "Qo'ng'iroq boshlanmadi", detail: detail.slice(0, 400) }, { status: 500 });
      }
    }

    const callId = String(b.callId ?? "");
    const rows = await db.select().from(rtcSessions).where(eq(rtcSessions.id, callId)).limit(1);
    const session = rows[0];
    if (!session) return Response.json({ error: "Qo'ng'iroq topilmadi" }, { status: 404 });

    if (b.act === "accept") {
      // TUZATISH: faqat "ringing" sessiya qabul qilinadi. Ilgari har qanday holat
      // (hatto "ended"/"missed" — bekor qilingan qo'ng'iroq) majburan "active"
      // qilinardi → qabul qilgan tomon hech kimga ulanmagan bir tomonlama
      // "ulanmoqda..." qo'ng'irog'ida qotib qolardi.
      if (session.status !== "ringing") {
        return Response.json(
          { error: "Qo'ng'iroq allaqachon tugagan (bekor qilingan yoki javobsiz)", callStatus: session.status },
          { status: 409 },
        );
      }
      /* CPU DIET: UPDATE + signal INSERT parallel; relay so'rovi olib tashlandi
         (mijoz relay'ni credentials/heal'da oladi). 5 so'rov → 2 so'rov. */
      await Promise.all([
        db.update(rtcSessions).set({ status: "active", answeredAt: new Date() }).where(eq(rtcSessions.id, callId)),
        db.insert(rtcSignals).values({ callId, fromUserId: me.id, toUserId: session.callerId, kind: "accept", payload: {} }),
      ]);
      const { iceServers, credential, hasTurn } = await iceServersFor(me.id);
      return Response.json({ callId, status: "active", relay: null, iceServers, hasTurn, credential: owner ? credential : null, resyncToken: session.resyncToken, ticket: signalingTicket(callId, me.id) });
    }

    if (b.act === "reject") {
      // Allaqachon tugagan sessiyani qayta "missed" qilmaslik (signal spamlanmasin)
      if (session.status !== "ringing") return Response.json({ callId, status: session.status });
      await db.update(rtcSessions).set({ status: "missed", endedAt: new Date(), endedReason: "rad etildi" }).where(eq(rtcSessions.id, callId));
      await db.insert(rtcSignals).values({ callId, fromUserId: me.id, toUserId: session.callerId, kind: "reject", payload: {} });
      return Response.json({ callId, status: "missed" });
    }

    if (b.act === "reconnect") {
      await db
        .update(rtcSessions)
        .set({ reconnects: sql`${rtcSessions.reconnects} + 1`, status: "active", iceState: "new", connState: "new" })
        .where(eq(rtcSessions.id, callId));
      const picked = await pickRelay({ exclude: session.relayId ? [session.relayId] : [] });
      await db.update(rtcSessions).set({ relayId: picked.relay?.id ?? session.relayId }).where(eq(rtcSessions.id, callId));
      await db.insert(rtcSignals).values({ callId, fromUserId: me.id, toUserId: session.callerId === me.id ? session.calleeId : session.callerId, kind: "restart", payload: { reason: "reconnect" } });
      const { iceServers, credential, hasTurn } = await iceServersFor(me.id, { relayOnly: true });
      return Response.json({ callId, status: "active", relayOnly: true, hasTurn, relay: relayPublic(picked.relay, owner), iceServers, credential: owner ? credential : null, ticket: signalingTicket(callId, me.id) });
    }

    if (b.act === "end") {
      // Terminal holatdagi sessiyani qayta yopmaslik — ikkinchi tomon duplicated
      // "hangup" signalni olmasin (masalan, ikkala qurilmadan bir vaqtda tugatilsa)
      if (session.status === "ended" || session.status === "missed") {
        return Response.json({ callId, status: session.status });
      }
      const m = (b.metrics ?? {}) as Metrics;
      await db
        .update(rtcSessions)
        .set({
          status: "ended",
          endedAt: new Date(),
          endedReason: String(b.reason ?? "tugatildi"),
          quality: qualityScore(m),
          avgRttMs: Math.round(m.rttMs ?? session.avgRttMs),
          avgLossPct: Math.round((m.lossPct ?? session.avgLossPct) * 10) / 10,
          avgJitterMs: Math.round((m.jitterMs ?? session.avgJitterMs) * 10) / 10,
          peakKbps: Math.max(session.peakKbps, Math.round(m.kbps ?? 0)),
          avgFps: Math.round((m.fps ?? session.avgFps) * 10) / 10,
          freezes: Math.max(session.freezes, Math.round(m.freezes ?? 0)),
          bytesSent: session.bytesSent + Math.round(Number(b.bytesSent ?? 0)),
          bytesRecv: session.bytesRecv + Math.round(Number(b.bytesRecv ?? 0)),
        })
        .where(eq(rtcSessions.id, callId));
      if (session.relayId) await recordRelayTelemetry(session.relayId, { rttMs: m.rttMs, lossPct: m.lossPct });
      const other = session.callerId === me.id ? session.calleeId : session.callerId;
      if (other) await db.insert(rtcSignals).values({ callId, fromUserId: me.id, toUserId: other, kind: "hangup", payload: { reason: String(b.reason ?? "tugatildi") } });
      // Jiringlab turgan qo'ng'iroq bekor qilinsa — qabul qiluvchi qurilmasidagi
      // bildirishnomani yopamiz (fonda/yopiq ilovada ham). CPU DIET: navbat orqali.
      if (other && other !== me.id && session.status === "ringing") {
        void enqueueJob({
          kind: "rtc.push",
          payload: { userId: other, push: { type: "call-cancelled", callId, ts: Date.now() }, opts: { urgency: "high", ttlSec: 30 } },
        });
      }
      console.info(JSON.stringify({ level: "info", domain: "rtc", event: "session.ended", callId, policy: session.policyLevel }));
      return Response.json({ callId, status: "ended" });
    }

    return Response.json({ error: "noma'lum act" }, { status: 400 });
  }

  /* ---------------- signallash ---------------- */
  if (action === "signal") {
    const callId = String(b.callId ?? "");
    if (!callId) return Response.json({ error: "callId kerak" }, { status: 400 });
    const row = (await insertReturning(rtcSignals, { callId, fromUserId: me.id, toUserId: (b.to as string) ?? null, kind: String(b.kind), payload: (b.payload ?? {}) as Record<string, unknown> }))[0];
    return Response.json({ ok: true, id: row!.id });
  }

  /* ---------------- WS chiptasini yangilash (uzoq qo'ng'iroqlar uchun) ---------------- */
  if (action === "ticket") {
    const callId = String(b.callId ?? "");
    const rows = await db.select().from(rtcSessions).where(eq(rtcSessions.id, callId)).limit(1);
    const s = rows[0];
    if (!s || (s.callerId !== me.id && s.calleeId !== me.id)) return Response.json({ error: "forbidden" }, { status: 403 });
    if (s.status !== "active" && s.status !== "ringing") return Response.json({ error: "Qo'ng'iroq faol emas" }, { status: 409 });
    return Response.json({ callId, ticket: signalingTicket(callId, me.id) });
  }

  /* ---------------- telemetriya → policy ---------------- */
  if (action === "stats") {
    const callId = String(b.callId ?? "");
    const m = (b.metrics ?? {}) as Metrics;
    const rows = await db.select().from(rtcSessions).where(eq(rtcSessions.id, callId)).limit(1);
    const session = rows[0];

    const prevState = ((session?.lastAdvice ?? {}) as { state?: PolicyState }).state ?? null;
    const { state, advice } = policyStep(prevState, m);
    const q = qualityScore(m);

    if (session) {
      await db
        .update(rtcSessions)
        .set({
          iceState: m.iceState ?? session.iceState,
          connState: m.connState ?? session.connState,
          candidateType: m.candidateType ?? session.candidateType,
          policyLevel: state.level,
          lastAdvice: { state, advice, metrics: m } as unknown as Record<string, unknown>,
          avgRttMs: Math.round(session.avgRttMs * 0.7 + (m.rttMs ?? 0) * 0.3),
          avgLossPct: Math.round((session.avgLossPct * 0.7 + (m.lossPct ?? 0) * 0.3) * 10) / 10,
          avgJitterMs: Math.round((session.avgJitterMs * 0.7 + (m.jitterMs ?? 0) * 0.3) * 10) / 10,
          peakKbps: Math.max(session.peakKbps, Math.round(m.kbps ?? 0)),
          avgFps: Math.round((session.avgFps * 0.7 + (m.fps ?? 0) * 0.3) * 10) / 10,
          freezes: Math.max(session.freezes, Math.round(m.freezes ?? 0)),
          quality: q,
          bytesSent: session.bytesSent + Math.round(Number(b.bytesSent ?? 0)),
          bytesRecv: session.bytesRecv + Math.round(Number(b.bytesRecv ?? 0)),
          heals: session.heals + (advice.escalated ? 1 : 0) + (b.healed ? 1 : 0),
          restarts: session.restarts + (b.restarted ? 1 : 0),
        })
        .where(eq(rtcSessions.id, callId));

      if (session.relayId) await recordRelayTelemetry(session.relayId, { rttMs: m.rttMs, lossPct: m.lossPct, failed: m.iceState === "failed" });
      if (advice.severity !== "ok" || advice.escalated || advice.deescalated) {
        await db.insert(rtcEvents).values({
          callId,
          userId: me.id,
          type: advice.level === "L4" ? "heal" : "stats",
          payload: { level: state.level, advice, metrics: m, quality: q } as unknown as Record<string, unknown>,
        });
      }
    }

    // Relay almashtirish kerak bo'lsa — server yangi relay + tayyor iceServers qaytaradi
    let relaySwitch = null;
    if (session && advice.relaySwitch && session.relayId) {
      const picked = await pickRelay({ exclude: [session.relayId] });
      if (picked.relay && picked.relay.id !== session.relayId) {
        const { iceServers, credential, hasTurn } = await iceServersFor(me.id, { relayOnly: m.candidateType === "relay" });
        await db
          .update(rtcSessions)
          .set({ relayId: picked.relay.id, relayHistory: [...(session.relayHistory ?? []), `${session.relayId}->${picked.relay.id}`], restarts: sql`${rtcSessions.restarts} + 1` })
          .where(eq(rtcSessions.id, callId));
        await db.insert(rtcEvents).values({ callId, userId: me.id, type: "switch", payload: { from: session.relayId, to: picked.relay.id, level: state.level } });
        relaySwitch = { relay: relayPublic(picked.relay, owner), iceServers, credential: owner ? credential : null };
      }
    }

    return Response.json({ ok: true, advice, quality: q, level: state.level, state, relaySwitch, engine: ENGINE_VERSION });
  }

  /* ---------------- relay telemetriyasi (alohida) ---------------- */
  if (action === "telemetry") {
    const relayId = String(b.relayId ?? "");
    const res = await recordRelayTelemetry(relayId, {
      rttMs: b.rttMs != null ? Number(b.rttMs) : undefined,
      lossPct: b.lossPct != null ? Number(b.lossPct) : undefined,
      failed: b.failed === true,
    });
    return Response.json(res);
  }

  /* ---------------- TURN boshqaruvi (faqat ega) ---------------- */
  if (action === "turn") {
    if (!owner) return Response.json({ error: "forbidden" }, { status: 403 });
    const act = String(b.act ?? "rebalance");

    if (act === "scale") {
      const add = Math.max(0, Math.min(500000, Number(b.addSessions ?? 250)));
      const total = await addSimulatedCalls(add);
      const res = await ensureTurnCapacity();
      return Response.json({ ok: true, added: add, simulatedTotal: total, created: res.created, ...(await relaySnapshot()) });
    }
    if (act === "add") {
      const snap = await relaySnapshot();
      const res = await ensureTurnCapacity(SESSIONS_PER_RELAY * (snap.summary.relayCount + 1));
      return Response.json({ ok: true, created: res.created, ...(await relaySnapshot()) });
    }
    if (act === "drain" || act === "online") {
      const id = String(b.id ?? "");
      await db.update(turnNodes).set({ status: act === "drain" ? "draining" : "online", failures: act === "online" ? 0 : sql`${turnNodes.failures}`, lastPing: new Date() }).where(eq(turnNodes.id, id));
      await ensureTurnCapacity();
      return Response.json({ ok: true, ...(await relaySnapshot()) });
    }
    if (act === "failover") {
      const id = String(b.id ?? "");
      const res = await failoverRelay(id, String(b.reason ?? "qo'lda failover"));
      return Response.json({ ok: true, ...res, ...(await relaySnapshot()) });
    }
    if (act === "ping") {
      const all = await db.select().from(turnNodes);
      for (const n of all) {
        const jitterSeed = (n.id.charCodeAt(n.id.length - 1) + Math.floor(Date.now() / 15000)) % 9;
        await recordRelayTelemetry(n.id, { rttMs: Math.max(4, n.rttMs + jitterSeed - 4), lossPct: Math.max(0, n.lossPct + (jitterSeed % 3) * 0.2 - 0.2) });
      }
      return Response.json({ ok: true, ...(await relaySnapshot()) });
    }

    await ensureTurnCapacity();
    return Response.json({ ok: true, ...(await relaySnapshot()) });
  }

  /* ---------------- mandat tekshirish ---------------- */
  if (action === "verify-credential") {
    const res = verifyCredential(String(b.username ?? ""), String(b.credential ?? ""), (b.algorithm as "HMAC-SHA1" | "HMAC-SHA256") ?? "HMAC-SHA1");
    return Response.json(res);
  }

  return Response.json({ error: "noma'lum action" }, { status: 400 });
}

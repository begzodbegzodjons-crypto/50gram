/**
 * 50gram — Ichki job ishlovchi (4-bosqich, TASK 8).
 * Worker queue consumer'i shu route'ga forward qiladi (lib'ga to'liq kirish uchun).
 * Himoya: x-internal-secret sarlavhasi (INTERNAL_JOB_SECRET ?? RTC_TICKET_SECRET).
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMembers } from "@/db/schema";
import { newId } from "@/lib/crypto";
import { flushBlockQueue, queueBlock } from "@/lib/ledger";
import { fanoutToUsers, type RealtimeEvent } from "@/lib/realtime-server";
import { pushConfigured, pushToUser, pushToUsers, type PushOpts, type PushPayload } from "@/lib/webpush";
import { retry, withTimeout } from "@/lib/timeout";

export const dynamic = "force-dynamic";

type Job = { kind: string; payload?: Record<string, unknown>; userIds?: string[]; keys?: string[]; key?: string; name?: string; by?: number; contentType?: string };

function secretOk(req: Request): boolean {
  const expected = process.env.INTERNAL_JOB_SECRET ?? process.env.RTC_TICKET_SECRET ?? "";
  if (!expected) return false; // secret yo'q bo'lsa umuman qabul qilinmaydi
  return req.headers.get("x-internal-secret") === expected;
}

export async function POST(req: Request) {
  if (!secretOk(req)) return Response.json({ error: "forbidden" }, { status: 403 });

  const job = (await req.json().catch(() => null)) as Job | null;
  if (!job?.kind) return Response.json({ error: "job.kind kerak" }, { status: 400 });

  try {
    switch (job.kind) {
      // Ledger yozuvlari — hash zanjiri bilan (retry + timeout bilan)
      case "ledger.append": {
        const payload = (job.payload ?? {}) as { kind?: "chat" | "post" | "profile" | "system" | "reaction"; refId?: string };
        if (!payload.refId || !payload.kind) return Response.json({ error: "payload.kind/refId kerak" }, { status: 400 });
        await withTimeout(
          retry(() => queueBlock({ kind: payload.kind!, refId: payload.refId!, payload: payload as Record<string, unknown> }), { attempts: 2, label: "job.ledger" }),
          6000,
          "job.ledger",
        );
        return Response.json({ ok: true });
      }

      // Bildirishnoma fanout — bir INSERT..SELECT (chat a'zolariga)
      // + Web Push: ilova yopiq/fonda turgan a'zolarga tizim bildirishnomasi.
      case "notification.push": {
        const p = (job.payload ?? {}) as { chatId?: string; senderId?: string; senderName?: string; text?: string };
        if (!p.chatId || !p.senderId) return Response.json({ error: "payload.chatId/senderId kerak" }, { status: 400 });
        await db.execute(
          sql`INSERT INTO ng_notifications (id, user_id, type, title, body, ref_id, created_at)
              SELECT ${newId()}, cm.user_id, 'message', ${p.senderName ?? "50gram"}, ${String(p.text ?? "").slice(0, 90)}, ${p.chatId}, NOW(3)
              FROM ng_chat_members cm WHERE cm.chat_id = ${p.chatId} AND cm.user_id <> ${p.senderId}`,
        );
        // Web Push fanout — ovozsiz rejimdagi (muted) a'zolarga yuborilmaydi.
        if (pushConfigured()) {
          const members = await db
            .select({ userId: chatMembers.userId })
            .from(chatMembers)
            .where(and(eq(chatMembers.chatId, p.chatId), sql`${chatMembers.userId} <> ${p.senderId}`, eq(chatMembers.muted, false)))
            .limit(200);
          if (members.length) {
            await pushToUsers(
              members.map((m) => m.userId),
              { type: "message", chatId: p.chatId, senderName: p.senderName ?? "50gram", text: String(p.text ?? "").slice(0, 120), ts: Date.now() },
              { urgency: "normal", ttlSec: 300 },
            ).catch(() => undefined);
          }
        }
        return Response.json({ ok: true });
      }

      // Qo'ng'iroq push'i — kiruvchi qo'ng'iroq (jiringlaydi) / bekor qilinishi.
      // CPU DIET: /api/rtc/session'dan to'g'ridan-to'g'ri push o'rniga navbat orqali
      // (request CPU limitidan Error 1102 chiqmasligi uchun).
      case "rtc.push": {
        const p = (job.payload ?? {}) as { userId?: string; push?: PushPayload; opts?: PushOpts };
        if (!p.userId || !p.push) return Response.json({ error: "rtc.push: userId/push kerak" }, { status: 400 });
        const r = await pushToUser(p.userId, p.push, p.opts ?? {}).catch(() => ({ sent: 0, dead: 0, skipped: 0 }));
        return Response.json({ ok: true, ...r });
      }

      // App darajasidagi WS fanout — TASK 3: xabar/typing/read/chat-updated
      // event'lari chat a'zolarining UserHub DO'lariga yuboriladi.
      case "realtime.fanout": {
        const p = (job.payload ?? {}) as { userIds?: string[]; chatId?: string; exclude?: string; event?: Record<string, unknown> };
        if (!p.chatId || !p.event) return Response.json({ error: "payload.chatId/event kerak" }, { status: 400 });
        let userIds = p.userIds;
        if (!userIds?.length) {
          const members = await db
            .select({ userId: chatMembers.userId })
            .from(chatMembers)
            .where(eq(chatMembers.chatId, p.chatId))
            .limit(200);
          userIds = members.map((m) => m.userId);
        }
        const targets = (userIds ?? []).filter((id) => !p.exclude || id !== p.exclude);
        if (targets.length) fanoutToUsers(targets, p.event as unknown as RealtimeEvent);
        return Response.json({ ok: true, delivered: targets.length });
      }

      // Ledger navbatini muhrlash — TASK 1 (perf): public health'dan olib tashlandi.
      // Endi FAQAT cron (worker scheduled → queue job) yoki owner endpoint chaqiradi.
      case "ledger.flush": {
        const r = await withTimeout(flushBlockQueue(200), 12000, "job.ledger.flush").catch(() => ({ sealed: -1 }));
        console.log(JSON.stringify({ level: "info", kind: "ledger_flush", sealed: (r as { sealed: number }).sealed }));
        return Response.json({ ok: true, sealed: (r as { sealed: number }).sealed });
      }

      // R2 cleanup — o'chirilgan media kalitlari (hozircha log; binding delete media route orqali)
      case "media.cleanup": {
        const keys = Array.isArray(job.keys) ? job.keys.slice(0, 50) : [];
        console.log(JSON.stringify({ level: "info", kind: "media_cleanup", count: keys.length }));
        return Response.json({ ok: true, deleted: 0 });
      }

      // Thumbnail ishlov berish — Workers'da sharp yo'q; TODO: Image binding
      case "media.thumbnail": {
        console.log(JSON.stringify({ level: "info", kind: "media_thumbnail_skip", key: job.key ?? "" }));
        return Response.json({ ok: true, skipped: true });
      }

      // Statistika — hozircha log (jadval yaratilganda DB'ga yoziladi)
      case "stats.increment": {
        console.log(JSON.stringify({ level: "info", kind: "stats_increment", name: job.name ?? "", by: job.by ?? 1 }));
        return Response.json({ ok: true });
      }

      default:
        return Response.json({ error: `noma'lum job.kind: ${job.kind}` }, { status: 400 });
    }
  } catch (e) {
    // retry qilinishi uchun 500 — queue consumer msg.retry() qiladi
    return Response.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}

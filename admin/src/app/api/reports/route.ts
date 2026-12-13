import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok, parsePaging, qsParam, withRetry } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Shikoyatlar markaziy navbati: yangi / ko'rilmoqda / yechilgan / rad + ob'ekt konteksti. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const status = qsParam(request, "status");

  try {
    const where: Record<string, unknown> = {};
    if (["yangi", "korilmoqda", "yechilgan", "rad"].includes(status)) where.status = status;

    const [rows, total, counts] = await Promise.all([
      withRetry(() => prisma.report.findMany({ where, orderBy: { id: "desc" }, skip: offset, take: limit })),
      withRetry(() => prisma.report.count({ where })),
      Promise.all([
        prisma.report.count({ where: { status: "yangi" } }),
        prisma.report.count({ where: { status: "korilmoqda" } }),
        prisma.report.count({ where: { status: "yechilgan" } }),
        prisma.report.count({ where: { status: "rad" } }),
      ]),
    ]);

    // Ob'ekt konteksti: har turdagi maqsad nomi/matni
    const userTargets = rows.filter((r) => r.targetType === "user").map((r) => r.targetId);
    const messageTargets = rows.filter((r) => r.targetType === "message").map((r) => r.targetId);
    const chatTargets = rows.filter((r) => r.targetType === "chat").map((r) => r.targetId);
    const reelTargets = rows.filter((r) => r.targetType === "reel").map((r) => r.targetId);
    const storyTargets = rows.filter((r) => r.targetType === "story").map((r) => r.targetId);
    const liveTargets = rows.filter((r) => r.targetType === "live").map((r) => r.targetId);

    const [users, msgs, chats, reels, stories, lives, reporterRows] = await Promise.all([
      userTargets.length > 0 ? prisma.user.findMany({ where: { id: { in: [...new Set(userTargets)] } }, select: { id: true, name: true, username: true } }) : Promise.resolve([]),
      messageTargets.length > 0 ? prisma.message.findMany({ where: { id: { in: [...new Set(messageTargets)] } }, select: { id: true, body: true, kind: true, chatId: true, senderId: true, deleted: true } }) : Promise.resolve([]),
      chatTargets.length > 0 ? prisma.chat.findMany({ where: { id: { in: [...new Set(chatTargets)] } }, select: { id: true, title: true, kind: true } }) : Promise.resolve([]),
      reelTargets.length > 0 ? prisma.reel.findMany({ where: { id: { in: [...new Set(reelTargets)] } }, select: { id: true, caption: true, userId: true } }) : Promise.resolve([]),
      storyTargets.length > 0 ? prisma.story.findMany({ where: { id: { in: [...new Set(storyTargets)] } }, select: { id: true, caption: true, userId: true } }) : Promise.resolve([]),
      liveTargets.length > 0 ? prisma.liveStream.findMany({ where: { id: { in: [...new Set(liveTargets)] } }, select: { id: true, title: true, hostId: true } }) : Promise.resolve([]),
      prisma.user.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.reporterId).filter((v): v is number => !!v))] } },
        select: { id: true, name: true },
      }),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const msgMap = new Map(msgs.map((m) => [m.id, m]));
    const chatMap = new Map(chats.map((c) => [c.id, c]));
    const reelMap = new Map(reels.map((r) => [r.id, r]));
    const storyMap = new Map(stories.map((s) => [s.id, s]));
    const liveMap = new Map(lives.map((l) => [l.id, l]));
    const reporterMap = new Map(reporterRows.map((r) => [r.id, r.name]));

    return ok({
      page,
      limit,
      total,
      counts: { yangi: counts[0], korilmoqda: counts[1], yechilgan: counts[2], rad: counts[3] },
      rows: rows.map((r) => {
        let target: { type: string; id: number; label: string } = { type: r.targetType, id: r.targetId, label: "—" };
        if (r.targetType === "user") {
          const u = userMap.get(r.targetId);
          target.label = u ? `${u.name} (@${u.username})` : "(topilmadi)";
        } else if (r.targetType === "message") {
          const m = msgMap.get(r.targetId);
          target.label = m ? `${m.deleted ? "[o'chirilgan] " : ""}${m.kind === "matn" ? m.body.slice(0, 80) : "[" + m.kind + "]"}` : "(topilmadi)";
        } else if (r.targetType === "chat") {
          const c = chatMap.get(r.targetId);
          target.label = c ? `${c.kind === "kanal" ? "Kanal" : "Guruh"}: ${c.title}` : "(topilmadi)";
        } else if (r.targetType === "reel") {
          const x = reelMap.get(r.targetId);
          target.label = x ? `Reels: ${(x.caption ?? "").slice(0, 60) || "—"} (muallif #${x.userId})` : "(topilmadi)";
        } else if (r.targetType === "story") {
          const s = storyMap.get(r.targetId);
          target.label = s ? `Hikoya: ${(s.caption ?? "").slice(0, 60) || "—"} (muallif #${s.userId})` : "(topilmadi)";
        } else if (r.targetType === "live") {
          const l = liveMap.get(r.targetId);
          target.label = l ? `Efir: ${l.title}` : "(topilmadi)";
        }
        return {
          id: r.id,
          targetType: r.targetType,
          targetId: r.targetId,
          targetLabel: target.label,
          targetExists: target.label !== "(topilmadi)",
          reason: r.reason,
          details: r.details,
          status: r.status,
          resolution: r.resolution,
          reporter: r.reporterId ? (reporterMap.get(r.reporterId) ?? `#${r.reporterId}`) : "avto-detect",
          createdAt: new Date(r.createdAt).toISOString(),
          resolvedAt: r.resolvedAt ? new Date(r.resolvedAt).toISOString() : null,
        };
      }),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

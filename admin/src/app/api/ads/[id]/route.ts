import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Reklama statistikasi + hisob-faktura ma'lumotlari. */
export async function GET(request: Request, context: Ctx) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const adId = Number(id);
  if (!Number.isInteger(adId)) return fail("Noto'g'ri ID");

  try {
    const ad = await prisma.ad.findUnique({ where: { id: adId } });
    if (!ad) return fail("Reklama topilmadi", 404);

    const [byChat, dailyViews, byCountry, settings, clickDaily] = await Promise.all([
      prisma.adView.groupBy({ by: ["chatId"], where: { adId }, _count: { _all: true }, orderBy: { _count: { chatId: "desc" } }, take: 20 }),
      prisma.$queryRawUnsafe(`select date_format(created_at, '%Y-%m-%d') d, count(*) c from ad_views where ad_id = ${adId} and created_at >= date_sub(now(), interval 14 day) group by d order by d`).catch(() => []),
      prisma.adView.groupBy({ by: ["country"], where: { adId, country: { not: null } }, _count: { _all: true }, orderBy: { _count: { country: "desc" } }, take: 20 }),
      prisma.appSetting.findUnique({ where: { k: "ads_revenue_share_pct" } }),
      prisma.$queryRawUnsafe(`select date_format(created_at, '%Y-%m-%d') d, count(*) c from ad_clicks where ad_id = ${adId} and created_at >= date_sub(now(), interval 14 day) group by d order by d`).catch(() => []),
    ]);

    const chatIds = byChat.map((c) => c.chatId).filter((v): v is number => typeof v === "number");
    const chats = chatIds.length > 0 ? await prisma.chat.findMany({ where: { id: { in: chatIds } }, select: { id: true, title: true, kind: true, ownerId: true } }) : [];
    const chatMap = new Map(chats.map((c) => [c.id, c]));

    const totalViews = ad.viewsCount;
    const sharePct = Number(settings?.v ?? 70);
    const ownerEarnings = chatIds.map((chatId) => {
      const views = byChat.find((c) => c.chatId === chatId)?._count._all ?? 0;
      const chat = chatMap.get(chatId);
      return {
        chatId,
        title: chat?.title ?? `#${chatId}`,
        kind: chat?.kind ?? "—",
        views,
        earned: totalViews > 0 ? Number(((Number(ad.bookedPrice) * (sharePct / 100) * views) / totalViews).toFixed(2)) : 0,
      };
    });

    const invoiceNo = `RF-${String(ad.id).padStart(5, "0")}`;

    return ok({
      ad: {
        id: ad.id,
        name: ad.name,
        advertiserName: ad.advertiserName,
        advertiserPhone: ad.advertiserPhone,
        body: ad.body,
        link: ad.link,
        mediaKind: ad.mediaKind,
        hasMedia: !!ad.mediaUrl,
        startDate: new Date(ad.startDate).toISOString(),
        endDate: new Date(ad.endDate).toISOString(),
        bookedDays: ad.bookedDays,
        bookedPrice: Number(ad.bookedPrice),
        price1Day: Number(ad.price1Day),
        price7Days: Number(ad.price7Days),
        placement: ad.placement,
        placementKind: ad.placementKind,
        targetChatIds: ad.targetChatIds ? JSON.parse(ad.targetChatIds) : [],
        audience: ad.audience,
        audienceCountry: ad.audienceCountry,
        audienceCity: ad.audienceCity,
        autoMode: ad.autoMode,
        showInGroups: ad.showInGroups,
        status: ad.status,
        views: ad.viewsCount,
        clicks: ad.clicksCount,
        ctr: ad.viewsCount > 0 ? Number(((ad.clicksCount / ad.viewsCount) * 100).toFixed(2)) : 0,
        created: new Date(ad.createdAt).toISOString(),
      },
      invoice: { no: invoiceNo, advertiserName: ad.advertiserName, advertiserPhone: ad.advertiserPhone, amount: Number(ad.bookedPrice), bookedDays: ad.bookedDays, startDate: new Date(ad.startDate).toISOString(), endDate: new Date(ad.endDate).toISOString(), views: ad.viewsCount, clicks: ad.clicksCount },
      byChat: ownerEarnings,
      byCountry: (byCountry as Array<{ country: string | null; _count: { _all: number } }>).filter((c) => c.country).map((c) => ({ country: String(c.country), views: Number(c._count._all) })),
      dailyViews: (dailyViews as Array<{ d: string; c: number | bigint }>).map((r) => ({ d: r.d, c: Number(r.c) })),
      dailyClicks: (clickDaily as Array<{ d: string; c: number | bigint }>).map((r) => ({ d: r.d, c: Number(r.c) })),
      sharePct,
      ownerEarnedTotal: ownerEarnings.reduce((sum, o) => sum + o.earned, 0),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

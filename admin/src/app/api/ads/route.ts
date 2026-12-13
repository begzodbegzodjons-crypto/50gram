import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok, parsePaging, qsParam } from "@/lib/paging";

export const dynamic = "force-dynamic";

type AdBody = {
  name?: string;
  advertiserName?: string;
  advertiserPhone?: string;
  mediaUrl?: string;
  mediaKind?: string;
  body?: string;
  link?: string;
  startDate?: string;
  endDate?: string;
  price1Day?: number;
  price7Days?: number;
  bookedDays?: number;
  placement?: string;
  placementKind?: string;
  targetChatIds?: number[];
  audience?: string;
  audienceCountry?: string;
  audienceCity?: string;
  autoMode?: string;
  showInGroups?: boolean;
};

/** Reklama ro'yxati + yangi reklama yaratish. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const { page, limit, offset } = parsePaging(request);
  const status = qsParam(request, "status");

  try {
    const where: Record<string, unknown> = {};
    if (["faol", "toxtatilgan", "tugagan", "ochirilgan"].includes(status)) where.status = status;
    const [rows, total] = await Promise.all([
      prisma.ad.findMany({ where, orderBy: { id: "desc" }, skip: offset, take: limit, select: { id: true, name: true, advertiserName: true, advertiserPhone: true, link: true, startDate: true, endDate: true, bookedDays: true, bookedPrice: true, price1Day: true, price7Days: true, placement: true, placementKind: true, audience: true, autoMode: true, status: true, viewsCount: true, clicksCount: true, createdAt: true, mediaKind: true } }),
      prisma.ad.count({ where }),
    ]);
    const now = new Date();
    return ok({
      page,
      limit,
      total,
      rows: rows.map((a) => ({
        id: a.id,
        name: a.name,
        advertiserName: a.advertiserName,
        advertiserPhone: a.advertiserPhone,
        link: a.link,
        mediaKind: a.mediaKind,
        startDate: new Date(a.startDate).toISOString(),
        endDate: new Date(a.endDate).toISOString(),
        bookedDays: a.bookedDays,
        bookedPrice: Number(a.bookedPrice),
        price1Day: Number(a.price1Day),
        price7Days: Number(a.price7Days),
        placement: a.placement,
        placementKind: a.placementKind,
        audience: a.audience,
        autoMode: a.autoMode,
        status: a.status,
        views: a.viewsCount,
        clicks: a.clicksCount,
        ctr: a.viewsCount > 0 ? Number(((a.clicksCount / a.viewsCount) * 100).toFixed(2)) : 0,
        earned: a.bookedPrice,
        created: new Date(a.createdAt).toISOString(),
        activeNow: a.status === "faol" && new Date(a.startDate) <= now && new Date(a.endDate) >= now,
      })),
    });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

export async function POST(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  let body: AdBody;
  try {
    body = (await request.json()) as AdBody;
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }

  const name = String(body.name ?? "").trim().slice(0, 120);
  const advertiserName = String(body.advertiserName ?? "").trim().slice(0, 120);
  const advertiserPhone = String(body.advertiserPhone ?? "").trim().slice(0, 32);
  const bodyText = String(body.body ?? "").slice(0, 2000);
  const link = String(body.link ?? "").trim().slice(0, 300);
  const startDate = body.startDate ? new Date(body.startDate) : null;
  const endDate = body.endDate ? new Date(body.endDate) : null;
  const price1Day = Number(body.price1Day ?? 0);
  const price7Days = Number(body.price7Days ?? 0);
  const bookedDays = Number(body.bookedDays ?? 1) === 7 ? 7 : 1;
  const placement = ["hamma", "tanlangan"].includes(String(body.placement)) ? String(body.placement) : "hamma";
  const placementKind = String(body.placementKind ?? "kanal") === "guruh" ? "guruh" : "kanal";
  const audience = ["hamma", "davlat", "shahar"].includes(String(body.audience)) ? String(body.audience) : "hamma";
  const audienceCountry = String(body.audienceCountry ?? "").trim().toUpperCase().slice(0, 8);
  const audienceCity = String(body.audienceCity ?? "").trim().slice(0, 80);
  const autoMode = ["har_5_post", "har_10_post", "har_15_min", "har_1_soat", "qolda"].includes(String(body.autoMode)) ? String(body.autoMode) : "har_5_post";
  const mediaKind = String(body.mediaKind ?? "rasm") === "video" ? "video" : "rasm";
  const mediaUrl = String(body.mediaUrl ?? "").slice(0, 9_000_000);

  if (name.length < 2) return fail("Reklama nomini kiriting");
  if (!startDate || isNaN(startDate.getTime())) return fail("Boshlanish sanasi noto'g'ri");
  if (!endDate || isNaN(endDate.getTime())) return fail("Tugash sanasi noto'g'ri");
  if (endDate <= startDate) return fail("Tugash sanasi boshlanishdan keyin bo'lishi kerak");
  if (bookedDays === 1 && price1Day <= 0) return fail("1 kunlik narxni kiriting");
  if (bookedDays === 7 && price7Days <= 0) return fail("7 kunlik narxni kiriting");
  if (placement === "tanlangan" && (!body.targetChatIds || body.targetChatIds.length === 0)) return fail("Kanal/guruh ID'larni kiriting");
  if (audience === "davlat" && audienceCountry.length !== 2) return fail("Davlat kodini kiriting (UZ, RU, ...)");
  if (audience === "shahar" && audienceCity.length < 2) return fail("Shahar nomini kiriting");
  if (mediaUrl && !/^(data:image|data:video|https?:\/\/)/.test(mediaUrl)) return fail("Media URL noto'g'ri (data: yoki https:// bo'lishi kerak)");
  if (link && !/^https?:\/\//.test(link)) return fail("Havola https:// bilan boshlanishi kerak");

  const bookedPrice = bookedDays === 1 ? price1Day : price7Days;

  try {
    const created = await prisma.ad.create({
      data: {
        name,
        advertiserName,
        advertiserPhone,
        mediaUrl: mediaUrl || null,
        mediaKind,
        body: bodyText || null,
        link,
        startDate,
        endDate,
        price1Day,
        price7Days,
        bookedDays,
        bookedPrice,
        placement,
        placementKind,
        targetChatIds: placement === "tanlangan" ? JSON.stringify((body.targetChatIds ?? []).slice(0, 200)) : null,
        audience,
        audienceCountry: audience === "davlat" ? audienceCountry : null,
        audienceCity: audience === "shahar" ? audienceCity : null,
        autoMode,
        showInGroups: !!body.showInGroups,
        status: "faol",
      },
      select: { id: true },
    });
    await audit({ action: "ad_yaratish", targetType: "ad", targetId: created.id, details: { name, bookedPrice, bookedDays }, request });
    return ok({ done: true, id: created.id });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

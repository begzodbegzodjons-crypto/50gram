import { NextResponse } from "next/server";
import { pool } from "@/db";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" } as const;

type AdRow = {
  id: number;
  name: string;
  body: string | null;
  link: string;
  media_url: string | null;
  media_kind: string;
  auto_mode: string;
};

/**
 * REKLAMA SERVISI (admin panel yaratgan reklama ilova ichida ko'rsatiladi).
 * GET /api/reklama?chat_id=12&post_count=7&since_post=5
 *   - chat bo'yicha mos reklama: joylashuv (hamma kanallar/guruhlar/tanlangan),
 *     auditoriya (so'rovchi davlat/shahari request.cf orqali), muddat, holat.
 *   - auto_mode: har_5_post/har_10_post — post_count % N == 0 bo'lsa;
 *     har_15_min/har_1_soat — foydalanuvchining oxirgi ko'rigidan shu vaqt o'tgan bo'lsa.
 *   - Ko'rsatilganda ad_views + ads.views_count hisoblanadi.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const user = await getSessionUser({ allowDemo: false });
  if (!user) return NextResponse.json({ ok: false, xato: "Kirish talab qilinadi" }, { status: 401, headers: noStore });

  const url = new URL(request.url);
  const chatId = Number(url.searchParams.get("chat_id") ?? 0);
  const postCount = Number(url.searchParams.get("post_count") ?? 0);
  if (!Number.isInteger(chatId) || chatId <= 0) return NextResponse.json({ ok: true, ad: null }, { headers: noStore });

  try {
    // Chat turi: reklama faqat kanal/guruh postlari orasida
    const chatRows = (await pool.execute("select kind, owner_id from chats where id = ? limit 1", [chatId])) as unknown as Array<Record<string, unknown>>;
    const chat = chatRows?.[0];
    if (!chat || (String(chat.kind) !== "kanal" && String(chat.kind) !== "guruh")) {
      return NextResponse.json({ ok: true, ad: null }, { headers: noStore });
    }
    const isGroup = String(chat.kind) === "guruh";

    // So'rovchi geo (auditoriya filtri)
    let country = "";
    let city = "";
    try {
      const mod = (await import("@opennextjs/cloudflare")) as { getCloudflareContext?: () => { cf?: Record<string, unknown> } };
      const cf = mod.getCloudflareContext?.()?.cf ?? {};
      country = String(cf.country ?? "").slice(0, 8);
      city = String(cf.city ?? "").slice(0, 80);
    } catch {
      /* lokal — geo yo'q */
    }

    // Faol reklama nomzodlari (muddat ichida, faol holatda)
    const ads = (await pool.execute(
      `select id, name, body, link, media_url, media_kind, auto_mode, placement, placement_kind, target_chat_ids,
              audience, audience_country, audience_city, show_in_groups
       from ads
       where status = 'faol' and start_date <= now(3) and end_date >= now(3)
       order by id desc limit 20`,
    )) as unknown as AdRow[];

    const candidates: AdRow[] = [];
    for (const ad of ads ?? []) {
      // Joylashuv mosligi
      const placement = String((ad as AdRow & { placement?: string }).placement ?? "hamma");
      const placementKind = String((ad as AdRow & { placement_kind?: string }).placement_kind ?? "kanal");
      if (placement === "tanlangan") {
        let ids: number[] = [];
        try {
          ids = JSON.parse(String((ad as AdRow & { target_chat_ids?: string }).target_chat_ids ?? "[]")) as number[];
        } catch {
          ids = [];
        }
        if (!ids.includes(chatId)) continue;
      } else if (placementKind === "guruh" && !isGroup) {
        continue;
      } else if (placementKind === "kanal" && isGroup) {
        // "Barcha kanallarda" tanlangan, lekin bu guruh — guruhlarda ko'rsatish yoqilmagan bo'lsa o'tkazib yuboriladi
        const showInGroups = String((ad as AdRow & { show_in_groups?: number }).show_in_groups ?? "0") === "1";
        if (!showInGroups) continue;
      }

      // Auditoriya mosligi (so'rovchi geo)
      const audience = String((ad as AdRow & { audience?: string }).audience ?? "hamma");
      if (audience === "davlat") {
        const want = String((ad as AdRow & { audience_country?: string }).audience_country ?? "");
        if (!country || country.toUpperCase() !== want.toUpperCase()) continue;
      } else if (audience === "shahar") {
        const want = String((ad as AdRow & { audience_city?: string }).audience_city ?? "").toLowerCase();
        if (!city || city.toLowerCase() !== want) continue;
      }

      // Avto-rejim mosligi
      const autoMode = String(ad.auto_mode ?? "har_5_post");
      if (autoMode === "har_5_post" || autoMode === "har_10_post") {
        const every = autoMode === "har_5_post" ? 5 : 10;
        if (postCount <= 0 || postCount % every !== 0) continue;
      } else if (autoMode === "har_15_min" || autoMode === "har_1_soat") {
        const minutes = autoMode === "har_15_min" ? 15 : 60;
        const lastRows = (await pool.execute(
          "select unix_timestamp(max(created_at)) ts from ad_views where ad_id = ? and user_id = ?",
          [ad.id, user.id],
        )) as unknown as Array<Record<string, unknown>>;
        const lastTs = Number(lastRows?.[0]?.ts ?? 0);
        if (lastTs > 0 && Date.now() / 1000 - lastTs < minutes * 60) continue;
      } else if (autoMode === "qolda") {
        continue; // qo'lda rejim — avtomatik ko'rsatilmaydi
      }

      candidates.push(ad);
      if (candidates.length >= 3) break;
    }

    if (candidates.length === 0) return NextResponse.json({ ok: true, ad: null }, { headers: noStore });

    // Rotatsiya: shu chatda so'nggi ko'rsatilganidan farqli bo'lishi uchun
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const ad = pick as AdRow & { placement?: string };

    // Ko'rish yozuvi — AWAIT qilinadi: Workers'da fire-and-forget yozuvlar
    // javob qaytgandan keyin isolate muzlashi tufayli YO'QOLISHI mumkin.
    try {
      await pool.execute("insert into ad_views (ad_id, user_id, chat_id, country, city) values (?, ?, ?, ?, ?)", [ad.id, user.id, chatId, country, city]);
      await pool.execute("update ads set views_count = views_count + 1 where id = ?", [ad.id]);
    } catch {
      /* statistika yozilmasa reklama baribir ko'rsatiladi */
    }

    return NextResponse.json(
      {
        ok: true,
        ad: { id: ad.id, name: ad.name, body: ad.body ?? "", link: ad.link, mediaUrl: ad.media_url, mediaKind: ad.media_kind },
      },
      { headers: noStore },
    );
  } catch {
    return NextResponse.json({ ok: true, ad: null }, { headers: noStore });
  }
}

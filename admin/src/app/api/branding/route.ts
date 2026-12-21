import { prisma } from "@/lib/prisma";
import { ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

/**
 * Brend ma'lumotlari — OMMAVIY (login sahifasi ham ishlatadi).
 * Faqat brend nomi, logotip, asosiy rang va standart mavzu qaytariladi.
 */
const KEYS = ["brand_app_name", "brand_logo", "panel_accent", "panel_default_theme"];

export async function GET() {
  try {
    const rows = await prisma.appSetting.findMany({ where: { k: { in: KEYS } } });
    const map: Record<string, string> = {};
    for (const row of rows) map[row.k] = row.v;
    return ok({
      appName: (map.brand_app_name ?? "").trim().slice(0, 40) || "50gram",
      logo: map.brand_logo ?? "",
      accent: map.panel_accent ?? "",
      defaultTheme: map.panel_default_theme === "light" ? "light" : "dark",
    });
  } catch {
    // Baza hali tayyor emas yoki so'rov yiqildi — standart brend bilan javob
    return ok({ appName: "50gram", logo: "", accent: "", defaultTheme: "dark" });
  }
}

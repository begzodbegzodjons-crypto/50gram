import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

const ALLOWED_KEYS = new Set([
  "app_latest_version",
  "app_min_version",
  "app_force_update",
  "reg_phone_required",
  "reg_one_phone_one_account",
  "default_group_permissions",
  "spam_same_text_limit",
  "ads_revenue_share_pct",
  "maintenance_mode",
  "maintenance_message",
]);

const DEFAULTS: Record<string, string> = {
  app_latest_version: "1.0.0",
  app_min_version: "1.0.0",
  app_force_update: "0",
  reg_phone_required: "1",
  reg_one_phone_one_account: "1",
  default_group_permissions: '{"send_messages":true,"add_members":true,"pin_messages":false,"delete_messages":false}',
  spam_same_text_limit: "5",
  ads_revenue_share_pct: "70",
  maintenance_mode: "0",
  maintenance_message: "Ilova texnik ishlar holatida — tez orada qaytamiz!",
};

/** Tizim sozlamalari (app_settings KV). */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  try {
    const rows = await prisma.appSetting.findMany({ where: { k: { in: [...ALLOWED_KEYS] } } });
    const map: Record<string, string> = { ...DEFAULTS };
    for (const row of rows) map[row.k] = row.v;
    return ok({ settings: map });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

export async function PUT(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  let body: { settings?: Record<string, string | number | boolean> };
  try {
    body = (await request.json()) as { settings?: Record<string, string | number | boolean> };
  } catch {
    return fail("Ma'lumot noto'g'ri");
  }
  const incoming = body.settings ?? {};
  const updates: Array<{ k: string; v: string }> = [];
  for (const [k, rawValue] of Object.entries(incoming)) {
    if (!ALLOWED_KEYS.has(k)) continue;
    const value = String(rawValue).slice(0, 4000);
    if (k === "default_group_permissions") {
      try {
        const parsed = JSON.parse(value);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return fail("Ruxsatlar JSON obyekt bo'lishi kerak");
      } catch {
        return fail("Ruxsatlar noto'g'ri JSON");
      }
    }
    if ((k === "app_latest_version" || k === "app_min_version") && !/^\d+\.\d+(\.\d+)?$/.test(value)) return fail("Versiya formati: 1.2 yoki 1.2.3");
    if ((k === "ads_revenue_share_pct" || k === "spam_same_text_limit") && (Number(value) < 0 || Number(value) > 100)) return fail(k === "spam_same_text_limit" ? "Limit 1-50 orasida" : "Ulush 0-100 orasida");
    updates.push({ k, v: value });
  }
  try {
    for (const u of updates) {
      await prisma.appSetting.upsert({
        where: { k: u.k },
        create: { k: u.k, v: u.v, updatedAt: new Date() },
        update: { v: u.v, updatedAt: new Date() },
      });
    }
    await audit({ action: "sozlama_yangilash", targetType: "settings", details: { keys: updates.map((u) => u.k) }, request });
    return ok({ done: true, count: updates.length });
  } catch (error) {
    return fail(String((error as Error)?.message ?? error).slice(0, 300), 500);
  }
}

import { prisma } from "@/lib/prisma";
import { guardAdmin } from "@/lib/admin-auth";
import { ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Topbar uchun sessiya ma'lumoti + brend admin nomi. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const expires = new Date(guard.admin.exp).toISOString();
  let adminName = "Admin";
  try {
    const row = await prisma.appSetting.findUnique({ where: { k: "brand_admin_name" } });
    if (row?.v?.trim()) adminName = row.v.trim().slice(0, 40);
  } catch {
    /* standart nom qoladi */
  }
  return ok({ admin: { id: "admin", phone: (process.env.ADMIN_PHONE ?? "").replace(/\d(?=\d{7})/g, "*"), name: adminName, expires } });
}

import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-auth";
import { ok } from "@/lib/paging";

export const dynamic = "force-dynamic";

/** Topbar uchun sessiya ma'lumoti. */
export async function GET(request: Request) {
  const guard = await guardAdmin();
  if (!guard.ok) return guard.response;
  const expires = new Date(guard.admin.exp).toISOString();
  return ok({ admin: { id: "admin", phone: (process.env.ADMIN_PHONE ?? "").replace(/\d(?=\d{7})/g, "*"), expires } });
}

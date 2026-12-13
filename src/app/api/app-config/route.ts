import { NextResponse } from "next/server";
import { appConfig } from "@/lib/admin-bridge";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" } as const;

/**
 * ILOVA KONFIGURATSIYASI (ommaviy qism) — texnik ishlar rejimi, versiya nazorati,
 * ro'yxatdan o'tish qoidalari. Admin paneldagi sozlamalar shu yerdan o'qiladi.
 */
export async function GET(): Promise<NextResponse> {
  const cfg = await appConfig();
  return NextResponse.json(
    {
      ok: true,
      maintenance: {
        on: (cfg.maintenance_mode ?? "0") === "1",
        message: cfg.maintenance_message ?? "",
      },
      version: {
        latest: cfg.app_latest_version ?? "",
        min: cfg.app_min_version ?? "",
        forceUpdate: (cfg.app_force_update ?? "0") === "1",
      },
      registration: {
        phoneRequired: (cfg.reg_phone_required ?? "1") === "1",
        onePhoneOneAccount: (cfg.reg_one_phone_one_account ?? "1") === "1",
      },
    },
    { headers: noStore },
  );
}

/**
 * Audit jurnali — har bir admin amali yoziladi (o'chirilmaydin, LOGS sahifasi).
 * IP va geo Cloudflare'dan olinadi.
 */
import { NextResponse } from "next/server";
import { getGeo } from "./geo";
import { getPrisma } from "./prisma";

export type AuditInput = {
  action: string;
  targetType?: string;
  targetId?: string | number;
  reason?: string;
  details?: Record<string, unknown>;
  request: Request;
};

export async function audit(input: AuditInput): Promise<void> {
  try {
    const geo = await getGeo(input.request);
    await getPrisma().adminLog.create({
      data: {
        action: input.action,
        targetType: input.targetType ?? "",
        targetId: String(input.targetId ?? ""),
        reason: (input.reason ?? "").slice(0, 280),
        details: (input.details ?? undefined) as never,
        ip: geo.ip,
        country: geo.country.slice(0, 8),
        city: geo.city.slice(0, 80),
      },
    });
  } catch (error) {
    // Audit yozuvi asosiy operatsiyani buzmasligi kerak, lekin xato ko'rinadigan bo'lsin
    console.error("audit yozilmadi:", input.action, error instanceof Error ? error.message : error);
  }
}

/** Xatolarni bir xil formatda qaytaruvchi yordamchi. */
export function apiError(message: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, xato: message }, { status, headers: { "Cache-Control": "no-store" } });
}

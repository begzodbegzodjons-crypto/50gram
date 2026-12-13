import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

/** Health gate — CI deploy'dan keyin tekshiriladi. */
export async function GET(): Promise<NextResponse> {
  const started = Date.now();
  try {
    await getPrisma().appSetting.findFirst({ where: { k: "__health__" } });
    return NextResponse.json({ ok: true, dbMs: Date.now() - started, service: "50gram-admin" }, { headers: noStore });
  } catch (error) {
    return NextResponse.json(
      { ok: false, dbMs: Date.now() - started, error: String((error as Error)?.message ?? error).slice(0, 200) },
      { status: 500, headers: noStore },
    );
  }
}

/** Sahifalash va javob yordamchilari. */
import { NextResponse } from "next/server";

export type Paging = { page: number; limit: number; offset: number };

export function parsePaging(request: Request, defaultLimit = 25, maxLimit = 100): Paging {
  const url = new URL(request.url);
  const page = Math.max(1, Math.floor(Number(url.searchParams.get("page") ?? "1") || 1));
  const limit = Math.min(maxLimit, Math.max(1, Math.floor(Number(url.searchParams.get("limit") ?? String(defaultLimit)) || defaultLimit)));
  return { page, limit, offset: (page - 1) * limit };
}

export function ok<T extends object>(data: T): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { headers: { "Cache-Control": "no-store" } });
}

export function fail(message: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, xato: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export function qsParam(request: Request, name: string): string {
  return (new URL(request.url).searchParams.get(name) ?? "").trim();
}

/** TiDB bepul tarifda so'rov vaqti-vaqti bilan 429/5xx — 1 marta qayta urinish. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastError: unknown = null;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const message = String((error as Error)?.message ?? error);
      if (!/429|too many|5\d\d|timeout|deadlock/i.test(message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300 * (i + 1)));
    }
  }
  throw lastError;
}

export function dayStartTashkent(now = new Date()): Date {
  // Asia/Tashkent = UTC+5 (yozgi vaqt yo'q)
  const tashkent = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const start = new Date(Date.UTC(tashkent.getUTCFullYear(), tashkent.getUTCMonth(), tashkent.getUTCDate()));
  return new Date(start.getTime() - 5 * 60 * 60 * 1000);
}

export function daysAgo(days: number, now = new Date()): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

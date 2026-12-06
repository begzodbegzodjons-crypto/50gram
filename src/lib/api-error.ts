/**
 * 50gram — Yagona xato/javob formati (4-bosqich, TASK 14).
 * { ok: false, error, code, ...extra } | { ok: true, ...data }
 * Kodlar: UNAUTHENTICATED 401 · FORBIDDEN 403 · NOT_FOUND 404 ·
 *         RATE_LIMITED 429 · VALIDATION_ERROR 400 · CONFLICT 409 · SERVER_ERROR 500
 */

export type ApiErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "SERVER_ERROR";

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  VALIDATION_ERROR: 400,
  CONFLICT: 409,
  SERVER_ERROR: 500,
};

export function apiError(message: string, status = 400, code: ApiErrorCode = "VALIDATION_ERROR", extra: Record<string, unknown> = {}) {
  return Response.json({ ok: false, error: message, code, ...extra }, { status });
}

export function apiErrorByCode(message: string, code: ApiErrorCode, extra: Record<string, unknown> = {}) {
  return apiError(message, STATUS_BY_CODE[code], code, extra);
}

export function apiOk<T extends Record<string, unknown>>(data: T = {} as T, status = 200) {
  return Response.json({ ok: true, ...data }, { status });
}

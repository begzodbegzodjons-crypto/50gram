import type { Context } from 'hono';
import { ZodError } from 'zod';

/** Barcha kutilgan xatoliklar shu sinf orqali tashlanadi. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST'): ApiError => new ApiError(400, code, message);
export const unauthorized = (message = 'Autentifikatsiya talab qilinadi'): ApiError =>
  new ApiError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Ruxsat etilmadi'): ApiError => new ApiError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Topilmadi'): ApiError => new ApiError(404, 'NOT_FOUND', message);
export const conflict = (message: string): ApiError => new ApiError(409, 'CONFLICT', message);
export const unprocessable = (message: string): ApiError => new ApiError(422, 'VALIDATION_ERROR', message);

const codeByStatus: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION_ERROR',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
};

/** Hono onError va notFound uchun yagona xato shakli. */
export function handleError(error: unknown, c: Context): Response {
  if (error instanceof ApiError) {
    return c.json({ error: { code: error.code, message: error.message } }, error.status as 400);
  }
  if (error instanceof ZodError) {
    const first = error.issues[0];
    const message = first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Ma\'lumotlar noto\'g\'ri';
    return c.json({ error: { code: 'VALIDATION_ERROR', message } }, 422);
  }
  if (error instanceof SyntaxError) {
    return c.json({ error: { code: 'BAD_REQUEST', message: 'JSON noto\'g\'ri' } }, 400);
  }
  console.error('Unhandled API error:', error);
  return c.json({ error: { code: 'INTERNAL_ERROR', message: 'Ichki xatolik' } }, 500);
}

export function errorCodeForStatus(status: number): string {
  return codeByStatus[status] ?? 'INTERNAL_ERROR';
}

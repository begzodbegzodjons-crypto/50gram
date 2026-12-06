/**
 * 50gram — Performance observability (4-bosqich, TASK 1).
 * requestId + endpoint timing + DB timing + slow-step loglari.
 * Har bir so'rov JSON log qilinadi: requestId, path, status, totalMs, marks.
 */

export type PerfMark = {
  requestId: string;
  path: string;
  method: string;
  startedAt: number;
  marks: { name: string; ms: number }[];
};

export function requestId(req: Request): string {
  return (
    req.headers.get("cf-ray") ??
    req.headers.get("x-request-id") ??
    crypto.randomUUID()
  );
}

export function createPerf(req: Request): PerfMark {
  const url = new URL(req.url);
  return {
    requestId: requestId(req),
    path: url.pathname,
    method: req.method,
    startedAt: Date.now(),
    marks: [],
  };
}

/** Muhim qadamni vaqtlab o'lchaydi; 250ms dan sekin bo'lsa warn log. */
export async function timed<T>(perf: PerfMark, name: string, fn: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  try {
    return await fn();
  } finally {
    const ms = Date.now() - t0;
    perf.marks.push({ name, ms });
    if (ms > 250) {
      console.warn(
        JSON.stringify({
          level: "warn",
          kind: "slow_step",
          requestId: perf.requestId,
          path: perf.path,
          step: name,
          ms,
        }),
      );
    }
  }
}

export function logRequestDone(perf: PerfMark, status: number) {
  const totalMs = Date.now() - perf.startedAt;
  const level = totalMs > 500 || status >= 500 ? "warn" : "info";
  console.log(
    JSON.stringify({
      level,
      kind: "request_done",
      requestId: perf.requestId,
      method: perf.method,
      path: perf.path,
      status,
      totalMs,
      marks: perf.marks,
    }),
  );
}

/**
 * Route handler'ni perf bilan o'raydi: kirishda createPerf, chiqishda
 * logRequestDone + `x-request-id` sarlavhasi, xatoda warn log + qayta otish.
 */
export async function withPerf(req: Request, handler: (perf: PerfMark) => Promise<Response>): Promise<Response> {
  const perf = createPerf(req);
  try {
    const res = await handler(perf);
    logRequestDone(perf, res.status);
    const headers = new Headers(res.headers);
    headers.set("x-request-id", perf.requestId);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } catch (e) {
    logRequestDone(perf, 500);
    throw e;
  }
}

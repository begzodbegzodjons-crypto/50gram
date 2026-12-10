import { NextResponse } from "next/server";

/**
 * Proksi (Cloudflare / preview sandbox) ortida `request.url` ichki manzilni
 * (0.0.0.0:3000) ko'rsatishi mumkin. Shu sababli autentifikatsiya route'lari
 * nisbiy `Location` bilan javob qaytaradi — brauzer uni o'zi joriy domenga
 * nisbatan hal qiladi. Bu iframe/proksi muhitlarida eng ishonchli usul.
 */
export function relativeRedirect(path: string, status = 303): NextResponse {
  return new NextResponse(null, {
    status,
    headers: {
      Location: path.startsWith("/") ? path : `/${path}`,
      "Cache-Control": "no-store",
    },
  });
}

export function publicBaseUrl(request: Request): string {
  const headerStore = request.headers;
  const forwardedHost = (headerStore.get("x-forwarded-host") ?? "").split(",")[0].trim();
  const host = forwardedHost || (headerStore.get("host") ?? "").trim() || "localhost:3000";
  const forwardedProto = (headerStore.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  const proto = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : "http";
  return `${proto}://${host}`;
}

export function publicUrl(request: Request, path: string): URL {
  return new URL(path.startsWith("/") ? path : `/${path}`, `${publicBaseUrl(request)}/`);
}

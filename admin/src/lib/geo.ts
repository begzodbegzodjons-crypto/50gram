/**
 * Haqiqiy IP + geolokatsiya — Cloudflare Workers'dan.
 * IP: CF-Connecting-IP sarlavhasi (Cloudflare tomonidan qo'yiladi, soxta bo'lmaydi).
 * Geo: request.cf obyekti (davlat, shahar, viloyat, lat/lon, ASN, ISP).
 *      OpenNext orqali `getCloudflareContext()` bilan olinadi; lokal dev'da
 *      mavjud bo'lmasa xavfsiz fallback.
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";

export type Geo = {
  ip: string;
  country: string;
  countryName: string;
  city: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  asn: number | null;
  isp: string;
  userAgent: string;
  device: string;
};

type CfData = {
  country?: string;
  city?: string;
  region?: string;
  latitude?: string;
  longitude?: string;
  asn?: number;
  asOrganization?: string;
};

export function parseDevice(ua: string): string {
  const s = ua.slice(0, 300);
  const android = /Android ([0-9.]+)/.exec(s);
  const iphone = /iPhone/.test(s);
  const ipad = /iPad/.test(s);
  const windows = /Windows NT ([0-9.]+)/.exec(s);
  const mac = /Mac OS X ([0-9_.]+)/.exec(s);
  const linux = /Linux/.test(s) && !android;
  const browser = /Edg\/([0-9.]+)/.exec(s)
    ? `Edge ${/Edg\/([0-9.]+)/.exec(s)![1].split(".")[0]}`
    : /OPR\/([0-9.]+)/.exec(s)
      ? `Opera ${/OPR\/([0-9.]+)/.exec(s)![1].split(".")[0]}`
      : /Firefox\/([0-9.]+)/.exec(s)
        ? `Firefox ${/Firefox\/([0-9.]+)/.exec(s)![1].split(".")[0]}`
        : /Chrome\/([0-9.]+)/.exec(s)
          ? `Chrome ${/Chrome\/([0-9.]+)/.exec(s)![1].split(".")[0]}`
          : /Version\/([0-9.]+).*Safari/.exec(s)
            ? `Safari ${/Version\/([0-9.]+).*Safari/.exec(s)![1].split(".")[0]}`
            : "Brauzer";
  if (android) return `Android ${android[1]} — ${browser}`;
  if (iphone) return `iPhone — ${browser}`;
  if (ipad) return `iPad — ${browser}`;
  if (windows) return `Windows — ${browser}`;
  if (mac) return `macOS — ${browser}`;
  if (linux) return `Linux — ${browser}`;
  return browser;
}

export async function getGeo(request: Request): Promise<Geo> {
  let cf: CfData = {};
  try {
    const ctx = getCloudflareContext() as { cf?: CfData };
    cf = ctx?.cf ?? {};
  } catch {
    // lokal dev — cf yo'q
  }
  const headers = request.headers;
  const ip = headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? (headers.get("x-forwarded-for") ?? "").split(",")[0].trim() ?? "";
  const ua = headers.get("user-agent") ?? "";
  const lat = cf.latitude ? Number(cf.latitude) : null;
  const lon = cf.longitude ? Number(cf.longitude) : null;
  return {
    ip,
    country: cf.country ?? headers.get("cf-ipcountry") ?? "",
    countryName: "",
    city: cf.city ?? "",
    region: cf.region ?? "",
    latitude: Number.isFinite(lat) ? lat : null,
    longitude: Number.isFinite(lon) ? lon : null,
    asn: typeof cf.asn === "number" ? cf.asn : null,
    isp: cf.asOrganization ?? "",
    userAgent: ua.slice(0, 400),
    device: parseDevice(ua),
  };
}

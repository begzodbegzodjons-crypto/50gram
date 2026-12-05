import { r2Config, r2Head, r2SignedGet } from "@/lib/r2";

export const dynamic = "force-dynamic";

const APK_KEY = process.env.APK_R2_KEY ?? "apk/50gram.apk";

/** Ommaviy APK yuklab olish: R2'dagi imzolangan havolaga yo'naltiradi (auth talab qilinmaydi). */
export async function GET() {
  const cfg = r2Config();
  if (!cfg) return Response.json({ error: "Media ombori sozlanmagan" }, { status: 503 });
  const info = await r2Head(APK_KEY).catch(() => ({ exists: false, size: 0, contentType: null }));
  if (!info.exists) {
    return Response.json(
      { error: "APK hozircha tayyorlanmoqda (CI'da qurilmoqda). Bir necha daqiqadan so'ng qayta urinib ko'ring.", key: APK_KEY },
      { status: 404 },
    );
  }
  return Response.redirect(r2SignedGet(APK_KEY, 900), 302);
}

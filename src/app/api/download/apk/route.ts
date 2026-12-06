import { r2GetStream, r2Head, r2SignedGet } from "@/lib/r2";

export const dynamic = "force-dynamic";

const APK_KEY = process.env.APK_R2_KEY ?? "apk/50gram.apk";

/**
 * Ommaviy APK yuklab olish (auth talab qilinmaydi).
 * Birinchi navbatda MEDIA binding orqali to'g'ridan-to'g'ri oqim (R2 S3
 * kalitlaridan mustaqil); binding mavjud bo'lmasa — imzolangan havolaga 302.
 */
export async function GET() {
  const obj = await r2GetStream(APK_KEY).catch(() => null);
  if (obj) {
    return new Response(obj.body, {
      headers: {
        "content-type": obj.contentType ?? "application/vnd.android.package-archive",
        "content-disposition": "attachment; filename=\"50gram.apk\"",
        "cache-control": "public, max-age=300",
      },
    });
  }
  const info = await r2Head(APK_KEY).catch(() => ({ exists: false, size: 0, contentType: null }));
  if (!info.exists) {
    return Response.json(
      { error: "APK hozircha tayyorlanmoqda (CI'da qurilmoqda). Bir necha daqiqadan so'ng qayta urinib ko'ring.", key: APK_KEY },
      { status: 404 },
    );
  }
  return Response.redirect(r2SignedGet(APK_KEY, 900), 302);
}

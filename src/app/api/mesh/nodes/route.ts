/**
 * Spider Mesh — qurilma tugunlari (TASK 6 / master-prompt "Qurilma tugunini
 * ro'yxatdan o'tkazish").
 *
 * Qoidalar:
 *  • sessiya tekshiriladi (requireUser);
 *  • standart holatda enabled=false — ishtirok FAQAT rozilik bilan (5-bq);
 *  • maksimal kvota MESH_MAX_QUOTA_BYTES (standart 5 GiB) dan oshmaydi;
 *  • bir foydalanuvchiga ko'pi bilan 10 ta tugun;
 *  • public key format tekshiriladi (base64, 32–512 bayt);
 *  • audit hodisasi async navbat orqali (request yiqilmaydi).
 */
import { and, eq } from "drizzle-orm";
import { db, insertReturning } from "@/db";
import { meshNodes } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { apiErrorByCode } from "@/lib/api-error";
import { enqueueJob } from "@/lib/jobs";
import { spiderFlags } from "@/lib/spider/flags";
import { rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

const MAX_NODES_PER_USER = 10;
const QUOTA_CHOICES = [0, 536870912, 1073741824, 2147483648, 5368709120]; // 0 | 512MB | 1GB | 2GB | 5GB

type Body = {
  deviceId?: string;
  platform?: string;
  publicKey?: string;
  quotaBytes?: number;
  wifiOnly?: boolean;
  chargingOnly?: boolean;
};

function validPublicKey(pk: string): boolean {
  if (!/^[A-Za-z0-9+/=_-]+$/.test(pk)) return false;
  try {
    const norm = pk.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = atob(norm + "=".repeat((4 - (norm.length % 4)) % 4));
    return bytes.length >= 32 && bytes.length <= 512;
  } catch {
    return false;
  }
}

/** GET /api/mesh/nodes — foydalanuvchi tugunlari + ishlatilish statistikasi. */
export async function GET(req: Request) {
  const user = await requireUser();
  const rl = await rateLimit(`mesh-nodes:${user.id}`, { limit: 60, windowSec: 60 });
  if (!rl.ok) return Response.json({ error: "Juda ko'p so'rov" }, { status: 429, headers: { "retry-after": String(rl.resetSec) } });

  const rows = await db.select().from(meshNodes).where(eq(meshNodes.userId, user.id));
  const flags = spiderFlags();
  return Response.json({
    nodes: rows.map((n) => ({
      id: n.id,
      deviceId: n.deviceId,
      platform: n.platform,
      enabled: n.enabled,
      wifiOnly: n.wifiOnly,
      chargingOnly: n.chargingOnly,
      quotaBytes: n.quotaBytes,
      usedBytes: n.usedBytes,
      reliabilityScore: n.reliabilityScore,
      lastSeenAt: n.lastSeenAt ? new Date(n.lastSeenAt).toISOString() : null,
      disabledAt: n.disabledAt ? new Date(n.disabledAt).toISOString() : null,
    })),
    meshEnabled: flags.enabled,
    peerDownloadEnabled: flags.peerDownloadEnabled,
    peerUploadEnabled: flags.peerUploadEnabled,
    maxQuotaBytes: flags.meshMaxQuotaBytes,
  });
}

/** POST /api/mesh/nodes — yangi tugun ro'yxati (standart: enabled=false). */
export async function POST(req: Request) {
  const user = await requireUser();
  const rl = await rateLimit(`mesh-register:${user.id}`, { limit: 10, windowSec: 300 });
  if (!rl.ok) return Response.json({ error: "Juda ko'p so'rov — keyinroq urinib ko'ring" }, { status: 429, headers: { "retry-after": String(rl.resetSec) } });

  if (!spiderFlags().enabled) {
    return apiErrorByCode("Spider Mesh hozircha o'chirilgan", "FORBIDDEN");
  }

  const body = (await req.json().catch(() => ({}))) as Body;
  const deviceId = String(body.deviceId ?? "").trim();
  const platform = String(body.platform ?? "web").toLowerCase();
  const publicKey = String(body.publicKey ?? "").trim();

  if (!deviceId || deviceId.length < 8 || deviceId.length > 80) {
    return apiErrorByCode("deviceId noto'g'ri (8–80 belgi)", "VALIDATION_ERROR");
  }
  if (!validPublicKey(publicKey)) {
    return apiErrorByCode("publicKey formati noto'g'ri (base64, 32–512 bayt)", "VALIDATION_ERROR");
  }
  if (!["web", "android", "ios", "desktop"].includes(platform)) {
    return apiErrorByCode("platform noto'g'ri", "VALIDATION_ERROR");
  }

  const flags = spiderFlags();
  const requested = Number(body.quotaBytes ?? 0);
  const quotaBytes = QUOTA_CHOICES.includes(requested) ? requested : 0;
  if (quotaBytes > flags.meshMaxQuotaBytes) {
    return apiErrorByCode("Kvota maksimal chegaradan katta", "VALIDATION_ERROR");
  }

  const existingRows = await db.select({ id: meshNodes.id, deviceId: meshNodes.deviceId }).from(meshNodes).where(eq(meshNodes.userId, user.id));
  if (existingRows.length >= MAX_NODES_PER_USER) {
    return apiErrorByCode(`Bir foydalanuvchiga ko'pi bilan ${MAX_NODES_PER_USER} ta tugun`, "CONFLICT");
  }
  const existing = existingRows.find((r) => r.deviceId === deviceId);

  // Standart holatda enabled=false — master-prompt 5-bq (rozilik alohida qadam)
  const values = {
    userId: user.id,
    deviceId,
    publicKey,
    platform,
    enabled: false,
    wifiOnly: body.wifiOnly !== false,
    chargingOnly: body.chargingOnly !== false,
    quotaBytes,
    disabledAt: new Date(),
  };

  if (existing) {
    await db.update(meshNodes).set(values).where(and(eq(meshNodes.id, existing.id), eq(meshNodes.userId, user.id)));
    return Response.json({ ok: true, nodeId: existing.id, enabled: false, reRegistered: true });
  }

  const [row] = await insertReturning(meshNodes, values);
  void enqueueJob({ kind: "ledger.append", payload: { kind: "system", refId: row!.id, event: "mesh.node.registered", platform, deviceId } });
  console.info(JSON.stringify({ level: "info", domain: "spider-mesh", event: "node.registered", userId: user.id, nodeId: row!.id, platform }));
  return Response.json({ ok: true, nodeId: row!.id, enabled: false });
}

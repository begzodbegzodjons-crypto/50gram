/**
 * Spider Mesh — MeshCoordinator Durable Object (TASK 5).
 *
 * HAR BIR saqlash obyekti uchun BITTA DO (idFromName(objectId)).
 * Vazifalar:
 *  • obyekt bo'yicha yaqinda mavjud tugunlarni kuzatish;
 *  • qisqa muddatli peer-transfer chiptalarini berish (≤3 peer + R2 fallback);
 *  • replika salomatligi tasdiqlarini qabul qilish;
 *  • eski (stale) tugunlar muddatini o'tkazib yuborish;
 *  • muvofiqlashtiruvchi faqat KOORDINATOR — u P2P saqlash tuguni EMAS.
 *
 * Doimiy metadata TiDB'da (ng_storage_* / ng_mesh_*); DO ichida faqat
 * VAQTINCHA holat (announce/expiry/chunk xaritalari) — DO yo'qolsa,
 * R2 taqchil bo'lmaydi (qabul: koordinator ishlamasa R2 ochiq qoladi).
 *
 * Discovery timeout ~300 ms: tanlov sekinlashsa DARHOL R2 fallback qaytadi
 * (quyida synchronous tanlov — kutish yo'q).
 */
import { pickPeers, ticketExpiry, type Candidate } from "../lib/spider/peer";

/* ---- Workers runtime minimal tiplari (tashqi paket talab qilmaydi) ---- */
interface DurableObjectStateLike {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put<T>(key: string, value: T): Promise<void>;
    delete(key: string): Promise<void>;
  };
}

export interface MeshCoordinatorEnv {
  MESH_COORDINATORS: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
}

type NodeEntry = {
  nodeId: string;
  userId: string;
  chunks: number[]; // tasdiqlangan (verified) chunk indexlari
  reliabilityScore: number;
  freeBytes: number;
  activeTransfers: number;
  recentFailures: number;
  quarantine: boolean;
  announcedAtMs: number;
  lastSeenMs: number; // endi — announce/confirm vaqti (ms oldin)
  sameOwner: boolean;
};

const STALE_MS = 5 * 60 * 1000; // 5 daqiqa heartbeat bermasa — manba emas
const TICKET_TTL_MS = 30_000; // qisqa muddatli chipta
const MAX_FAILURES_BEFORE_QUARANTINE = 3;

export class MeshCoordinator {
  private state: DurableObjectStateLike;
  private nodes = new Map<string, NodeEntry>();

  constructor(state: DurableObjectStateLike) {
    this.state = state;
  }

  private prune() {
    for (const [id, n] of this.nodes) {
      if (n.lastSeenMs > STALE_MS) this.nodes.delete(id);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();
    this.prune();
    try {
      if (request.method === "POST" && url.pathname === "/announce") {
        const b = (await request.json()) as {
          nodeId: string; userId: string; chunks?: number[]; reliabilityScore?: number; freeBytes?: number; objectOwnerId?: string;
        };
        if (!b?.nodeId || !b?.userId) return Response.json({ error: "nodeId va userId kerak" }, { status: 400 });
        this.nodes.set(b.nodeId, {
          nodeId: b.nodeId,
          userId: b.userId,
          chunks: Array.isArray(b.chunks) ? b.chunks.slice(0, 256).map(Number) : [],
          reliabilityScore: Math.min(100, Math.max(0, Number(b.reliabilityScore ?? 50))),
          freeBytes: Math.max(0, Number(b.freeBytes ?? 0)),
          activeTransfers: 0,
          recentFailures: 0,
          quarantine: false,
          announcedAtMs: now,
          lastSeenMs: 0,
          sameOwner: Boolean(b.objectOwnerId && b.objectOwnerId === b.userId),
        });
        return Response.json({ ok: true, ttlMs: STALE_MS });
      }

      if (request.method === "POST" && url.pathname === "/withdraw") {
        const b = (await request.json()) as { nodeId?: string };
        if (b?.nodeId) this.nodes.delete(b.nodeId);
        return Response.json({ ok: true });
      }

      if (request.method === "POST" && url.pathname === "/replica-confirm") {
        const b = (await request.json()) as { nodeId?: string; chunkIndex?: number; challengeOk?: boolean };
        const n = b?.nodeId ? this.nodes.get(b.nodeId) : undefined;
        if (!n) return Response.json({ ok: false, error: "tugun topilmadi" }, { status: 404 });
        n.lastSeenMs = 0;
        if (b.challengeOk && typeof b.chunkIndex === "number" && !n.chunks.includes(b.chunkIndex)) {
          n.chunks.push(b.chunkIndex);
        }
        return Response.json({ ok: true, verifiedChunks: n.chunks.length });
      }

      if (request.method === "POST" && url.pathname === "/failure") {
        const b = (await request.json()) as { nodeId?: string; reason?: string };
        const n = b?.nodeId ? this.nodes.get(b.nodeId) : undefined;
        if (n) {
          n.recentFailures += 1;
          n.activeTransfers = Math.max(0, n.activeTransfers - 1);
          if (n.recentFailures >= MAX_FAILURES_BEFORE_QUARANTINE) n.quarantine = true;
        }
        return Response.json({ ok: true, quarantined: Boolean(n?.quarantine) });
      }

      if (request.method === "GET" && url.pathname === "/sources") {
        const requesterUserId = url.searchParams.get("userId") ?? "";
        const requesterNodeId = url.searchParams.get("requesterNodeId") ?? "";
        const objectOwnerId = url.searchParams.get("objectOwnerId") ?? "";
        const chunks = (url.searchParams.get("chunks") ?? "")
          .split(",")
          .map((x) => parseInt(x, 10))
          .filter((x) => Number.isInteger(x))
          .slice(0, 16);

        // Ruxsat: so'rovchi obyekt egasi yoki obyekt oqimi uchun ruxsati API qatlamida
        // tekshirilgan (bu DO faqat koordinatsiya qiladi — avtorizatsiya Worker'da).
        const candidates: Candidate[] = [];
        for (const n of this.nodes.values()) {
          if (n.quarantine) continue;
          if (!n.chunks.some((c) => chunks.includes(c))) continue;
          candidates.push({
            nodeId: n.nodeId,
            reliabilityScore: n.reliabilityScore,
            lastSeenMs: n.lastSeenMs,
            freeBytes: n.freeBytes,
            activeTransfers: n.activeTransfers,
            recentFailures: n.recentFailures,
            sameOwner: Boolean(objectOwnerId && n.userId === objectOwnerId),
          });
        }

        // ≤3 nomzod; tanlov DARHOL (discovery < 300 ms kutishsiz) — bo'lmasa R2 fallback
        const picked = pickPeers(candidates, { maxPeers: 3, requesterNodeId });
        for (const p of picked) {
          const n = this.nodes.get(p.nodeId);
          if (n) n.activeTransfers = Math.min(9, n.activeTransfers + 1);
        }
        return Response.json({
          peers: picked.map((p) => ({
            nodeId: p.nodeId,
            score: Math.round(p.reliabilityScore),
            ticket: ticketExpiry(now, TICKET_TTL_MS),
            chunks,
          })),
          fallback: {
            type: "r2" as const,
            ticket: ticketExpiry(now, TICKET_TTL_MS),
            note: "peer mos kelmadi — R2'dan yuklab olish",
          },
          discoveredInMs: Date.now() - now,
        });
      }

      return Response.json({ error: "noma'lum yo'l" }, { status: 404 });
    } catch (e) {
      return Response.json({ error: String(e).slice(0, 200) }, { status: 500 });
    }
  }
}

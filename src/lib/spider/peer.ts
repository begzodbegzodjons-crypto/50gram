/**
 * Spider Mesh — peer tanlash algoritmi va fallback byudjeti (TASK 5/7).
 *
 * Faqat toza funksiyalar: DO (MeshCoordinator), mijoz va testlar bir xil
 * formuladan foydalanadi. Yozuvlar master-promptdagi `candidateScore`
 * spetsifikatsiyasi bilan BIR-BIR mos.
 */

export type Candidate = {
  nodeId: string;
  userId?: string;
  reliabilityScore: number;
  /** Oxirgi ko'rilishdan necha ms o'tgan. */
  lastSeenMs: number;
  freeBytes: number;
  activeTransfers: number;
  recentFailures: number;
  sameOwner: boolean;
};

export function candidateScore(c: Candidate): number {
  const freshness = Math.max(0, 100 - c.lastSeenMs / 1000);
  const capacity = Math.min(100, c.freeBytes / (1024 * 1024 * 100));
  const loadPenalty = c.activeTransfers * 15;
  const failurePenalty = c.recentFailures * 20;
  const ownerBonus = c.sameOwner ? 20 : 0;

  return (
    c.reliabilityScore * 0.45 +
    freshness * 0.25 +
    capacity * 0.15 +
    ownerBonus -
    loadPenalty -
    failurePenalty
  );
}

export type SelectionLimits = {
  maxPeers?: number;
  minReliability?: number;
  /** lastSeenMs bundan katta bo'lsa — eski (stale) hisoblanadi. */
  staleAfterMs?: number;
  maxActiveTransfers?: number;
  /** So'rovchi tugun ro'yxatga kirmaydi. */
  requesterNodeId?: string;
};

const DEFAULTS: Required<SelectionLimits> = {
  maxPeers: 3,
  minReliability: 30,
  staleAfterMs: 5 * 60 * 1000,
  maxActiveTransfers: 5,
  requesterNodeId: "",
};

/** Tanlov: yoqilgan + yangi + ishonchli + band emas; ball bo'yicha kamayish tartibida. */
export function pickPeers(candidates: Candidate[], limits: SelectionLimits = {}): Candidate[] {
  const lim = { ...DEFAULTS, ...limits };
  return candidates
    .filter((c) => {
      if (c.nodeId === lim.requesterNodeId) return false;
      if (c.reliabilityScore < lim.minReliability) return false;
      if (c.lastSeenMs > lim.staleAfterMs) return false;
      if (c.activeTransfers >= lim.maxActiveTransfers) return false;
      if (c.recentFailures >= 3) return false; // karantin: 3 ketma-ket hash xatosi
      return true;
    })
    .map((c) => ({ c, s: candidateScore(c) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, lim.maxPeers)
    .map((x) => x.c);
}

/** P2P fail → R2 fallback byudjeti: umumiy ishga tushirish byudjeti ichida. */
export function withinStartupBudget(startedAtMs: number, budgetMs: number, nowMs = Date.now()): boolean {
  return nowMs - startedAtMs < budgetMs;
}

/** Ko'chirma ticket kaliti — qisqa muddatli, HMAC imzoli (token URL'da ko'rinmaydi). */
export function ticketExpiry(nowMs: number, ttlMs = 30_000): number {
  return nowMs + ttlMs;
}

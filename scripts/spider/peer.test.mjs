/**
 * Spider Mesh peer tanlash — unit testlar (TASK 5 spetsifikatsiyasi).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateScore, pickPeers, withinStartupBudget } from "../../src/lib/spider/peer.ts";

test("candidateScore — master-prompt formulasi (ishonchlilik ustun)", () => {
  const s = candidateScore({ nodeId: "a", reliabilityScore: 100, lastSeenMs: 0, freeBytes: 0, activeTransfers: 0, recentFailures: 0, sameOwner: false });
  // reliability 45 + freshness 25 + capacity 0 + owner 0 - 0 - 0
  assert.equal(s, 70);
});

test("candidateScore — ownerBonus va jazolar", () => {
  const base = { reliabilityScore: 80, lastSeenMs: 0, freeBytes: 100 * 1024 * 1024, activeTransfers: 0, recentFailures: 0, sameOwner: false };
  const withOwner = candidateScore({ ...base, sameOwner: true });
  assert.ok(Math.abs(withOwner - candidateScore(base) - 20) < 1e-9);
  const penalized = candidateScore({ ...base, activeTransfers: 2, recentFailures: 1 });
  assert.ok(Math.abs(candidateScore(base) - penalized - 50) < 1e-9); // 2*15 + 1*20
});

test("pickPeers — eski (stale) tugunlar qaytarilmaydi", () => {
  const fresh = { nodeId: "fresh", reliabilityScore: 90, lastSeenMs: 10_000, freeBytes: 0, activeTransfers: 0, recentFailures: 0, sameOwner: false };
  const stale = { nodeId: "stale", reliabilityScore: 95, lastSeenMs: 6 * 60 * 1000, freeBytes: 0, activeTransfers: 0, recentFailures: 0, sameOwner: false };
  const picked = pickPeers([stale, fresh]);
  assert.deepEqual(picked.map((p) => p.nodeId), ["fresh"]);
});

test("pickPeers — karantin (3+ xato) va so'rovchi chetlatiladi", () => {
  const q = { nodeId: "quar", reliabilityScore: 99, lastSeenMs: 0, freeBytes: 0, activeTransfers: 0, recentFailures: 3, sameOwner: false };
  const self = { nodeId: "me", reliabilityScore: 99, lastSeenMs: 0, freeBytes: 0, activeTransfers: 0, recentFailures: 0, sameOwner: true };
  const good = { nodeId: "ok", reliabilityScore: 60, lastSeenMs: 1000, freeBytes: 0, activeTransfers: 0, recentFailures: 0, sameOwner: false };
  const picked = pickPeers([q, self, good], { requesterNodeId: "me" });
  assert.deepEqual(picked.map((p) => p.nodeId), ["ok"]);
});

test("pickPeers — ko'pi bilan 3 nomzod va ball tartibi", () => {
  const mk = (id, rel) => ({ nodeId: id, reliabilityScore: rel, lastSeenMs: 1000, freeBytes: 0, activeTransfers: 0, recentFailures: 0, sameOwner: false });
  const picked = pickPeers([mk("a", 30), mk("b", 90), mk("c", 60), mk("d", 80), mk("e", 40)]);
  assert.equal(picked.length, 3);
  assert.deepEqual(picked.map((p) => p.nodeId), ["b", "d", "c"]);
});

test("pickPeers — band tugun (maxActiveTransfers) o'tmaydi", () => {
  const busy = { nodeId: "busy", reliabilityScore: 99, lastSeenMs: 0, freeBytes: 0, activeTransfers: 5, recentFailures: 0, sameOwner: false };
  const idle = { nodeId: "idle", reliabilityScore: 40, lastSeenMs: 0, freeBytes: 0, activeTransfers: 0, recentFailures: 0, sameOwner: false };
  const picked = pickPeers([busy, idle]);
  assert.deepEqual(picked.map((p) => p.nodeId), ["idle"]);
});

test("withinStartupBudget — 1.5s byudjet", () => {
  assert.equal(withinStartupBudget(1000, 1500, 2000), true);
  assert.equal(withinStartupBudget(0, 1500, 1501), false);
});

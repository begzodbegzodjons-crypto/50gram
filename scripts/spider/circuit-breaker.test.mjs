/**
 * Spider Mesh circuit breaker — unit testlar (TASK 15).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CircuitBreaker } from "../../src/lib/spider/circuit-breaker.ts";

function make(cfg, t0 = 0) {
  let t = t0;
  const breaker = new CircuitBreaker(cfg, () => t);
  return { breaker, tick: (ms) => { t += ms; } };
}

const okPeer = { fallback: false, hashMismatch: false, startupMs: 100 };

test("sog'lom trafik — breaker CLOSED qoladi", () => {
  const { breaker } = make({});
  for (let i = 0; i < 500; i++) breaker.record(okPeer);
  assert.equal(breaker.current(), "closed");
  assert.equal(breaker.snapshot().attempts, 500);
});

test("fallback rate > 60% (100+ urinish) → OPEN: faqat R2", () => {
  const { breaker } = make({});
  let allowPeer = true;
  for (let i = 0; i < 150; i++) {
    const r = breaker.record(i < 120 ? { fallback: true, hashMismatch: false, startupMs: 100 } : okPeer);
    allowPeer = r.allowPeer;
  }
  assert.equal(breaker.current(), "open");
  assert.equal(allowPeer, false);
});

test("hash mismatch > 1% → OPEN", () => {
  const { breaker } = make({});
  let r;
  for (let i = 0; i < 150; i++) {
    r = breaker.record(i < 5 ? { fallback: false, hashMismatch: true, startupMs: 100 } : okPeer);
  }
  // 5/150 ≈ 3.3% > 1%
  assert.equal(breaker.current(), "open");
});

test("p95 startup > 1500ms → OPEN", () => {
  const { breaker } = make({});
  let r;
  for (let i = 0; i < 120; i++) {
    r = breaker.record(i < 110 ? { fallback: false, hashMismatch: false, startupMs: 1800 } : okPeer);
  }
  assert.equal(breaker.current(), "open");
});

test("OPEN → 30s dan keyin HALF-OPEN (1% probe)", () => {
  const { breaker, tick } = make({});
  for (let i = 0; i < 150; i++) breaker.record({ fallback: true, hashMismatch: false, startupMs: 100 });
  assert.equal(breaker.current(), "open");
  tick(31_000);
  const r = breaker.record(okPeer);
  assert.equal(r.state, "half-open");
  assert.equal(r.allowPeer, true); // birinchi probe doim sinovdan o'tadi
});

test("probe muvaffaqiyatli → close() CLOSED", () => {
  const { breaker, tick } = make({});
  for (let i = 0; i < 150; i++) breaker.record({ fallback: true, hashMismatch: false, startupMs: 100 });
  tick(31_000);
  breaker.record(okPeer);
  breaker.close();
  const r = breaker.record(okPeer);
  assert.equal(r.state, "closed");
  assert.equal(r.allowPeer, true);
});

test("breaker ochilganda ham metrikalarni snapshot qaytaradi", () => {
  const { breaker } = make({});
  for (let i = 0; i < 150; i++) breaker.record({ fallback: true, hashMismatch: false, startupMs: 100 });
  const snap = breaker.snapshot();
  assert.equal(snap.state, "open");
  assert.ok(snap.fallbackRate > 60);
  assert.equal(snap.p95StartupMs, 100);
});

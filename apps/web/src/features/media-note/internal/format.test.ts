import { describe, expect, it } from 'vitest';
import { formatDuration } from './format';

describe('formatDuration', () => {
  const cases = [
    { ms: 0, expected: '0:00' },
    { ms: -5_000, expected: '0:00' },
    { ms: 999, expected: '0:00' },
    { ms: 1_000, expected: '0:01' },
    { ms: 1_999, expected: '0:01' },
    { ms: 59_999, expected: '0:59' },
    { ms: 60_000, expected: '1:00' },
    { ms: 61_500, expected: '1:01' },
    { ms: 599_999, expected: '9:59' },
    { ms: 3_600_000, expected: '1:00:00' },
    { ms: 3_661_000, expected: '1:01:01' },
    { ms: 36_000_000, expected: '10:00:00' },
  ] as const;

  for (const { ms, expected } of cases) {
    it(`formats ${ms} ms as ${expected}`, () => {
      expect(formatDuration(ms)).toBe(expected);
    });
  }

  it('handles non-finite values', () => {
    expect(formatDuration(Number.NaN)).toBe('0:00');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('0:00');
    expect(formatDuration(Number.NEGATIVE_INFINITY)).toBe('0:00');
  });
});

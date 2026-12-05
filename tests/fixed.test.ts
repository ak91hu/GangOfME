import { describe, expect, it } from 'vitest';
import { ONE, atan2, cos, deg, fx, hrand, isqrt, len, mul, sin, PCG32 } from '../src/core/fixed';

describe('fixed-point math', () => {
  it('multiplies and converts', () => {
    expect(mul(fx(1.5), fx(2))).toBe(fx(3));
    expect(fx(0.5)).toBe(ONE / 2);
  });
  it('has a consistent sine table', () => {
    expect(sin(0)).toBe(0);
    expect(cos(0)).toBe(ONE);
    expect(sin(1024)).toBe(ONE);
    expect(Math.abs(sin(deg(30)) - ONE / 2)).toBeLessThan(40);
  });
  it('computes atan2 in all octants', () => {
    for (let a = 0; a < 4096; a += 37) {
      const r = atan2(sin(a), cos(a));
      const d = Math.min(Math.abs(r - a), 4096 - Math.abs(r - a));
      expect(d).toBeLessThanOrEqual(2);
    }
  });
  it('computes exact integer square roots', () => {
    for (const n of [0, 1, 2, 3, 4, 15, 16, 17, 99999999, 2 ** 52]) {
      const r = isqrt(n);
      expect(r * r).toBeLessThanOrEqual(n);
      expect((r + 1) * (r + 1)).toBeGreaterThan(n);
    }
    expect(len(fx(3), fx(4))).toBe(fx(5));
  });
  it('PCG32 and hash randomness are reproducible', () => {
    const a = new PCG32(42);
    const b = new PCG32(42);
    for (let i = 0; i < 10; i++) expect(a.next()).toBe(b.next());
    expect(hrand(1, 2, 3, 4)).toBe(hrand(1, 2, 3, 4));
    expect(hrand(1, 2, 3, 4)).not.toBe(hrand(1, 2, 3, 5));
  });
});

// Fixed-point arithmetic (Q16.16): the simulation never stores floating-point state.
// Every position, velocity and distance is an integer, 1 tile = 65,536 units.
// JS numbers are exact integers up to 2^53; with a 72 × 40 tile map all
// intermediate products stay well inside that range.

export const ONE = 65536;
export const HALF = 32768;
export const ANG = 4096; // full circle in angle units
export const ANG_MASK = 4095;

/** Convert a constant (init time only; the result is an integer). */
export const fx = (n: number): number => Math.round(n * ONE);
export const toFloat = (v: number): number => v / ONE;

export const mul = (a: number, b: number): number => Math.trunc((a * b) / ONE);
export const div = (a: number, b: number): number => (b === 0 ? 0 : Math.trunc((a * ONE) / b));

/** Degrees → angle units (0..4095). */
export const deg = (d: number): number => Math.round((d * ANG) / 360);

// 4096-entry sine table in Q16.16, rounded to integers.
export const SIN = new Int32Array(ANG);
for (let i = 0; i < ANG; i++) SIN[i] = Math.round(Math.sin((i * 2 * Math.PI) / ANG) * ONE);

export const sin = (a: number): number => SIN[a & ANG_MASK];
export const cos = (a: number): number => SIN[(a + 1024) & ANG_MASK];

// atan table: t = 0..1 (1024 steps) → angle 0..512 (45°)
const ATAN = new Int32Array(1025);
for (let i = 0; i <= 1024; i++) ATAN[i] = Math.round((Math.atan(i / 1024) * ANG) / (2 * Math.PI));

/** Integer atan2: returns 0..4095 angle units. */
export function atan2(dy: number, dx: number): number {
  if (dx === 0 && dy === 0) return 0;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  let a: number;
  if (ax >= ay) a = ATAN[Math.trunc((ay * 1024) / ax)];
  else a = 1024 - ATAN[Math.trunc((ax * 1024) / ay)];
  if (dx < 0) a = 2048 - a;
  if (dy < 0) a = ANG - a;
  return a & ANG_MASK;
}

/** Integer square root (floor), n ≤ 2^53. */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

/** Vector length in fixed point (input and output are Q16.16). */
export const len = (dx: number, dy: number): number => isqrt(dx * dx + dy * dy);

/** Difference of two angles in the range −2048..2047. */
export function angDiff(a: number, b: number): number {
  let d = (a - b) & ANG_MASK;
  if (d >= 2048) d -= ANG;
  return d;
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Rotate toward a target angle by at most `step` units. */
export function turnToward(cur: number, target: number, step: number): number {
  const d = angDiff(target, cur);
  if (d > step) return (cur + step) & ANG_MASK;
  if (d < -step) return (cur - step) & ANG_MASK;
  return target & ANG_MASK;
}

// --- Deterministic randomness ------------------------------------------------

/** PCG32 (BigInt, 64-bit state) for subsystem seeds derived from the raid seed. */
export class PCG32 {
  private state = 0n;
  private inc = 0n;
  private static readonly MUL = 6364136223846793005n;
  private static readonly M64 = (1n << 64n) - 1n;
  constructor(seed: number, stream = 54) {
    this.inc = ((BigInt(stream) << 1n) | 1n) & PCG32.M64;
    this.next();
    this.state = (this.state + BigInt(seed >>> 0)) & PCG32.M64;
    this.next();
  }
  next(): number {
    const old = this.state;
    this.state = (old * PCG32.MUL + this.inc) & PCG32.M64;
    const xorshifted = Number((((old >> 18n) ^ old) >> 27n) & 0xffffffffn);
    const rot = Number(old >> 59n);
    return ((xorshifted >>> rot) | (xorshifted << ((32 - rot) & 31))) >>> 0;
  }
  /** Integer in [lo, hi]. */
  range(lo: number, hi: number): number {
    return lo + (this.next() % (hi - lo + 1));
  }
}

/**
 * Counter-based hash randomness: the same (seed, entity, tick, index) always
 * yields the same value no matter what happened elsewhere on the map. A guard's
 * shot spread therefore does not change just because the present fired somewhere
 * else: the butterfly effect is physical, never random.
 */
export function hrand(seed: number, a: number, b: number, c: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (a >>> 0), 0x85ebca6b);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h ^ (c >>> 0), 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x165667b1);
  h ^= h >>> 13;
  return h >>> 0;
}

/** FNV-1a state hash over integers. */
export class Hasher {
  h = 0x811c9dc5;
  int(v: number): void {
    let x = v | 0;
    for (let i = 0; i < 4; i++) {
      this.h ^= x & 0xff;
      this.h = Math.imul(this.h, 0x01000193);
      x >>>= 8;
    }
    // bits above 32 (positions fit, but be safe)
    const hi = Math.floor(v / 4294967296) | 0;
    if (hi !== 0 && hi !== -1) {
      this.h ^= hi & 0xff;
      this.h = Math.imul(this.h, 0x01000193);
    }
  }
  get value(): number {
    return this.h >>> 0;
  }
}

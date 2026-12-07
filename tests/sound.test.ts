import { describe, expect, it } from 'vitest';
import { fx } from '../src/core/fixed';
import { Grid, wallsBetween } from '../src/core/map';

describe('noise through walls', () => {
  const g = Grid.fromRows([
    '##############',
    '#....#..#....#',
    '#....#..#....#',
    '#....##.#....#',
    '##############',
  ]);
  it('counts each wall crossed once, however thick', () => {
    expect(wallsBetween(g, fx(1.5), fx(1.5), fx(4.5), fx(1.5), null)).toBe(0);
    expect(wallsBetween(g, fx(1.5), fx(1.5), fx(6.5), fx(1.5), null)).toBe(1);
    expect(wallsBetween(g, fx(1.5), fx(1.5), fx(10.5), fx(1.5), null)).toBe(2);
    // the two-tile-thick wall on row 3 is still one crossing
    expect(wallsBetween(g, fx(1.5), fx(3.5), fx(7.5), fx(3.5), null)).toBe(1);
  });
  it('stops counting at the cap', () => {
    const wide = Grid.fromRows(['#.#.#.#.#']);
    expect(wallsBetween(wide, fx(1.5), fx(0.5), fx(7.5), fx(0.5), null)).toBe(3);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planReplay } from '../src/core/headless';
import { simulateReplay } from '../src/core/raid';

// Golden replays: the per-second state hash sequence of every reference raid is
// committed. Any rule change that alters the simulation must update them on purpose
// (npm run golden:update) in a reviewed change.
const golden = JSON.parse(readFileSync(new URL('./golden/golden.json', import.meta.url), 'utf8')) as Record<string, { hashes: number[][]; total: number }>;

describe('golden replays', () => {
  for (const [id, g] of Object.entries(golden)) {
    it(`${id} matches the committed hash sequence`, () => {
      const { results } = simulateReplay(planReplay(id));
      results.forEach((r, i) => {
        const first = r.hashes.findIndex((h, s) => h !== g.hashes[i][s]);
        if (first >= 0) throw new Error(`${id} loop ${i + 1}: first divergence at second ${first + 1}`);
        expect(r.hashes.length).toBe(g.hashes[i].length);
      });
    });
  }
});

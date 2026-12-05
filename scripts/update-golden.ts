// Regenerates tests/golden/golden.json from the designer reference plans.
import { writeFileSync } from 'node:fs';
import { playPlan } from '../src/core/headless';
import { PLANS } from '../src/core/plans';

const out: Record<string, { hashes: number[][]; total: number }> = {};
for (const id of Object.keys(PLANS)) {
  const raid = playPlan(PLANS[id]);
  out[id] = { hashes: raid.kept.map((k) => k.result.hashes), total: raid.score()!.total };
  console.log(id, out[id].total, raid.score()!.rating);
}
writeFileSync(new URL('../tests/golden/golden.json', import.meta.url), JSON.stringify(out));

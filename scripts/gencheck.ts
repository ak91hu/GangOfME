// Smoke test: every campaign contract and some depth levels simulate a full idle loop without errors.
import { generateDepth } from '../src/core/procgen';
import { Raid } from '../src/core/raid';
const cfgs: [number, number][] = [];
for (const d of [1, 2, 3, 4, 5]) for (const i of [0, 1, 2, 3]) cfgs.push([1000 * d + 37 * i + 11, d]);
cfgs.push([5011, 8], [4085, 6], [4048, 6], [123, 9], [99, 12]);
for (const [seed, depth] of cfgs) {
  const lv = generateDepth(seed, depth).level;
  const raid = new Raid({ level: lv, seed: 1, loops: 4, loopTicks: 3600, undos: 1, retakes: true, modifiers: ['armored', 'fog'], kitLevel: 1 });
  const w = raid.newWorld({ kit: 'gunner', gadget: 'smoke', gear: 'none', spawn: 1 });
  let i = 0;
  while (!w.over) { w.step({ mx: 100, my: (i++ >> 6) % 2 ? 60 : -60, aim: 0, b: 1 }); }
  console.log(lv.id, 'par', lv.par, 'enemies', lv.enemies.length, 'alarm', w.alarmTick, 'done', w.presentDone);
}

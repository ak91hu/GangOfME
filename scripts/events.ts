// Print the final timeline's key events of a designer plan (used to time the teaser shots).
import { playPlan } from '../src/core/headless';
import { PLANS } from '../src/core/plans';
const raid = playPlan(PLANS[process.argv[2] ?? 'dokk7']);
for (const k of raid.kept) {
  const r = k.result;
  console.log(`loop ${r.loop} loot ${r.lootValue} alarm ${r.alarmTick} end ${r.presentEnd}`);
  console.log('  ' + r.events.filter((e) => !['spawn'].includes(e.type)).map((e) => `${e.t}:${e.type}/${e.u}`).join(' '));
}

import { DOKK7 } from '../src/core/level';
import { Raid, summarize, trackFrame } from '../src/core/raid';
import { runBotLoop, type Cmd } from '../src/core/bot';
import type { LoopSetup } from '../src/core/types';
import { PLANS } from '../src/core/plans';

const plan = PLANS[process.argv[2] ?? 'dokk7'];
const raid = new Raid({ level: plan.level, seed: 7, loops: plan.level.loops, loopTicks: plan.level.loopSeconds * 60, undos: 1, retakes: true, modifiers: [], kitLevel: 1 });
const only = Number(process.argv[3] ?? plan.loops.length);
for (let k = 0; k < Math.min(only, plan.loops.length); k++) {
  const L = plan.loops[k];
  const w = raid.newWorld(L.setup);
  const inputs = runBotLoop(w, L.cmds);
  const res = summarize(w, []);
  console.log(`\n=== LOOP ${k + 1} ${L.setup.kit} end=${res.presentEnd} @${(w.doneTick / 60).toFixed(2)} alarm=${res.alarmTick >= 0 ? (res.alarmTick / 60).toFixed(2) + ' ' + w.alarmCause : '-'} loot=${res.lootValue} transit=${res.inTransit} lost=${res.lost} self=${res.selfSaves}`);
  for (const e of res.events) {
    if (['heliOpen', 'heliClose'].includes(e.type)) continue;
    console.log(`  ${(e.t / 60).toFixed(2).padStart(6)} u${e.u} ${e.type} (${(e.x / 65536).toFixed(1)},${(e.y / 65536).toFixed(1)}) ${e.v}`);
  }
  console.log('  units:', res.units.map((u) => `${u.id}:${u.kit}:${u.status}`).join(' '), 'present hp', w.present.hp, 'pos', (w.present.x / 65536).toFixed(1), (w.present.y / 65536).toFixed(1));
  raid.keep(L.setup, w.finishRecording(), inputs, res);
}
const s = raid.score();
console.log('\nSCORE', JSON.stringify(s));

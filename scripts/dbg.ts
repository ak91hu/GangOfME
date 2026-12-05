import { PLANS } from '../src/core/plans';
import { Raid, summarize } from '../src/core/raid';
import { Bot, runBotLoop } from '../src/core/bot';
const plan = PLANS[process.argv[2] ?? 'dokk7'];
const upto = Number(process.argv[3] ?? 0);
const raid = new Raid({ level: plan.level, seed: 7, loops: plan.level.loops, loopTicks: plan.level.loopSeconds * 60, undos: 1, retakes: true, modifiers: [], kitLevel: 1 });
for (let k = 0; k < upto; k++) {
  const w = raid.newWorld(plan.loops[k].setup);
  const inp = runBotLoop(w, plan.loops[k].cmds);
  raid.keep(plan.loops[k].setup, w.finishRecording(), inp, summarize(w, []));
}
const L = plan.loops[upto];
const w = raid.newWorld(L.setup);
const bot = new Bot(L.cmds);
let last = -1;
for (let t = 0; t < 3600 && !w.presentDone; t++) {
  const f = bot.next(w);
  const i = (bot as any).i;
  const p = w.present;
  if (i !== last || t % 30 === 0) {
    const es = w.enemies.filter((e) => e.alive).map((e) => `${e.type[0]}${e.id}(${(e.x / 65536).toFixed(0)},${(e.y / 65536).toFixed(0)})${e.state[0]}${e.hp}`).join(' ');
    console.log((t / 60).toFixed(2), 'cmd', i, JSON.stringify(L.cmds[i] ?? null), 'pos', (p.x / 65536).toFixed(1), (p.y / 65536).toFixed(1), 'hp', p.hp, 'b', f.b, '|', es);
  }
  last = i;
  w.step(f);
}
console.log('end', w.presentDone, (w.doneTick / 60).toFixed(2));

// Headless helpers shared by tests, CI scripts and the teaser capture.
import { runBotLoop } from './bot';
import { PLANS, type Plan } from './plans';
import { Raid, summarize, trackFrame, TRACK_EVERY, type ReplayFile, type TrackFrame } from './raid';
import type { InputFrame } from './types';

export const GOLDEN_SEED = 7;

/** Play a designer plan with the autopilot and return the kept raid. */
export function playPlan(plan: Plan, seed = GOLDEN_SEED): Raid {
  const lv = plan.level;
  const raid = new Raid({ level: lv, seed, loops: lv.loops, loopTicks: lv.loopSeconds * 60, undos: 0, retakes: false, modifiers: [], kitLevel: 1 });
  for (const L of plan.loops) {
    const w = raid.newWorld(L.setup);
    const track: TrackFrame[] = [];
    const bot = runBotLoopTracked(w, L.cmds, track);
    raid.keep(L.setup, w.finishRecording(), bot, summarize(w, track));
  }
  return raid;
}

function runBotLoopTracked(w: Parameters<typeof runBotLoop>[0], cmds: Parameters<typeof runBotLoop>[1], track: TrackFrame[]): InputFrame[] {
  // same as runBotLoop but also samples the track for the cutting-room scrubber
  const origStep = w.step.bind(w);
  w.step = (f) => {
    if (w.tick % TRACK_EVERY === 0) track.push(trackFrame(w));
    origStep(f);
  };
  const inputs = runBotLoop(w, cmds);
  w.step = origStep;
  return inputs;
}

export function planReplay(id: string): ReplayFile {
  return playPlan(PLANS[id]).exportReplay();
}

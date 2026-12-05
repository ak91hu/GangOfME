// The raid: up to N loops, Keep / Retake / Undo / Timeline Lock, and scoring.
import BAL from './balance.json';
import type { LevelDef } from './level';
import { LEVELS } from './level';
import { encodeInputs, decodeInputs, type GearId, type InputFrame, type KitId, type LoopSetup, type Modifier, type Recording, type SimEvent } from './types';
import { TICK, World } from './world';

export const SIM_VERSION = 1;

export interface TrackFrame {
  t: number;
  u: number[]; // [id, x, y, flags] quads; flags: 1 alive, 2 extracted, 4 sentinel, 8 present
  e: number[]; // [x, y, flags] triples; flags: 1 alive, 2 alerted
}

export interface UnitOutcome {
  id: number;
  kit: KitId;
  gear: GearId;
  status: 'extracted' | 'dead' | 'sentinel' | 'alive';
  carried: number;
  selfSave: boolean;
}

export interface TimelineResult {
  loop: number;
  extracted: { lootId: number; type: string; value: number; unit: number }[];
  lootValue: number;
  inTransit: number;
  lost: number;
  selfSaves: number[];
  alarmTick: number;
  units: UnitOutcome[];
  allExtracted: boolean;
  maxCombo: number;
  events: SimEvent[];
  hashes: number[];
  track: TrackFrame[];
  endTick: number;
  presentEnd: string;
}

export interface Score {
  lootValue: number;
  fixed: number;
  selfSaves: number;
  clean: boolean;
  fullCrew: boolean;
  unused: number;
  stylePct: number;
  pct: number;
  total: number;
  ratio: number;
  rating: 'S' | 'A' | 'B' | 'C' | 'F';
  fail: boolean;
}

export function computeScore(tl: TimelineResult, unusedLoops: number, par: number): Score {
  const selfSaves = tl.selfSaves.length;
  const fixed = selfSaves * BAL.bonus.selfSave;
  const clean = tl.alarmTick < 0;
  const fullCrew = tl.allExtracted;
  const stylePct = Math.min(BAL.bonus.styleMax, Math.max(0, tl.maxCombo - 2) * 0.025);
  const pct = (clean ? BAL.bonus.cleanJob : 0) + (fullCrew ? BAL.bonus.fullCrew : 0) + unusedLoops * BAL.bonus.unusedLoop + stylePct;
  const fail = tl.lootValue === 0;
  const total = fail ? 0 : Math.round((tl.lootValue + fixed) * (1 + pct));
  const ratio = total / par;
  const rating = fail ? 'F' : ratio >= BAL.rating.S ? 'S' : ratio >= BAL.rating.A ? 'A' : ratio >= BAL.rating.B ? 'B' : 'C';
  return { lootValue: tl.lootValue, fixed, selfSaves, clean, fullCrew, unused: unusedLoops, stylePct, pct, total, ratio, rating, fail };
}

/** Summarize a timeline at the end of a loop. */
export function summarize(w: World, track: TrackFrame[]): TimelineResult {
  const extracted: TimelineResult['extracted'] = [];
  let lootValue = 0;
  let inTransit = 0;
  let lost = 0;
  for (const l of w.loot) {
    if (l.state === 'extracted') {
      extracted.push({ lootId: l.id, type: l.type, value: l.value, unit: l.carrier });
      lootValue += l.value;
    } else if (l.state === 'carried') inTransit += l.value;
    else if (l.dropped) lost += l.value;
  }
  const units: UnitOutcome[] = w.units.map((u) => ({
    id: u.id,
    kit: u.kit,
    gear: u.gear,
    status: u.extracted ? 'extracted' : !u.alive ? 'dead' : u.kind === 'sentinel' ? 'sentinel' : 'alive',
    carried: u.carry.length,
    selfSave: u.selfSaved,
  }));
  const selfSaves = w.units.filter((u) => u.selfSaved).map((u) => u.id);
  return {
    loop: w.cfg.loopIndex,
    extracted,
    lootValue,
    inTransit,
    lost,
    selfSaves,
    alarmTick: w.alarmTick,
    units,
    allExtracted: w.units.every((u) => u.extracted),
    maxCombo: w.maxCombo,
    events: w.events.slice(),
    hashes: w.hashes.slice(),
    track,
    endTick: w.tick,
    presentEnd: w.presentDone || 'time',
  };
}

export function trackFrame(w: World): TrackFrame {
  const u: number[] = [];
  for (const x of w.units) {
    u.push(x.id, x.x, x.y, (x.alive ? 1 : 0) | (x.extracted ? 2 : 0) | (x.kind === 'sentinel' ? 4 : 0) | (x.id === w.presentId ? 8 : 0));
  }
  const e: number[] = [];
  for (const x of w.enemies) e.push(x.x, x.y, (x.alive ? 1 : 0) | (x.state === 'alert' ? 2 : 0));
  return { t: w.tick, u, e };
}

export const TRACK_EVERY = 6;

export interface RaidOptions {
  level: LevelDef;
  seed: number;
  loops: number;
  loopTicks: number;
  undos: number; // −1 = unlimited
  retakes: boolean;
  modifiers: Modifier[];
  kitLevel: number;
}

export interface KeptLoop {
  setup: LoopSetup;
  rec: Recording;
  inputs: Uint8Array;
  result: TimelineResult;
}

export class Raid {
  readonly opt: RaidOptions;
  kept: KeptLoop[] = [];
  undosLeft: number;
  retakes = 0;
  constructor(opt: RaidOptions) {
    this.opt = opt;
    this.undosLeft = opt.undos;
  }
  get loopIndex(): number {
    return this.kept.length;
  }
  get isFinalLoop(): boolean {
    return this.kept.length === this.opt.loops - 1;
  }
  newWorld(setup: LoopSetup): World {
    return new World({
      level: this.opt.level,
      seed: this.opt.seed,
      loopTicks: this.opt.loopTicks,
      loopIndex: this.kept.length,
      totalLoops: this.opt.loops,
      setup,
      recordings: this.kept.map((k) => k.rec),
      modifiers: this.opt.modifiers,
      kitLevel: this.opt.kitLevel,
    });
  }
  keep(setup: LoopSetup, rec: Recording, inputs: InputFrame[], result: TimelineResult): void {
    this.kept.push({ setup, rec, inputs: encodeInputs(inputs), result });
  }
  canUndo(): boolean {
    return this.kept.length > 0 && (this.undosLeft !== 0);
  }
  undo(): void {
    if (!this.canUndo()) return;
    this.kept.pop();
    if (this.undosLeft > 0) this.undosLeft--;
  }
  /** Result of the last kept timeline (this is what the lock commits). */
  get lastResult(): TimelineResult | null {
    return this.kept.length ? this.kept[this.kept.length - 1].result : null;
  }
  score(): Score | null {
    const r = this.lastResult;
    if (!r) return null;
    return computeScore(r, this.opt.loops - this.kept.length, this.opt.level.par);
  }
  /** Shareable replay (inputs only; everything else is re-simulated). */
  exportReplay(): ReplayFile {
    return {
      v: SIM_VERSION,
      balance: BAL.version,
      level: this.opt.level.id,
      seed: this.opt.seed,
      loops: this.opt.loops,
      loopTicks: this.opt.loopTicks,
      modifiers: this.opt.modifiers,
      kitLevel: this.opt.kitLevel,
      takes: this.kept.map((k) => ({ setup: k.setup, inputs: k.inputs })),
    };
  }
}

export interface ReplayFile {
  v: number;
  balance: number;
  level: string;
  seed: number;
  loops: number;
  loopTicks: number;
  modifiers: Modifier[];
  kitLevel: number;
  takes: { setup: LoopSetup; inputs: Uint8Array }[];
}

/**
 * Re-simulate a full raid from inputs: the basis of server-side verification and
 * of the golden replay tests. Echo paths are not stored in the file: echo k is
 * derived by re-simulating timeline k.
 */
export function simulateReplay(rf: ReplayFile, levelOverride?: LevelDef): { results: TimelineResult[]; worlds: World[] } {
  const level = levelOverride ?? LEVELS[rf.level];
  if (!level) throw new Error('unknown level ' + rf.level);
  const raid = new Raid({ level, seed: rf.seed, loops: rf.loops, loopTicks: rf.loopTicks, undos: 0, retakes: false, modifiers: rf.modifiers, kitLevel: rf.kitLevel });
  const results: TimelineResult[] = [];
  const worlds: World[] = [];
  for (const take of rf.takes) {
    const inputs = decodeInputs(take.inputs);
    const w = raid.newWorld(take.setup);
    const track: TrackFrame[] = [];
    for (let i = 0; !w.over; i++) {
      if (w.tick % TRACK_EVERY === 0) track.push(trackFrame(w));
      w.step(w.presentDone ? null : inputs[i] ?? null);
    }
    const res = summarize(w, track);
    raid.keep(take.setup, w.finishRecording(), inputs, res);
    results.push(res);
    worlds.push(w);
  }
  return { results, worlds };
}

// --- share-code encoding (base64 + run-length encoding) ----------------------
export function replayToCode(rf: ReplayFile): string {
  const head = JSON.stringify({ ...rf, takes: rf.takes.map((t) => ({ setup: t.setup, n: t.inputs.length })) });
  const parts: number[] = [];
  for (const t of rf.takes) {
    // run-length encode 4-byte frames
    const b = t.inputs;
    let i = 0;
    while (i < b.length) {
      let run = 1;
      while (i + run * 4 < b.length && run < 255 && b[i + run * 4] === b[i] && b[i + run * 4 + 1] === b[i + 1] && b[i + run * 4 + 2] === b[i + 2] && b[i + run * 4 + 3] === b[i + 3]) run++;
      parts.push(run, b[i], b[i + 1], b[i + 2], b[i + 3]);
      i += run * 4;
    }
  }
  const body = new Uint8Array(parts);
  return btoa(unescape(encodeURIComponent(head))) + '.' + bytesToB64(body);
}

export function codeToReplay(code: string): ReplayFile {
  const [h, b] = code.trim().split('.');
  const head = JSON.parse(decodeURIComponent(escape(atob(h))));
  const body = b64ToBytes(b);
  let p = 0;
  const takes = head.takes.map((t: { setup: LoopSetup; n: number }) => {
    const out = new Uint8Array(t.n);
    let o = 0;
    while (o < t.n) {
      const run = body[p];
      for (let r = 0; r < run; r++) {
        out[o++] = body[p + 1];
        out[o++] = body[p + 2];
        out[o++] = body[p + 3];
        out[o++] = body[p + 4];
      }
      p += 5;
    }
    return { setup: t.setup, inputs: out };
  });
  return { ...head, takes };
}

function bytesToB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

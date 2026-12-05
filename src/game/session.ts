// A running raid: owns the Raid, the live World, the recorded inputs and the
// loop state machine (play → present done → fast-forward → rewind → cutting room).
import { Bot, type Cmd } from '../core/bot';
import type { LevelDef } from '../core/level';
import type { Plan } from '../core/plans';
import { Raid, summarize, trackFrame, TRACK_EVERY, type ReplayFile, type TimelineResult, type TrackFrame } from '../core/raid';
import { decodeInputs, type GadgetId, type InputFrame, type LoopSetup, type Modifier, type Recording } from '../core/types';
import type { World } from '../core/world';

export type Mode = 'campaign' | 'practice' | 'ironman' | 'daily' | 'weekly' | 'depth' | 'demo' | 'replay';

export interface SessionSpec {
  mode: Mode;
  level: LevelDef;
  seed: number;
  modifiers: Modifier[];
  loops: number;
  loopTicks: number;
  undos: number; // −1 = unlimited
  kitLevel: number;
  jobId?: string;
  depth?: number;
  plan?: Plan;
  replay?: ReplayFile;
}

export interface Take {
  setup: LoopSetup;
  rec: Recording;
  inputs: InputFrame[];
  result: TimelineResult;
  world: World;
  gadgetUsed: GadgetId[];
}

export type Phase = 'play' | 'done' | 'ended';

export class Session {
  readonly spec: SessionSpec;
  readonly raid: Raid;
  world!: World;
  setup!: LoopSetup;
  inputs: InputFrame[] = [];
  track: TrackFrame[] = [];
  phase: Phase = 'play';
  doneTimer = 0;
  take: Take | null = null;
  /** Gadgets actually used in each kept take (parallel to raid.kept). */
  keptGadgets: GadgetId[][] = [];
  evIndex = 0;
  private bot: Bot | null = null;
  private replayInputs: InputFrame[] | null = null;
  firstDeathShown = false;

  constructor(spec: SessionSpec) {
    this.spec = spec;
    this.raid = new Raid({
      level: spec.level,
      seed: spec.seed,
      loops: spec.loops,
      loopTicks: spec.loopTicks,
      undos: spec.undos,
      retakes: spec.mode !== 'ironman',
      modifiers: spec.modifiers,
      kitLevel: spec.kitLevel,
    });
  }

  get automated(): boolean {
    return this.spec.mode === 'demo' || this.spec.mode === 'replay';
  }
  get loopIndex(): number {
    return this.raid.loopIndex;
  }
  get isFinal(): boolean {
    return this.raid.isFinalLoop;
  }

  /** Start (or restart) recording the current loop with the given loadout. */
  start(setup: LoopSetup): void {
    this.setup = { ...setup };
    this.world = this.raid.newWorld(this.setup);
    this.inputs = [];
    this.track = [];
    this.phase = 'play';
    this.doneTimer = 0;
    this.take = null;
    this.evIndex = 0;
    this.bot = null;
    this.replayInputs = null;
    if (this.spec.mode === 'demo' && this.spec.plan) {
      const L = this.spec.plan.loops[this.loopIndex];
      this.bot = new Bot(L.cmds as Cmd[]);
    }
    if (this.spec.mode === 'replay' && this.spec.replay) {
      this.replayInputs = decodeInputs(this.spec.replay.takes[this.loopIndex].inputs);
    }
  }

  /** The loadout the automated source wants for this loop (demo / replay). */
  autoSetup(): LoopSetup | null {
    if (this.spec.mode === 'demo' && this.spec.plan) return this.spec.plan.loops[this.loopIndex]?.setup ?? null;
    if (this.spec.mode === 'replay' && this.spec.replay) return this.spec.replay.takes[this.loopIndex]?.setup ?? null;
    return null;
  }
  get autoLoops(): number {
    if (this.spec.mode === 'demo' && this.spec.plan) return this.spec.plan.loops.length;
    if (this.spec.mode === 'replay' && this.spec.replay) return this.spec.replay.takes.length;
    return 0;
  }

  /** Advance one simulation tick. `live` is the player's input (ignored when automated). */
  step(live: InputFrame): void {
    const w = this.world;
    if (w.over) return;
    if (w.tick % TRACK_EVERY === 0) this.track.push(trackFrame(w));
    let inp: InputFrame | null = null;
    if (!w.presentDone) {
      if (this.bot) inp = this.bot.next(w);
      else if (this.replayInputs) inp = this.replayInputs[this.inputs.length] ?? { mx: 0, my: 0, aim: 0, b: 0 };
      else inp = live;
      this.inputs.push(inp);
    }
    w.step(inp);
    if (w.presentDone && this.phase === 'play') this.phase = 'done';
  }

  /** Build the take once the loop has run out. */
  finishLoop(): Take {
    const w = this.world;
    const result = summarize(w, this.track);
    const rec = w.finishRecording();
    const gadgetUsed: GadgetId[] = [];
    for (const u of w.units) if (u.gadgetUsed && u.gadget !== 'none') gadgetUsed.push(u.gadget);
    this.take = { setup: { ...this.setup }, rec, inputs: this.inputs.slice(), result, world: w, gadgetUsed };
    this.phase = 'ended';
    return this.take;
  }

  keep(): void {
    if (!this.take) return;
    this.raid.keep(this.take.setup, this.take.rec, this.take.inputs, this.take.result);
    this.keptGadgets.push(this.take.gadgetUsed);
    this.take = null;
  }

  undo(): boolean {
    if (!this.raid.canUndo()) return false;
    this.raid.undo();
    this.keptGadgets.pop();
    this.take = null;
    return true;
  }

  /** Earlier kept loops' event lists (for the mini-timeline and deja vu ghosts). */
  prevEvents(): TimelineResult['events'][] {
    return this.raid.kept.map((k) => k.result.events);
  }
}

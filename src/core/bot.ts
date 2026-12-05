// Scripted autopilot: turns a command list into per-tick InputFrames.
// It provides the designer reference solutions, the golden replays and the
// teaser / attract-mode recording.
import { ONE, atan2, fx, isqrt } from './fixed';
import { findPath } from './map';
import { B, type InputFrame } from './types';
import { TICK, World, kitStats } from './world';

export type Cmd =
  | { go: [number, number]; fight?: boolean; run?: boolean }
  | { interact: true; max?: number }
  | { ability: [number, number] | number }
  | { gadget: [number, number] | number }
  | { face: [number, number] }
  | { shoot: [number, number]; secs: number }
  | { engage: number } // fire at visible enemies for at most this many seconds
  | { wait: number; fight?: boolean }
  | { until: number; fight?: boolean }
  | { dodge: [number, number] }
  | { fracture: true }
  | { jump: number }
  | { collect: number; fight?: boolean }; // walk to the nearest sentinel with loot (or dropped loot) and take it, giving up after N seconds

const toAim = (a: number) => Math.round(a / 16) & 255;

export class Bot {
  private cmds: Cmd[];
  private i = 0;
  private started = -1;
  private path: number[] = [];
  private pathGoal = -1;
  private pressed = false;
  private prevB = 0;
  done = false;
  constructor(cmds: Cmd[]) {
    this.cmds = cmds;
  }

  next(w: World): InputFrame {
    const out = this.compute(w);
    // edge detection: the same button on two consecutive ticks is not a new press
    const edge = B.DODGE | B.ABILITY | B.GADGET | B.INTERACT | B.FRACTURE | B.JUMP;
    if (out.b & this.prevB & edge) out.b &= ~(out.b & this.prevB & edge);
    this.prevB = out.b;
    return out;
  }

  private compute(w: World): InputFrame {
    const u = w.present;
    const aimAt = (x: number, y: number) => toAim(atan2(fx(y) - u.y, fx(x) - u.x));
    let aim = toAim(u.face);
    for (let guard = 0; guard < 8; guard++) {
      if (this.i >= this.cmds.length) {
        this.done = true;
        return this.fightFrame(w, { mx: 0, my: 0, aim, b: 0 }, true);
      }
      const c = this.cmds[this.i];
      if (this.started < 0) {
        this.started = w.tick;
        this.pressed = false;
      }
      const el = w.tick - this.started;
      const finish = () => {
        this.i++;
        this.started = -1;
        this.path = [];
        this.pathGoal = -1;
      };
      if ('collect' in c) {
        // pick a dynamic target: sentinel carrying loot first, then dropped loot
        if (!this.collectTarget || el % 30 === 0) this.collectTarget = this.findCollect(w);
        const tg = this.collectTarget;
        if (el > TICK * c.collect) {
          finish();
          this.collectTarget = null;
          continue;
        }
        if (!tg) return this.fightFrame(w, { mx: 0, my: 0, aim, b: 0 }, !!c.fight);
        const d = isqrt((tg.x - u.x) ** 2 + (tg.y - u.y) ** 2);
        if (d < fx(0.9)) {
          // replace this command with an interact
          this.cmds = [...this.cmds.slice(0, this.i), { interact: true }, ...this.cmds.slice(this.i + 1)];
          this.started = -1;
          this.collectTarget = null;
          continue;
        }
        const goCmd = { go: [tg.x / ONE, tg.y / ONE] as [number, number], fight: c.fight };
        const r = this.steer(w, goCmd, el);
        if (r) return r;
        this.collectTarget = null;
        return { mx: 0, my: 0, aim, b: 0 };
      }
      if ('go' in c) {
        const r = this.steer(w, c, el);
        if (r) return r;
        finish();
        continue;
      }
      if ('interact' in c) {
        if (!this.pressed) {
          this.pressed = true;
          return { mx: 0, my: 0, aim, b: B.INTERACT };
        }
        if (!u.interact || el > TICK * (c.max ?? 3)) {
          finish();
          continue;
        }
        return { mx: 0, my: 0, aim, b: 0 };
      }
      if ('ability' in c || 'gadget' in c) {
        const v = 'ability' in c ? c.ability : (c as any).gadget;
        const a = typeof v === 'number' ? toAim((v * 4096) / 360) : aimAt(v[0], v[1]);
        if (el === 0) return { mx: 0, my: 0, aim: a, b: 0 };
        finish();
        return { mx: 0, my: 0, aim: a, b: 'ability' in c ? B.ABILITY : B.GADGET };
      }
      if ('face' in c) {
        finish();
        return { mx: 0, my: 0, aim: aimAt(c.face[0], c.face[1]), b: 0 };
      }
      if ('shoot' in c) {
        if (el >= c.secs * TICK) {
          finish();
          continue;
        }
        return { mx: 0, my: 0, aim: aimAt(c.shoot[0], c.shoot[1]), b: B.FIRE };
      }
      if ('engage' in c) {
        const f = this.fightFrame(w, { mx: 0, my: 0, aim, b: 0 }, true);
        if (!(f.b & B.FIRE) || el >= c.engage * TICK) {
          finish();
          continue;
        }
        return f;
      }
      if ('wait' in c) {
        if (el >= c.wait * TICK) {
          finish();
          continue;
        }
        return this.fightFrame(w, { mx: 0, my: 0, aim, b: 0 }, !!c.fight);
      }
      if ('until' in c) {
        if (w.tick >= c.until * TICK) {
          finish();
          continue;
        }
        return this.fightFrame(w, { mx: 0, my: 0, aim, b: 0 }, !!c.fight);
      }
      if ('dodge' in c) {
        finish();
        const a = toAim(atan2(c.dodge[1], c.dodge[0]));
        return { mx: Math.round(c.dodge[0] * 127), my: Math.round(c.dodge[1] * 127), aim: a, b: B.DODGE };
      }
      if ('fracture' in c) {
        finish();
        return { mx: 0, my: 0, aim, b: B.FRACTURE };
      }
      if ('jump' in c) {
        finish();
        return { mx: 0, my: 0, aim: c.jump, b: B.JUMP };
      }
      finish();
    }
    return { mx: 0, my: 0, aim, b: 0 };
  }

  private collectTarget: { x: number; y: number } | null = null;
  shootTurrets = false;
  private lastPos: [number, number] | null = null;

  private findCollect(w: World): { x: number; y: number } | null {
    const u = w.present;
    let best: { x: number; y: number } | null = null;
    let bd = 0;
    const consider = (x: number, y: number) => {
      const d2 = (x - u.x) ** 2 + (y - u.y) ** 2;
      if (!best || d2 < bd) {
        best = { x, y };
        bd = d2;
      }
    };
    for (const s of w.units) if (s.kind === 'sentinel' && s.alive && !s.extracted && s.carry.length && s !== u) consider(s.x, s.y);
    if (!best) for (const l of w.loot) if (l.state === 'world' && l.dropped) consider(l.x, l.y);
    return best;
  }

  /** Path-follow toward a goal; returns null when the goal is reached (or after 30 s). */
  private steer(w: World, c: { go: [number, number]; fight?: boolean }, el: number): InputFrame | null {
    const u = w.present;
    const [gx, gy] = c.go;
    const tx = fx(gx);
    const ty = fx(gy);
    const d = isqrt((tx - u.x) * (tx - u.x) + (ty - u.y) * (ty - u.y));
    if (d < fx(0.18) || el > TICK * 30) return null;
    // stuck right next to the goal (e.g. the goal touches a wall): accept it
    if (el % 30 === 0) {
      if (this.lastPos && isqrt((this.lastPos[0] - u.x) ** 2 + (this.lastPos[1] - u.y) ** 2) < fx(0.05) && d < fx(0.8) && el > 0) return null;
      this.lastPos = [u.x, u.y];
    }
    const W = w.grid.w;
    const goal = Math.floor(gy) * W + Math.floor(gx);
    if (this.pathGoal !== goal || el % 30 === 0) {
      this.path = findPath(w.grid, Math.floor(u.x / ONE), Math.floor(u.y / ONE), Math.floor(gx), Math.floor(gy), w, 6000) ?? [];
      this.pathGoal = goal;
    }
    let wx = tx;
    let wy = ty;
    while (this.path.length > 1) {
      const n = this.path[0];
      const nx = fx((n % W) + 0.5);
      const ny = fx(Math.floor(n / W) + 0.5);
      if (isqrt((nx - u.x) ** 2 + (ny - u.y) ** 2) < fx(0.45)) this.path.shift();
      else {
        wx = nx;
        wy = ny;
        break;
      }
    }
    const dx = wx - u.x;
    const dy = wy - u.y;
    const dd = Math.max(1, isqrt(dx * dx + dy * dy));
    let mx = Math.round((dx * 127) / dd);
    let my = Math.round((dy * 127) / dd);
    if (d < fx(0.25)) {
      mx = Math.round(mx / 2);
      my = Math.round(my / 2);
    }
    return this.fightFrame(w, { mx, my, aim: toAim(atan2(dy, dx)), b: 0 }, !!c.fight);
  }

  /** While fighting, aim at and fire on the nearest visible enemy. */
  private fightFrame(w: World, f: InputFrame, fight: boolean): InputFrame {
    if (!fight) return f;
    const u = w.present;
    const range = fx(Math.min(10, kitStats(u.kit, u.gear).range));
    let best: { x: number; y: number } | null = null;
    let bd = 0;
    for (const e of w.enemies) {
      if (!e.alive) continue;
      const d2 = (e.x - u.x) ** 2 + (e.y - u.y) ** 2;
      if (d2 > range * range || !w.losClear(u.x, u.y, e.x, e.y)) continue;
      if (!best || d2 < bd) {
        best = e;
        bd = d2;
      }
    }
    for (const t of w.turrets) {
      if (!this.shootTurrets || !t.alive || t.friendly > 0 || t.disabled) continue;
      const d2 = (t.x - u.x) ** 2 + (t.y - u.y) ** 2;
      if (d2 > range * range || !w.losClear(u.x, u.y, t.x, t.y)) continue;
      if (!best || d2 < bd) {
        best = t;
        bd = d2;
      }
    }
    if (!best) return f;
    return { ...f, aim: toAim(atan2(best.y - u.y, best.x - u.x)), b: f.b | B.FIRE };
  }
}

/** Play one loop headlessly with the autopilot. */
export function runBotLoop(w: World, cmds: Cmd[]): InputFrame[] {
  const bot = new Bot(cmds);
  const inputs: InputFrame[] = [];
  while (!w.over) {
    const f = w.presentDone ? { mx: 0, my: 0, aim: 0, b: 0 } : bot.next(w);
    inputs.push(f);
    w.step(w.presentDone ? null : f);
  }
  return inputs;
}

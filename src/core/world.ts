// The deterministic timeline simulation. Fixed 60 Hz tick, integer arithmetic only.
// The same code runs in live play, in the background forecast and in golden replay tests.
import BAL from './balance.json';
import {
  ANG_MASK, Hasher, ONE, angDiff, atan2, clamp, cos, deg, fx, hrand, isqrt, len, mul, sin, turnToward,
} from './fixed';
import type { LevelDef } from './level';
import {
  Grid, T, blocksMove, circleHitsGrid, findPath, lineOfSight, rayToWall, wallsBetween, type TileState,
} from './map';
import {
  B, type Action, type Barrel, type Camera, type Charge, type Decoy, type Enemy, type EventType, type GadgetId,
  type InputFrame, type KitId, type Loot, type LoopSetup, type Modifier, type Recording, type ShieldWall,
  type SimEvent, type Smoke, type Terminal, type Turret, type Unit, type Vfx,
} from './types';

export const TICK = BAL.tickRate;
const sec = (s: number) => Math.round(s * TICK);
const UNIT_R = fx(BAL.move.radius);
const ENEMY_R = fx(0.4);
const SPEED = Math.round((BAL.move.speed * ONE) / TICK);
const DODGE_TICKS = sec(BAL.move.dodgeTime) || 11;
const DODGE_V = Math.round((BAL.move.dodgeDist * ONE) / DODGE_TICKS);
const DODGE_RECHARGE = sec(BAL.move.dodgeRecharge);
const INTERACT_R = fx(BAL.echo.interactRange);
const NOISE_R = fx(BAL.alarm.noiseRadius);

// Interaction target codes
export const TGT = { LOOT: 1, TERMINAL: 2, CAMERA: 3, TURRET: 4, GATE: 5, HANDOVER: 6 } as const;
export const tcode = (kind: number, id: number) => kind * 10000 + id;
export const tkind = (c: number) => Math.floor(c / 10000);
export const tid = (c: number) => c % 10000;

export interface WorldConfig {
  level: LevelDef;
  seed: number;
  loopTicks: number;
  loopIndex: number; // index of the present loop
  totalLoops: number;
  setup: LoopSetup; // the present's loadout
  recordings: Recording[]; // previously kept loops
  modifiers?: Modifier[];
  kitLevel?: number; // Armory level (1–5): +5% health and damage per level
}

interface KitStats {
  hp: number; dmg: number; pellets: number; rate: number; range: number; spread: number; silent: boolean; interact: number;
}

export function kitStats(kit: KitId, gear: string, kitLevel = 1): KitStats {
  const k = (BAL.kits as any)[kit];
  const lvl = 1 + 0.05 * (clamp(kitLevel, 1, 5) - 1);
  let hp = Math.round(k.hp * lvl);
  let dmg = Math.round(k.dmg * lvl);
  let rate = k.rate;
  let range = k.range;
  let silent = k.silent;
  if (gear === 'plate') hp += 40;
  if (gear === 'mag') rate = rate * 1.2;
  if (gear === 'barrel') range = range * 1.15;
  if (gear === 'silencer') {
    silent = true;
    dmg = Math.round(dmg * 0.9);
  }
  return { hp, dmg, pellets: k.pellets, rate, range, spread: k.spread, silent, interact: k.interact };
}

export class World implements TileState {
  readonly cfg: WorldConfig;
  readonly level: LevelDef;
  readonly grid: Grid;
  readonly seed: number;
  readonly mods: Set<Modifier>;
  tick = 0;
  readonly loopTicks: number;

  units: Unit[] = [];
  presentId: number;
  enemies: Enemy[] = [];
  cameras: Camera[] = [];
  turrets: Turret[] = [];
  loot: Loot[] = [];
  terminals: Terminal[] = [];
  charges: Charge[] = [];
  smokes: Smoke[] = [];
  decoys: Decoy[] = [];
  walls: ShieldWall[] = [];
  barrels: Barrel[] = [];

  alarmTick = -1;
  alarmX = 0;
  alarmY = 0;
  alarmCause = '';
  gatesClosed = false;
  reinforced = false;
  hackedGate: Uint8Array;
  laserOpen = false;
  heliOpen = false;

  fracture = 0; // ticks left
  kronit = 0;
  combo = 0;
  comboTimer = 0;
  maxCombo = 0;
  jumpUsed = false;
  presentDone: '' | 'death' | 'extract' = '';
  doneTick = -1;

  events: SimEvent[] = [];
  vfx: Vfx[] = [];
  hashes: number[] = [];
  rec: Recording;
  private nextId = 1000;
  private gateDelay: number;
  private reinforceDelay: number;
  private enemyHpMul: number;
  private enemySpeedMul: number;
  private sightMul: number;
  readonly exits: { id: string; kind: string; x0: number; y0: number; x1: number; y1: number; open: [number, number] | null }[];

  constructor(cfg: WorldConfig) {
    this.cfg = cfg;
    this.level = cfg.level;
    this.seed = cfg.seed >>> 0;
    this.mods = new Set(cfg.modifiers ?? []);
    this.grid = Grid.fromRows(cfg.level.rows);
    this.hackedGate = new Uint8Array(this.grid.w * this.grid.h);
    this.loopTicks = cfg.loopTicks;
    const late = this.mods.has('lateAlarm') ? sec(2) : 0;
    this.gateDelay = sec(BAL.alarm.gatesAfter) + late;
    this.reinforceDelay = sec(BAL.alarm.reinforceAfter) + late;
    this.enemyHpMul = this.mods.has('armored') ? 1.5 : 1;
    this.enemySpeedMul = this.mods.has('slowEnemies') ? 0.8 : 1;
    this.sightMul = this.mods.has('fog') ? 0.5 : 1;
    this.exits = cfg.level.exits.map((e) => ({
      id: e.id, kind: e.kind, x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, open: e.open ? [sec(e.open[0]), sec(e.open[1])] : null,
    }));

    // units: earlier echoes first, then the present
    for (const r of cfg.recordings) this.units.push(this.makeUnit(r.loop, r.setup, 'echo', r));
    const present = this.makeUnit(cfg.loopIndex, cfg.setup, 'present', null);
    this.units.push(present);
    this.presentId = present.id;
    if (cfg.setup.gear === 'akku') this.kronit = 25;

    const L = cfg.level;
    let id = 100;
    for (const e of L.enemies) this.enemies.push(this.makeEnemy(id++, e.type, e.x, e.y, e.face, e.route, e.wait));
    id = 200;
    for (const c of L.cameras) {
      this.cameras.push({ id: id++, x: fx(c.x), y: fx(c.y), baseFace: deg(c.face), face: deg(c.face), detect: 0, hacked: false, emp: 0, sweepQ: 0, seeing: false });
    }
    id = 300;
    for (const t of L.turrets) {
      this.turrets.push({
        id: id++, x: fx(t.x), y: fx(t.y), baseFace: deg(t.face), face: deg(t.face), hp: Math.round(BAL.enemies.turret.hp * this.enemyHpMul),
        alive: true, friendly: 0, disabled: false, emp: 0, detect: 0, cdQ: 0, sweepQ: 0, hitFlash: 0,
      });
    }
    id = 400;
    let tid2 = 500;
    for (const t of L.terminals) {
      const term: Terminal = { id: tid2++, x: fx(t.x), y: fx(t.y), chips: [] };
      for (let i = 0; i < t.chips; i++) {
        const value = t.value[0] + (hrand(this.seed, term.id, i, 11) % (t.value[1] - t.value[0] + 1));
        const l: Loot = { id: id++, type: 'chip', value, x: term.x, y: term.y, state: 'terminal', carrier: -1, terminal: term.id, dropped: false };
        this.loot.push(l);
        term.chips.push(l.id);
      }
      this.terminals.push(term);
    }
    for (const l of L.loot) {
      const value = l.value[0] + (hrand(this.seed, id, 0, 12) % (l.value[1] - l.value[0] + 1));
      this.loot.push({ id: id++, type: l.type, value, x: fx(l.x), y: fx(l.y), state: 'world', carrier: -1, terminal: -1, dropped: false });
    }
    id = 600;
    for (const b of L.barrels) this.barrels.push({ id: id++, x: fx(b.x), y: fx(b.y), hp: BAL.barrel.hp, alive: true });

    this.rec = {
      loop: cfg.loopIndex, setup: { ...cfg.setup }, len: 0,
      px: new Int32Array(this.loopTicks), py: new Int32Array(this.loopTicks), face: new Int16Array(this.loopTicks),
      actions: [], end: 'time',
    };
  }

  // --- TileState ------------------------------------------------------------
  gateClosed(idx: number): boolean {
    return this.gatesClosed && this.hackedGate[idx] === 0;
  }
  laserClosed(_idx: number): boolean {
    return !this.laserOpen;
  }

  // --- construction ---------------------------------------------------------
  private makeUnit(loop: number, s: LoopSetup, kind: 'present' | 'echo', rec: Recording | null): Unit {
    const st = kitStats(s.kit, s.gear, this.cfg.kitLevel);
    const sp = this.level.spawns[clamp(s.spawn, 0, this.level.spawns.length - 1)];
    const x = rec ? rec.px[0] : fx(sp.x);
    const y = rec ? rec.py[0] : fx(sp.y);
    const ab = s.kit === 'breacher' ? BAL.abilities.charge.uses : s.kit === 'shade' ? BAL.abilities.veil.uses : s.kit === 'gunner' ? BAL.abilities.shieldWall.uses : BAL.abilities.hack.uses;
    return {
      id: loop, loop, kind, kit: s.kit, gear: s.gear, gadget: s.gadget, gadgetUsed: false, abilityUses: ab,
      x, y, face: rec ? rec.face[0] : 0, hp: st.hp, maxHp: st.hp, alive: true, extracted: false, carry: [],
      dodgeCharges: BAL.move.dodgeCharges, dodgeRecharge: 0, dodgeTicks: 0, dvx: 0, dvy: 0, iframes: 0,
      fireCd: 0, spin: 0, veil: 0, stim: 0, armorCd: 0, interact: null, prevB: 0,
      rec, pathIdx: 0, actIdx: 0, stuck: false, pendingInteract: null, selfSaved: false, noSelfSave: false, sentinelCd: 0, deathTick: -1, lastHitBy: -1,
    };
  }

  private makeEnemy(id: number, type: Enemy['type'], x: number, y: number, face: number, route?: { x: number; y: number }[], wait?: number): Enemy {
    const base = (BAL.enemies as any)[type];
    const hp = Math.round(base.hp * this.enemyHpMul);
    return {
      id, type, x: fx(x), y: fx(y), face: deg(face), baseFace: deg(face), hp, maxHp: hp, alive: true, state: 'patrol',
      route: (route ?? []).map((p) => ({ x: fx(p.x), y: fx(p.y) })), wp: route && route.length > 1 ? 1 : 0,
      waitQ: 0, waitMaxQ: sec(wait ?? 1) * 4, detect: 0, targetId: -1, lastX: 0, lastY: 0, hasLast: false, cdQ: 0, aimQ: 0, aimX: 0, aimY: 0,
      suppressed: 0, path: [], pathAge: 0, goalX: -1, goalY: -1, investigateQ: 0, windupQ: 0, chargeQ: 0, cvx: 0, cvy: 0, chargeHit: false,
      emp: 0, sweepQ: 0, hitFlash: 0,
    };
  }

  get present(): Unit {
    return this.units[this.unitIndex(this.presentId)];
  }
  unitIndex(id: number): number {
    for (let i = 0; i < this.units.length; i++) if (this.units[i].id === id) return i;
    return -1;
  }
  unitById(id: number): Unit | null {
    const i = this.unitIndex(id);
    return i < 0 ? null : this.units[i];
  }
  lootById(id: number): Loot | null {
    for (const l of this.loot) if (l.id === id) return l;
    return null;
  }

  private ev(type: EventType, u: number, x: number, y: number, v = 0): void {
    this.events.push({ t: this.tick, u, type, x, y, v });
  }
  private fxq(v: Vfx): void {
    this.vfx.push(v);
  }

  /** Enemy time scale in quarter ticks (4 = normal, 1 = during Time Fracture). */
  get eq(): number {
    return this.fracture > 0 ? 1 : 4;
  }

  get over(): boolean {
    return this.tick >= this.loopTicks;
  }

  // =========================================================================
  // Main step
  // =========================================================================
  step(input: InputFrame | null): void {
    if (this.over) return;
    const t = this.tick;
    // time-windowed exits
    for (const e of this.exits) {
      if (!e.open) continue;
      if (t === e.open[0]) this.ev('heliOpen', -1, fx((e.x0 + e.x1) / 2), fx((e.y0 + e.y1) / 2));
      if (t === e.open[1]) this.ev('heliClose', -1, fx((e.x0 + e.x1) / 2), fx((e.y0 + e.y1) / 2));
    }
    this.heliOpen = this.exits.some((e) => e.open && t >= e.open[0] && t < e.open[1]);
    // pressure plates (tutorial)
    if (this.level.plates && this.level.plates.length) {
      let on = false;
      for (const u of this.units) {
        if (!u.alive || u.extracted) continue;
        if (this.grid.get(Math.floor(u.x / ONE), Math.floor(u.y / ONE)) === T.PLATE) on = true;
      }
      this.laserOpen = on;
    }

    const p = this.present;
    if (p.kind === 'present' && p.alive && !p.extracted) this.updatePresent(p, input ?? { mx: 0, my: 0, aim: 0, b: 0 });

    for (const u of this.units) {
      if (!u.alive || u.extracted) continue;
      if (u.kind === 'echo') this.updateEcho(u);
      else if (u.kind === 'sentinel') this.updateSentinel(u);
      this.updateUnitTimers(u);
    }

    this.updateEnemies();
    this.updateObjects();
    this.updateAlarm();
    this.checkExtraction();

    // record the present
    if (p.kind === 'present' && p.id === this.rec.loop) {
      if (p.alive && !p.extracted) {
        this.rec.px[t] = p.x;
        this.rec.py[t] = p.y;
        this.rec.face[t] = p.face;
        this.rec.len = t + 1;
      }
    }
    if (this.fracture > 0) this.fracture--;
    if (this.comboTimer > 0 && --this.comboTimer === 0) this.combo = 0;

    if ((t + 1) % TICK === 0) this.hashes.push(this.stateHash());
    this.tick++;
    if (this.tick >= this.loopTicks && this.rec.len >= this.loopTicks) this.rec.end = 'time';
  }

  // =========================================================================
  // Present
  // =========================================================================
  private updatePresent(u: Unit, inp: InputFrame): void {
    const t = this.tick;
    const pressed = inp.b & ~u.prevB;
    u.prevB = inp.b;
    // on a Jump Cut frame the aim byte carries the target loop, not an angle
    if (!(pressed & B.JUMP)) u.face = (inp.aim * 16) & ANG_MASK;

    // Jump Cut (final loop only, once)
    if (pressed & B.JUMP) {
      this.tryJumpCut(u, inp.aim);
      if (this.presentId !== u.id) return;
    }

    const moving = inp.mx * inp.mx + inp.my * inp.my > 16 * 16;
    if (u.interact && moving) u.interact = null;

    // dodge
    if (pressed & B.DODGE) {
      if (u.dodgeCharges > 0 && !this.isHeavy(u) && u.dodgeTicks === 0) {
        let a = u.face;
        if (moving) a = atan2(inp.my, inp.mx);
        u.dodgeCharges--;
        if (u.dodgeRecharge === 0) u.dodgeRecharge = DODGE_RECHARGE;
        u.dodgeTicks = DODGE_TICKS;
        u.iframes = DODGE_TICKS;
        u.dvx = mul(cos(a), DODGE_V);
        u.dvy = mul(sin(a), DODGE_V);
        u.interact = null;
        this.rec.actions.push({ t, k: 'dodge', a, c: 0 });
      }
    }

    // movement
    if (u.dodgeTicks > 0) {
      this.moveUnit(u, u.dvx, u.dvy);
      u.dodgeTicks--;
    } else if (moving && !u.interact) {
      const mag = isqrt(inp.mx * inp.mx + inp.my * inp.my);
      const k = mag > 127 ? mag : 127;
      let sp = SPEED;
      if (this.isHeavy(u)) sp = Math.trunc((sp * 7) / 10);
      if (u.stim > 0) sp = Math.trunc((sp * 12) / 10);
      this.moveUnit(u, Math.trunc((inp.mx * sp) / k), Math.trunc((inp.my * sp) / k));
    }

    // Time Fracture
    if (pressed & B.FRACTURE && this.kronit >= BAL.fracture.cost) {
      this.kronit -= BAL.fracture.cost;
      this.activateFracture(u);
      this.rec.actions.push({ t, k: 'fracture', a: 0, c: 0 });
    }

    // kit ability
    if (pressed & B.ABILITY) {
      if (u.kit === 'tech') {
        const c = this.findHackTarget(u);
        if (c >= 0 && u.abilityUses > 0) this.startInteract(u, c, true);
      } else if (u.abilityUses > 0) {
        this.useAbility(u, u.face);
        this.rec.actions.push({ t, k: 'ability', a: u.face, c: 0 });
      }
    }
    // gadget
    if (pressed & B.GADGET && !u.gadgetUsed && u.gadget !== 'none') {
      this.useGadget(u, u.face);
      this.rec.actions.push({ t, k: 'gadget', a: u.face, c: 0 });
    }
    // interaction
    if (pressed & B.INTERACT && !u.interact) {
      const c = this.findInteractTarget(u);
      if (c >= 0) this.startInteract(u, c, true);
    }

    // fire
    const st = kitStats(u.kit, u.gear, this.cfg.kitLevel);
    if (inp.b & B.FIRE && !u.interact) {
      if (u.kit === 'gunner') u.spin = Math.min(u.spin + 1, 60);
      const ready = u.kit !== 'gunner' || u.spin >= sec((BAL.kits.gunner as any).spinUp);
      if (ready && u.fireCd <= 0) {
        this.fireWeapon(u, u.face, st);
        this.rec.actions.push({ t, k: 'shot', a: u.face, c: 0 });
        u.fireCd += Math.round(60000 / st.rate);
      }
    } else if (u.spin > 0) u.spin = Math.max(0, u.spin - 3);
    if (u.fireCd > 0) u.fireCd -= 1000;
    if (u.fireCd < 0 && !(inp.b & B.FIRE)) u.fireCd = 0;

    this.progressInteract(u);
  }

  private tryJumpCut(u: Unit, targetLoop: number): void {
    if (this.jumpUsed || this.cfg.loopIndex !== this.cfg.totalLoops - 1) return;
    const tgt = this.unitById(targetLoop);
    if (!tgt || tgt === u || !tgt.alive || tgt.extracted || (tgt.kind !== 'echo' && tgt.kind !== 'sentinel')) return;
    this.jumpUsed = true;
    this.kronit = 0;
    u.kind = 'sentinel';
    u.noSelfSave = true;
    u.interact = null;
    u.sentinelCd = 0;
    tgt.kind = 'present';
    tgt.rec = null;
    tgt.pendingInteract = null;
    tgt.stuck = false;
    tgt.prevB = u.prevB;
    this.presentId = tgt.id;
    this.rec.end = 'jump';
    this.ev('jumpcut', tgt.id, tgt.x, tgt.y, u.id);
  }

  private isHeavy(u: Unit): boolean {
    for (const id of u.carry) {
      const l = this.lootById(id);
      if (l && (l.type === 'core' || l.type === 'relic')) return true;
    }
    return false;
  }
  slotsUsed(u: Unit): number {
    let n = 0;
    for (const id of u.carry) {
      const l = this.lootById(id);
      if (l) n += (BAL.loot as any)[l.type].slots;
    }
    return n;
  }

  /** Per-axis movement with sliding. Returns whether the unit moved. */
  private moveUnit(u: Unit, dx: number, dy: number): boolean {
    let moved = false;
    if (dx !== 0 && !this.unitBlocked(u, u.x + dx, u.y)) {
      u.x += dx;
      moved = true;
    }
    if (dy !== 0 && !this.unitBlocked(u, u.x, u.y + dy)) {
      u.y += dy;
      moved = true;
    }
    return moved;
  }

  unitBlocked(u: Unit, x: number, y: number): boolean {
    if (circleHitsGrid(this.grid, x, y, UNIT_R, this)) return true;
    for (const e of this.enemies) {
      if (!e.alive || e.type === 'drone') continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const r = UNIT_R + ENEMY_R - fx(0.1);
      if (dx * dx + dy * dy < r * r) {
        // if already overlapping, allow moving apart
        const ox = e.x - u.x;
        const oy = e.y - u.y;
        if (dx * dx + dy * dy < ox * ox + oy * oy) return true;
      }
    }
    for (const w of this.walls) {
      if (segDistSq(x, y, w.x1, w.y1, w.x2, w.y2) < mulSq(UNIT_R + fx(0.15))) {
        if (w.owner === u.id && u.kind === 'present') continue;
        return true;
      }
    }
    return false;
  }

  private updateUnitTimers(u: Unit): void {
    if (u.iframes > 0) u.iframes--;
    if (u.veil > 0) u.veil--;
    if (u.stim > 0) u.stim--;
    if (u.armorCd > 0) u.armorCd--;
    if (u.dodgeRecharge > 0) {
      if (--u.dodgeRecharge === 0) {
        u.dodgeCharges = Math.min(BAL.move.dodgeCharges, u.dodgeCharges + 1);
        if (u.dodgeCharges < BAL.move.dodgeCharges) u.dodgeRecharge = DODGE_RECHARGE;
      }
    }
  }

  // =========================================================================
  // Echo: path-following playback
  // =========================================================================
  private updateEcho(u: Unit): void {
    const rec = u.rec!;
    const t = this.tick;
    const last = rec.len - 1;
    const target = Math.min(t, last);
    // movement
    if (u.pathIdx < target) {
      const prevIdx = u.pathIdx;
      if (u.pathIdx === target - 1 && !u.stuck) {
        const nx = rec.px[target];
        const ny = rec.py[target];
        if (!this.echoBlocked(u, nx, ny)) {
          u.x = nx;
          u.y = ny;
          u.pathIdx = target;
        } else u.stuck = true;
      } else {
        // catch up at most at 1.5× speed
        let budget = Math.round(SPEED * BAL.echo.catchUp);
        let blocked = false;
        while (budget > 0 && u.pathIdx < target) {
          const nx = rec.px[u.pathIdx + 1];
          const ny = rec.py[u.pathIdx + 1];
          const dx = nx - u.x;
          const dy = ny - u.y;
          const d = len(dx, dy);
          if (d <= budget) {
            if (this.echoBlocked(u, nx, ny)) {
              blocked = true;
              break;
            }
            u.x = nx;
            u.y = ny;
            u.pathIdx++;
            budget -= d;
          } else {
            const sx = u.x + Math.trunc((dx * budget) / d);
            const sy = u.y + Math.trunc((dy * budget) / d);
            if (this.echoBlocked(u, sx, sy)) {
              blocked = true;
              break;
            }
            u.x = sx;
            u.y = sy;
            budget = 0;
          }
        }
        u.stuck = blocked && u.pathIdx === prevIdx;
        if (!blocked && u.pathIdx === target) u.stuck = false;
      }
    } else u.stuck = false;
    u.face = rec.face[Math.min(u.pathIdx, last)];

    // actions fire at the recorded tick, from the echo's actual position
    while (u.actIdx < rec.actions.length && rec.actions[u.actIdx].t <= t) {
      const a = rec.actions[u.actIdx++];
      if (a.t === t) this.echoAction(u, a);
    }
    if (u.pendingInteract) {
      const pi = u.pendingInteract;
      if (!u.interact && this.canInteract(u, pi.code)) {
        this.startInteract(u, pi.code, false);
        u.pendingInteract = null;
      } else if (t >= pi.until) {
        this.ev('miss', u.id, u.x, u.y, pi.code);
        u.pendingInteract = null;
      }
    }
    this.progressInteract(u);

    // end of the recording
    if (t > last && u.pathIdx >= last && u.alive && !u.extracted) {
      if (rec.end === 'death' || rec.end === 'extract' || rec.end === 'jump') {
        u.kind = 'sentinel';
        u.interact = null;
        if (rec.end === 'death' && !u.selfSaved) {
          u.selfSaved = true;
          this.ev('selfsave', u.id, u.x, u.y);
          this.fxq({ k: 'selfsave', x: u.x, y: u.y, c: u.loop });
        }
        this.ev('sentinel', u.id, u.x, u.y);
      }
    }
  }

  private echoBlocked(u: Unit, x: number, y: number): boolean {
    if (circleHitsGrid(this.grid, x, y, UNIT_R - fx(0.05), this)) return true;
    for (const e of this.enemies) {
      if (!e.alive || e.type === 'drone') continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const r = UNIT_R + ENEMY_R - fx(0.15);
      if (dx * dx + dy * dy < r * r) {
        const ox = e.x - u.x;
        const oy = e.y - u.y;
        if (dx * dx + dy * dy < ox * ox + oy * oy) return true;
      }
    }
    for (const w of this.walls) {
      if (segDistSq(x, y, w.x1, w.y1, w.x2, w.y2) < mulSq(UNIT_R)) {
        const cur = segDistSq(u.x, u.y, w.x1, w.y1, w.x2, w.y2);
        if (cur >= mulSq(UNIT_R)) return true;
      }
    }
    return false;
  }

  private echoAction(u: Unit, a: Action): void {
    const st = kitStats(u.kit, u.gear, this.cfg.kitLevel);
    switch (a.k) {
      case 'shot':
        this.fireWeapon(u, a.a, st);
        break;
      case 'dodge':
        u.iframes = DODGE_TICKS;
        break;
      case 'ability':
        if (u.abilityUses > 0) this.useAbility(u, a.a);
        break;
      case 'gadget':
        if (!u.gadgetUsed) this.useGadget(u, a.a);
        break;
      case 'fracture':
        this.activateFracture(u);
        break;
      case 'interact':
        if (!u.interact && this.canInteract(u, a.c)) this.startInteract(u, a.c, false);
        else u.pendingInteract = { code: a.c, until: a.t + sec(BAL.echo.interactGrace) };
        break;
    }
  }

  // =========================================================================
  // Sentinel: holds position, fires at enemies entering its view
  // =========================================================================
  private updateSentinel(u: Unit): void {
    if (u.sentinelCd > 0) {
      u.sentinelCd -= 1000;
      return;
    }
    const st = kitStats(u.kit, u.gear, this.cfg.kitLevel);
    const range = fx(st.range);
    let best: Enemy | null = null;
    let bd = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - u.x;
      const dy = e.y - u.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > range * range) continue;
      if (!this.losClear(u.x, u.y, e.x, e.y)) continue;
      if (!best || d2 < bd) {
        best = e;
        bd = d2;
      }
    }
    if (!best) return;
    let acc = u.gear === 'amp' || this.mods.has('sentinelsFire') ? BAL.echo.sentinelAccuracyBoost : BAL.echo.sentinelAccuracy;
    let a = atan2(best.y - u.y, best.x - u.x);
    const r = hrand(this.seed, 900 + u.id, this.tick, 3) % 1000;
    if (r >= acc * 1000) a = (a + (r % 2 ? 1 : -1) * (80 + (r % 120))) & ANG_MASK;
    u.face = a;
    this.fireWeapon(u, a, st);
    u.sentinelCd += Math.round(60000 / st.rate);
  }

  // =========================================================================
  // Weapons and damage
  // =========================================================================
  private fireWeapon(u: Unit, ang: number, st: KitStats): void {
    const t = this.tick;
    if (u.veil > 0) u.veil = 0;
    const range = fx(st.range);
    const spreadU = deg(st.spread);
    for (let p = 0; p < st.pellets; p++) {
      const r = hrand(this.seed, u.loop + 1, t, p);
      const a = (ang + ((r % (2 * spreadU + 1)) - spreadU)) & ANG_MASK;
      this.hitscanPlayer(u, a, range, st.dmg, u.kit === 'tech');
    }
    if (!st.silent) this.noise(u.x, u.y, 'shot');
  }

  /** Player-side shot: enemies, turrets, barrels, glass. No friendly fire. */
  private hitscanPlayer(u: Unit, ang: number, range: number, dmg: number, chain: boolean): void {
    const wall = rayToWall(this.grid, u.x, u.y, ang, range, this);
    const dx = cos(ang);
    const dy = sin(ang);
    let bestT = wall.dist;
    let hitE: Enemy | null = null;
    let hitT: Turret | null = null;
    let hitB: Barrel | null = null;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const tt = rayCircle(u.x, u.y, dx, dy, e.x, e.y, ENEMY_R);
      if (tt >= 0 && tt < bestT) {
        bestT = tt;
        hitE = e;
        hitT = null;
        hitB = null;
      }
    }
    for (const tr of this.turrets) {
      if (!tr.alive) continue;
      const tt = rayCircle(u.x, u.y, dx, dy, tr.x, tr.y, fx(0.45));
      if (tt >= 0 && tt < bestT) {
        bestT = tt;
        hitT = tr;
        hitE = null;
        hitB = null;
      }
    }
    for (const b of this.barrels) {
      if (!b.alive) continue;
      const tt = rayCircle(u.x, u.y, dx, dy, b.x, b.y, fx(0.4));
      if (tt >= 0 && tt < bestT) {
        bestT = tt;
        hitB = b;
        hitE = null;
        hitT = null;
      }
    }
    const ex = u.x + mul(dx, bestT);
    const ey = u.y + mul(dy, bestT);
    this.fxq({ k: chain ? 'arc' : 'tracer', x: u.x, y: u.y, x2: ex, y2: ey, c: u.loop });
    if (hitE) {
      let d = dmg;
      if (hitE.type === 'shield') {
        const from = atan2(u.y - hitE.y, u.x - hitE.x);
        if (Math.abs(angDiff(from, hitE.face)) < deg(BAL.enemies.shield.front)) {
          if (u.gear === 'ap') d = Math.trunc(d / 2);
          else {
            this.fxq({ k: 'spark', x: ex, y: ey });
            this.alertEnemy(hitE, u);
            return;
          }
        }
      }
      this.damageEnemy(hitE, d, u);
      if (u.kit === 'gunner' && hitE.alive) hitE.suppressed = sec(1);
      if (chain) this.arcChain(u, hitE, dmg);
    } else if (hitT) {
      this.damageTurret(hitT, dmg, u);
    } else if (hitB) {
      this.damageBarrel(hitB, dmg, u.id);
    } else if (wall.hitWall) {
      const tt = this.grid.get(wall.tx, wall.ty);
      if (tt === T.GLASS) this.breakGlass(wall.tx, wall.ty);
      else this.fxq({ k: 'spark', x: ex, y: ey });
    }
  }

  private arcChain(u: Unit, first: Enemy, dmg: number): void {
    let from = first;
    const hit: number[] = [first.id];
    for (let i = 0; i < (BAL.kits.tech as any).chain; i++) {
      let best: Enemy | null = null;
      let bd = 0;
      for (const e of this.enemies) {
        if (!e.alive || hit.includes(e.id)) continue;
        const dx = e.x - from.x;
        const dy = e.y - from.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > mulSq(fx(3))) continue;
        if (!this.losClear(from.x, from.y, e.x, e.y)) continue;
        if (!best || d2 < bd) {
          best = e;
          bd = d2;
        }
      }
      if (!best) break;
      this.fxq({ k: 'arc', x: from.x, y: from.y, x2: best.x, y2: best.y, c: u.loop });
      hit.push(best.id);
      this.damageEnemy(best, dmg, u);
      from = best;
    }
  }

  private damageEnemy(e: Enemy, d: number, by: Unit | null): void {
    if (!e.alive) return;
    e.hp -= d;
    e.hitFlash = 6;
    this.fxq({ k: 'dmg', x: e.x, y: e.y, v: d, c: by ? by.loop : -1 });
    if (e.hp <= 0) {
      e.alive = false;
      this.ev('kill', by ? by.id : -1, e.x, e.y, e.id);
      this.fxq({ k: 'death', x: e.x, y: e.y });
      this.fxq({ k: 'hitstop', x: 0, y: 0, v: 70, c: by ? by.id : -1 });
      if (by && by.id === this.presentId && by.kind === 'present') this.onPresentKill();
    } else {
      this.fxq({ k: 'hitstop', x: 0, y: 0, v: 40, c: by ? by.id : -1 });
      if (by) this.alertEnemy(e, by);
    }
  }

  private onPresentKill(): void {
    if (this.comboTimer > 0) this.combo = Math.min(BAL.combo.max, this.combo + 1);
    else this.combo = 1;
    this.comboTimer = sec(BAL.combo.window);
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    const m = 1 + ((BAL.combo.kronitMulMax - 1) * (this.combo - 1)) / (BAL.combo.max - 1);
    this.kronit = Math.min(100, this.kronit + Math.round(BAL.fracture.perKill * m));
  }

  private damageTurret(tr: Turret, d: number, by: Unit | null): void {
    tr.hp -= d;
    tr.hitFlash = 6;
    this.fxq({ k: 'dmg', x: tr.x, y: tr.y, v: d, c: by ? by.loop : -1 });
    if (tr.hp <= 0) {
      tr.alive = false;
      this.ev('kill', by ? by.id : -1, tr.x, tr.y, tr.id);
      // the blast belongs to whoever destroyed it: it hurts enemies nearby, not the crew
      this.explode(tr.x, tr.y, fx(1.5), 40, by ? by.id : -1, false);
    }
  }

  private damageBarrel(b: Barrel, d: number, by: number): void {
    b.hp -= d;
    if (b.hp <= 0 && b.alive) {
      b.alive = false;
      this.explode(b.x, b.y, fx(BAL.barrel.radius), BAL.barrel.dmg, by, true);
    }
  }

  private breakGlass(tx: number, ty: number): void {
    // the whole connected glass pane shatters
    const stack = [[tx, ty]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (this.grid.get(x, y) !== T.GLASS) continue;
      this.grid.set(x, y, T.GLASS_BROKEN);
      this.fxq({ k: 'glass', x: fx(x + 0.5), y: fx(y + 0.5) });
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    this.noise(fx(tx + 0.5), fx(ty + 0.5), 'glass');
  }

  /** Damage a unit (from a hostile source). */
  damageUnit(u: Unit, d: number, srcX: number, srcY: number): void {
    if (!u.alive || u.extracted) return;
    if (u.iframes > 0) return;
    if (u.kit === 'breacher' && u.armorCd === 0) {
      d = Math.trunc(d / 2);
      u.armorCd = sec(5);
    }
    u.hp -= d;
    this.fxq({ k: 'dmg', x: u.x, y: u.y, v: d, c: -2 });
    if (u.id === this.presentId) this.fxq({ k: 'shake', x: 0, y: 0, v: 3 });
    if (u.interact && u.kind === 'present') u.interact = null;
    if (u.hp <= 0) this.killUnit(u);
  }

  private killUnit(u: Unit): void {
    u.alive = false;
    u.hp = 0;
    u.deathTick = this.tick;
    u.interact = null;
    this.ev('death', u.id, u.x, u.y);
    this.fxq({ k: 'echoDeath', x: u.x, y: u.y, c: u.loop });
    // carried loot drops on the spot
    let i = 0;
    for (const id of u.carry) {
      const l = this.lootById(id)!;
      l.state = 'world';
      l.carrier = -1;
      l.dropped = true;
      const a = (i * 1365 + 300) & ANG_MASK;
      l.x = u.x + mul(cos(a), fx(0.45));
      l.y = u.y + mul(sin(a), fx(0.45));
      if (circleHitsGrid(this.grid, l.x, l.y, fx(0.1), this)) {
        l.x = u.x;
        l.y = u.y;
      }
      i++;
    }
    u.carry = [];
    if (u.id === this.presentId && u.kind === 'present') {
      this.presentDone = 'death';
      this.doneTick = this.tick;
      this.rec.end = 'death';
    }
  }

  // =========================================================================
  // Abilities and gadgets
  // =========================================================================
  private useAbility(u: Unit, a: number): void {
    u.abilityUses--;
    switch (u.kit) {
      case 'breacher': {
        const x = u.x + mul(cos(a), fx(0.6));
        const y = u.y + mul(sin(a), fx(0.6));
        this.charges.push({ id: this.nextId++, x, y, fuse: sec(BAL.abilities.charge.fuse), owner: u.id });
        break;
      }
      case 'shade':
        u.veil = sec(BAL.abilities.veil.time);
        break;
      case 'gunner': {
        const cx = u.x + mul(cos(a), fx(1.2));
        const cy = u.y + mul(sin(a), fx(1.2));
        const pa = (a + 1024) & ANG_MASK;
        const hw = fx(BAL.abilities.shieldWall.width / 2);
        this.walls.push({
          id: this.nextId++, x1: cx + mul(cos(pa), hw), y1: cy + mul(sin(pa), hw), x2: cx - mul(cos(pa), hw), y2: cy - mul(sin(pa), hw),
          hp: BAL.abilities.shieldWall.hp, ticks: sec(BAL.abilities.shieldWall.time), owner: u.id,
        });
        break;
      }
      case 'tech':
        break;
    }
  }

  private useGadget(u: Unit, a: number): void {
    u.gadgetUsed = true;
    const g: GadgetId = u.gadget;
    if (g === 'smoke' || g === 'decoy') {
      const rng = fx(g === 'smoke' ? BAL.gadgets.smoke.throw : BAL.gadgets.decoy.throw);
      const w = rayToWall(this.grid, u.x, u.y, a, rng, this);
      const d = Math.max(0, w.dist - fx(0.5));
      const x = u.x + mul(cos(a), d);
      const y = u.y + mul(sin(a), d);
      if (g === 'smoke') {
        this.smokes.push({ x, y, ticks: sec(BAL.gadgets.smoke.time), r: fx(BAL.gadgets.smoke.radius) });
        this.fxq({ k: 'smoke', x, y });
      } else this.decoys.push({ id: 1000 + this.nextId++, x, y, ticks: sec(BAL.gadgets.decoy.time) });
    } else if (g === 'emp') {
      const r = fx(BAL.gadgets.emp.radius);
      const tt = sec(BAL.gadgets.emp.time);
      for (const e of this.enemies) if (e.alive && e.type === 'drone' && dist2(e.x, e.y, u.x, u.y) <= r * r) e.emp = tt;
      for (const c of this.cameras) if (dist2(c.x, c.y, u.x, u.y) <= r * r) c.emp = tt;
      for (const tr of this.turrets) if (dist2(tr.x, tr.y, u.x, u.y) <= r * r) tr.emp = tt;
      this.fxq({ k: 'emp', x: u.x, y: u.y, v: r });
      this.noise(u.x, u.y, 'emp');
    } else if (g === 'stim') {
      u.hp = Math.min(u.maxHp + BAL.gadgets.stim.hp, u.hp + BAL.gadgets.stim.hp);
      u.stim = sec(BAL.gadgets.stim.time);
    }
  }

  private activateFracture(u: Unit): void {
    const add = sec(BAL.fracture.duration);
    this.fracture = Math.min(sec(BAL.fracture.maxDuration), this.fracture + add);
    this.ev('fracture', u.id, u.x, u.y);
  }

  // =========================================================================
  // Interactions: pickup, download, hack, handover
  // =========================================================================
  findInteractTarget(u: Unit): number {
    let best = -1;
    let bd = 0;
    const consider = (code: number, x: number, y: number, r: number, bias: number) => {
      const d2 = dist2(x, y, u.x, u.y);
      if (d2 > r * r) return;
      if (!this.canInteract(u, code)) return;
      const score = d2 - bias;
      if (best < 0 || score < bd) {
        best = code;
        bd = score;
      }
    };
    for (const s of this.units) {
      if (s.kind === 'sentinel' && s.alive && !s.extracted && s.carry.length && s !== u) consider(tcode(TGT.HANDOVER, s.id), s.x, s.y, INTERACT_R, 0);
    }
    for (const l of this.loot) if (l.state === 'world') consider(tcode(TGT.LOOT, l.id), l.x, l.y, INTERACT_R, 0);
    for (const tm of this.terminals) if (tm.chips.length) consider(tcode(TGT.TERMINAL, tm.id), tm.x, tm.y, INTERACT_R, 0);
    if (u.kit === 'tech' && u.abilityUses > 0 && best < 0) {
      const h = this.findHackTarget(u);
      if (h >= 0) return h;
    }
    return best;
  }

  findHackTarget(u: Unit): number {
    const r = fx(BAL.abilities.hack.range);
    let best = -1;
    let bd = 0;
    const consider = (code: number, x: number, y: number) => {
      const d2 = dist2(x, y, u.x, u.y);
      if (d2 > r * r || !this.canInteract(u, code)) return;
      if (best < 0 || d2 < bd) {
        best = code;
        bd = d2;
      }
    };
    for (const c of this.cameras) if (!c.hacked) consider(tcode(TGT.CAMERA, c.id), c.x, c.y);
    for (const tr of this.turrets) if (tr.alive && !tr.disabled && tr.friendly === 0) consider(tcode(TGT.TURRET, tr.id), tr.x, tr.y);
    const ux = Math.floor(u.x / ONE);
    const uy = Math.floor(u.y / ONE);
    for (let y = uy - 4; y <= uy + 4; y++) {
      for (let x = ux - 4; x <= ux + 4; x++) {
        if (this.grid.get(x, y) !== T.GATE) continue;
        const idx = y * this.grid.w + x;
        if (this.hackedGate[idx]) continue;
        consider(tcode(TGT.GATE, idx), fx(x + 0.5), fx(y + 0.5));
      }
    }
    return best;
  }

  canInteract(u: Unit, code: number): boolean {
    const k = tkind(code);
    const id = tid(code);
    const ir = INTERACT_R;
    if (this.slotsUsed(u) >= BAL.loot.carrySlots && (k === TGT.LOOT || k === TGT.TERMINAL || k === TGT.HANDOVER)) return false;
    switch (k) {
      case TGT.LOOT: {
        const l = this.lootById(id);
        if (!l || l.state !== 'world') return false;
        // dropped loot is taken live by the present; echoes may replay such a take
        if (l.dropped && u.kind === 'sentinel') return false;
        if (this.slotsUsed(u) + (BAL.loot as any)[l.type].slots > BAL.loot.carrySlots) return false;
        return dist2(l.x, l.y, u.x, u.y) <= ir * ir;
      }
      case TGT.TERMINAL: {
        const tm = this.terminals.find((x) => x.id === id);
        return !!tm && tm.chips.length > 0 && dist2(tm.x, tm.y, u.x, u.y) <= ir * ir;
      }
      case TGT.HANDOVER: {
        if (u.kind === 'sentinel') return false;
        const s = this.unitById(id);
        return !!s && s.kind === 'sentinel' && s.alive && !s.extracted && s.carry.length > 0 && dist2(s.x, s.y, u.x, u.y) <= ir * ir;
      }
      case TGT.CAMERA: {
        if (u.kit !== 'tech' || u.abilityUses <= 0) return false;
        const c = this.cameras.find((x) => x.id === id);
        const r = fx(BAL.abilities.hack.range);
        return !!c && !c.hacked && dist2(c.x, c.y, u.x, u.y) <= r * r;
      }
      case TGT.TURRET: {
        if (u.kit !== 'tech' || u.abilityUses <= 0) return false;
        const tr = this.turrets.find((x) => x.id === id);
        const r = fx(BAL.abilities.hack.range);
        return !!tr && tr.alive && !tr.disabled && tr.friendly === 0 && dist2(tr.x, tr.y, u.x, u.y) <= r * r;
      }
      case TGT.GATE: {
        if (u.kit !== 'tech' || u.abilityUses <= 0) return false;
        const x = id % this.grid.w;
        const y = Math.floor(id / this.grid.w);
        const r = fx(BAL.abilities.hack.range);
        return this.hackedGate[id] === 0 && dist2(fx(x + 0.5), fx(y + 0.5), u.x, u.y) <= r * r;
      }
    }
    return false;
  }

  private interactTime(u: Unit, code: number): number {
    const k = tkind(code);
    let s = 0.3;
    if (k === TGT.LOOT) {
      const l = this.lootById(tid(code))!;
      s = l.dropped ? BAL.loot.dropped.time : (BAL.loot as any)[l.type].time;
    } else if (k === TGT.TERMINAL) s = BAL.loot.chip.time;
    else if (k === TGT.HANDOVER) s = BAL.loot.handover.time;
    else s = BAL.abilities.hack.time;
    if (u.kit === 'shade') s *= 0.6;
    return Math.max(1, sec(s));
  }

  private startInteract(u: Unit, code: number, record: boolean): void {
    const total = this.interactTime(u, code);
    u.interact = { code, left: total, total, x: u.x, y: u.y };
    if (record && u.kind === 'present' && u.id === this.rec.loop) this.rec.actions.push({ t: this.tick, k: 'interact', a: 0, c: code });
  }

  private progressInteract(u: Unit): void {
    const it = u.interact;
    if (!it) return;
    if (dist2(it.x, it.y, u.x, u.y) > mulSq(fx(0.3)) || !this.canInteract(u, it.code)) {
      u.interact = null;
      if (u.kind === 'echo') this.ev('miss', u.id, u.x, u.y, it.code);
      return;
    }
    if (--it.left > 0) return;
    u.interact = null;
    this.completeInteract(u, it.code);
  }

  private completeInteract(u: Unit, code: number): void {
    const k = tkind(code);
    const id = tid(code);
    if (k === TGT.LOOT) {
      const l = this.lootById(id)!;
      l.state = 'carried';
      l.carrier = u.id;
      u.carry.push(l.id);
      this.ev('pickup', u.id, l.x, l.y, l.id);
      this.fxq({ k: 'pickup', x: l.x, y: l.y, v: l.value, c: u.loop });
      if (u.kind === 'present') this.kronit = Math.min(100, this.kronit + BAL.fracture.perPickup);
    } else if (k === TGT.TERMINAL) {
      const tm = this.terminals.find((x) => x.id === id)!;
      const lid = tm.chips.shift()!;
      const l = this.lootById(lid)!;
      l.state = 'carried';
      l.carrier = u.id;
      u.carry.push(l.id);
      this.ev('pickup', u.id, tm.x, tm.y, l.id);
      this.fxq({ k: 'pickup', x: tm.x, y: tm.y, v: l.value, c: u.loop });
      if (u.kind === 'present') this.kronit = Math.min(100, this.kronit + BAL.fracture.perPickup);
    } else if (k === TGT.HANDOVER) {
      const s = this.unitById(id)!;
      while (s.carry.length) {
        const l = this.lootById(s.carry[0])!;
        if (this.slotsUsed(u) + (BAL.loot as any)[l.type].slots > BAL.loot.carrySlots) break;
        s.carry.shift();
        l.carrier = u.id;
        u.carry.push(l.id);
      }
      this.ev('handover', u.id, s.x, s.y, s.id);
    } else {
      u.abilityUses--;
      if (k === TGT.CAMERA) {
        const c = this.cameras.find((x) => x.id === id)!;
        c.hacked = true;
        c.detect = 0;
        this.ev('hack', u.id, c.x, c.y, c.id);
      } else if (k === TGT.TURRET) {
        const tr = this.turrets.find((x) => x.id === id)!;
        tr.friendly = sec(BAL.abilities.hack.turretTime);
        tr.detect = 0;
        this.ev('hack', u.id, tr.x, tr.y, tr.id);
      } else if (k === TGT.GATE) {
        // adjacent gate tiles open together
        const stack = [id];
        while (stack.length) {
          const i = stack.pop()!;
          if (this.hackedGate[i] || this.grid.t[i] !== T.GATE) continue;
          this.hackedGate[i] = 1;
          stack.push(i + 1, i - 1, i + this.grid.w, i - this.grid.w);
        }
        this.ev('hack', u.id, fx((id % this.grid.w) + 0.5), fx(Math.floor(id / this.grid.w) + 0.5), id);
      }
    }
  }

  // =========================================================================
  // Alarm and noise
  // =========================================================================
  /**
   * A loud sound alerts guards within earshot. Walls muffle it: the full radius in the
   * open, half through one wall, a quarter through two, nothing through three or more.
   */
  private noise(x: number, y: number, _kind: string): void {
    for (const e of this.enemies) {
      if (!e.alive || e.type === 'drone') continue;
      const d2 = dist2(e.x, e.y, x, y);
      if (d2 > NOISE_R * NOISE_R) continue;
      const walls = wallsBetween(this.grid, x, y, e.x, e.y, this);
      const r = walls === 0 ? NOISE_R : walls === 1 ? NOISE_R >> 1 : walls === 2 ? NOISE_R >> 2 : 0;
      if (d2 <= r * r) {
        this.raiseAlarm(x, y, 'noise');
        return;
      }
    }
  }

  raiseAlarm(x: number, y: number, cause: string): void {
    if (this.alarmTick >= 0) return;
    this.alarmTick = this.tick;
    this.alarmX = x;
    this.alarmY = y;
    this.alarmCause = cause;
    this.ev('alarm', -1, x, y);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.type === 'guard' || e.type === 'shield') {
        e.state = 'alert';
        if (!e.hasLast) {
          e.lastX = x;
          e.lastY = y;
          e.hasLast = true;
        }
        e.path = [];
      }
    }
  }

  private updateAlarm(): void {
    if (this.alarmTick < 0) return;
    const dt = this.tick - this.alarmTick;
    if (!this.gatesClosed && dt >= this.gateDelay) {
      this.gatesClosed = true;
      this.ev('gates', -1, 0, 0);
    }
    if (!this.reinforced && dt >= this.reinforceDelay && this.level.security && this.level.security.length) {
      this.reinforced = true;
      let id = 150;
      for (const s of this.level.security) {
        const e = this.makeEnemy(id++, 'rusher', s.x, s.y, 90);
        e.state = 'alert';
        this.enemies.push(e);
      }
      this.ev('reinforce', -1, fx(this.level.security[0].x), fx(this.level.security[0].y));
    }
  }

  // =========================================================================
  // Extraction
  // =========================================================================
  exitOpen(e: World['exits'][number]): boolean {
    if (!e.open) return true;
    return this.tick >= e.open[0] && this.tick < e.open[1];
  }

  private checkExtraction(): void {
    for (const u of this.units) {
      if (!u.alive || u.extracted) continue;
      if (u.kind === 'sentinel' && u.noSelfSave) continue; // the body left behind by a Jump Cut stays put
      const tx = u.x / ONE;
      const ty = u.y / ONE;
      for (const e of this.exits) {
        if (!this.exitOpen(e)) continue;
        if (tx >= e.x0 && tx < e.x1 + 1 && ty >= e.y0 && ty < e.y1 + 1) {
          u.extracted = true;
          u.interact = null;
          let v = 0;
          for (const id of u.carry) {
            const l = this.lootById(id)!;
            l.state = 'extracted';
            v += l.value;
          }
          this.ev('extract', u.id, u.x, u.y, v);
          this.fxq({ k: 'extract', x: u.x, y: u.y, v, c: u.loop });
          if (u.id === this.presentId && u.kind === 'present') {
            this.presentDone = 'extract';
            this.doneTick = this.tick;
            this.rec.end = 'extract';
            this.rec.px[this.tick] = u.x;
            this.rec.py[this.tick] = u.y;
            this.rec.face[this.tick] = u.face;
            this.rec.len = this.tick + 1;
          }
          break;
        }
      }
    }
  }

  // =========================================================================
  // Objects: charges, smoke, shield walls, decoys
  // =========================================================================
  private updateObjects(): void {
    for (let i = this.charges.length - 1; i >= 0; i--) {
      const c = this.charges[i];
      if (--c.fuse <= 0) {
        this.charges.splice(i, 1);
        this.explode(c.x, c.y, fx(BAL.abilities.charge.radius), BAL.abilities.charge.dmg, c.owner, true);
        this.ev('breach', c.owner, c.x, c.y);
      }
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) if (--this.smokes[i].ticks <= 0) this.smokes.splice(i, 1);
    for (let i = this.decoys.length - 1; i >= 0; i--) if (--this.decoys[i].ticks <= 0) this.decoys.splice(i, 1);
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      if (--w.ticks <= 0 || w.hp <= 0) this.walls.splice(i, 1);
    }
  }

  private explode(x: number, y: number, r: number, dmg: number, owner: number, breach: boolean): void {
    this.fxq({ k: 'explosion', x, y, v: r });
    this.fxq({ k: 'shake', x: 0, y: 0, v: 6 });
    this.ev('explosion', owner, x, y);
    const by = owner >= 0 ? this.unitById(owner) : null;
    for (const e of this.enemies) {
      if (e.alive && dist2(e.x, e.y, x, y) <= r * r) this.damageEnemy(e, dmg, by);
    }
    for (const tr of this.turrets) if (tr.alive && dist2(tr.x, tr.y, x, y) <= r * r) this.damageTurret(tr, dmg, by);
    if (owner < 0 || this.mods.has('friendlyFire')) {
      for (const u of this.units) if (u.alive && !u.extracted && dist2(u.x, u.y, x, y) <= r * r) this.damageUnit(u, dmg, x, y);
    }
    for (const b of this.barrels) if (b.alive && dist2(b.x, b.y, x, y) <= r * r) this.damageBarrel(b, 999, owner);
    if (breach) {
      const br = fx(1.6);
      const x0 = Math.floor((x - br) / ONE);
      const x1 = Math.floor((x + br) / ONE);
      const y0 = Math.floor((y - br) / ONE);
      const y1 = Math.floor((y + br) / ONE);
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          const tt = this.grid.get(tx, ty);
          const cx = fx(tx + 0.5);
          const cy = fx(ty + 0.5);
          if (dist2(cx, cy, x, y) > mulSq(br + fx(0.3))) continue;
          if (tt === T.WEAK) this.grid.set(tx, ty, T.RUBBLE);
          if (tt === T.GLASS) this.breakGlass(tx, ty);
        }
      }
    }
    this.raiseAlarm(x, y, 'explosion');
  }

  // =========================================================================
  // Enemies
  // =========================================================================
  /** Line of sight including smoke. */
  losClear(x0: number, y0: number, x1: number, y1: number): boolean {
    if (!lineOfSight(this.grid, x0, y0, x1, y1, this)) return false;
    for (const s of this.smokes) if (segDistSq(s.x, s.y, x0, y0, x1, y1) < s.r * s.r) return false;
    return true;
  }

  private visibleUnitFor(ex: number, ey: number, face: number, fov: number, range: number, seesVeil: boolean, needCone = true): Unit | null {
    let best: Unit | null = null;
    let bd = 0;
    const close = fx(1.3);
    for (const u of this.units) {
      if (!u.alive || u.extracted) continue;
      if (u.veil > 0 && !seesVeil) continue;
      const dx = u.x - ex;
      const dy = u.y - ey;
      const d2 = dx * dx + dy * dy;
      if (d2 > range * range) continue;
      if (needCone && d2 > close * close) {
        const a = atan2(dy, dx);
        if (Math.abs(angDiff(a, face)) > fov) continue;
      }
      if (!this.losClear(ex, ey, u.x, u.y)) continue;
      if (!best || d2 < bd) {
        best = u;
        bd = d2;
      }
    }
    return best;
  }

  private visibleDecoy(ex: number, ey: number, range: number): Decoy | null {
    for (const d of this.decoys) {
      if (dist2(d.x, d.y, ex, ey) <= range * range && this.losClear(ex, ey, d.x, d.y)) return d;
    }
    return null;
  }

  private alertEnemy(e: Enemy, by: Unit): void {
    if (e.type === 'drone' || e.type === 'sniper') return;
    e.lastX = by.x;
    e.lastY = by.y;
    e.hasLast = true;
    e.face = atan2(by.y - e.y, by.x - e.x);
    if (e.state === 'patrol') e.state = 'suspicious';
    e.detect += 4; // getting hit speeds up detection slightly
    // also makes squadmates within 6 tiles suspicious
    for (const o of this.enemies) {
      if (o === e || !o.alive || (o.type !== 'guard' && o.type !== 'shield')) continue;
      if (dist2(o.x, o.y, e.x, e.y) <= mulSq(fx(6)) && o.state === 'patrol') {
        o.state = 'suspicious';
        o.lastX = by.x;
        o.lastY = by.y;
        o.hasLast = true;
      }
    }
  }

  private updateEnemies(): void {
    const q = this.eq;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.hitFlash > 0) e.hitFlash--;
      if (e.suppressed > 0) e.suppressed--;
      switch (e.type) {
        case 'guard':
        case 'shield':
          this.updateGuard(e, q);
          break;
        case 'rusher':
          this.updateRusher(e, q);
          break;
        case 'sniper':
          this.updateSniper(e, q);
          break;
        case 'drone':
          this.updateDrone(e, q);
          break;
      }
    }
    for (const c of this.cameras) this.updateCamera(c, q);
    for (const tr of this.turrets) this.updateTurret(tr, q);
  }

  private enemyStats(e: Enemy): any {
    return (BAL.enemies as any)[e.type];
  }

  private updateGuard(e: Enemy, q: number): void {
    const S = this.enemyStats(e);
    const sight = fx(S.sight * this.sightMul);
    const fov = deg(S.fov);
    const target = this.visibleUnitFor(e.x, e.y, e.face, fov, sight, false);
    const decoy = this.visibleDecoy(e.x, e.y, sight);
    const alarm = this.alarmTick >= 0;
    if (target) {
      e.lastX = target.x;
      e.lastY = target.y;
      e.hasLast = true;
      e.targetId = target.id;
      e.face = turnToward(e.face, atan2(target.y - e.y, target.x - e.x), Math.trunc((60 * q) / 4) + 1);
      if (!alarm) {
        e.detect += q;
        if (e.state === 'patrol' || e.state === 'investigate') e.state = 'suspicious';
        if (e.detect >= sec(BAL.alarm.guardSight) * 4) {
          e.state = 'alert';
          this.raiseAlarm(target.x, target.y, 'guard');
        }
      }
    } else {
      e.targetId = -1;
      if (e.detect > 0) e.detect = Math.max(0, e.detect - Math.max(1, q >> 1));
    }

    if (alarm || e.state === 'alert') {
      e.state = 'alert';
      const shootAt = decoy ? { x: decoy.x, y: decoy.y } : target;
      if (shootAt) {
        e.face = turnToward(e.face, atan2(shootAt.y - e.y, shootAt.x - e.x), Math.trunc((80 * q) / 4) + 1);
        const range = fx(S.range);
        if (dist2(shootAt.x, shootAt.y, e.x, e.y) <= range * range) {
          e.cdQ -= q;
          if (e.cdQ <= 0) {
            e.cdQ += Math.round((TICK * 4) / S.rate);
            const acc = e.suppressed > 0 ? S.acc * 0.6 : S.acc;
            this.enemyShoot(e, shootAt.x, shootAt.y, S.dmg, acc, range);
          }
          return; // stand and shoot
        }
        this.moveEnemyToward(e, shootAt.x, shootAt.y, S.combatSpeed, q);
        return;
      }
      if (e.hasLast) {
        if (dist2(e.lastX, e.lastY, e.x, e.y) > mulSq(fx(0.8))) {
          this.moveEnemyToward(e, e.lastX, e.lastY, S.combatSpeed, q);
          return;
        }
        e.hasLast = false;
      }
      // during an alarm keep walking the patrol route, combat-ready
      this.patrol(e, S.speed, q);
      return;
    }

    if (e.state === 'suspicious') {
      if (!target) {
        if (e.hasLast) {
          e.state = 'investigate';
          e.investigateQ = sec(3) * 4;
        } else e.state = 'patrol';
      }
      return; // stand still and watch suspiciously
    }
    if (e.state === 'investigate') {
      if (e.hasLast && dist2(e.lastX, e.lastY, e.x, e.y) > mulSq(fx(0.8))) {
        this.moveEnemyToward(e, e.lastX, e.lastY, S.speed, q);
        return;
      }
      e.hasLast = false;
      e.investigateQ -= q;
      e.face = (e.face + Math.trunc((10 * q) / 4)) & ANG_MASK;
      if (e.investigateQ <= 0) {
        e.state = 'patrol';
        e.path = [];
      }
      return;
    }
    this.patrol(e, S.speed, q);
  }

  private patrol(e: Enemy, speed: number, q: number): void {
    if (e.route.length === 0) {
      e.face = turnToward(e.face, e.baseFace, Math.trunc((20 * q) / 4) + 1);
      return;
    }
    if (e.waitQ > 0) {
      e.waitQ -= q;
      return;
    }
    const wp = e.route[e.wp];
    if (dist2(wp.x, wp.y, e.x, e.y) <= mulSq(fx(0.2))) {
      e.wp = (e.wp + 1) % e.route.length;
      e.waitQ = e.waitMaxQ;
      e.path = [];
      return;
    }
    if (e.type === 'drone') this.flyToward(e, wp.x, wp.y, speed, q);
    else this.moveEnemyToward(e, wp.x, wp.y, speed, q);
  }

  /** Pathfinding movement toward a goal (quarter-tick scaled). */
  private moveEnemyToward(e: Enemy, gx: number, gy: number, speed: number, q: number): void {
    const step = Math.trunc((Math.round((speed * this.enemySpeedMul * ONE) / TICK) * q) / 4);
    const gtx = Math.floor(gx / ONE);
    const gty = Math.floor(gy / ONE);
    const W = this.grid.w;
    // go straight if the line is clear
    if (this.directPath(e.x, e.y, gx, gy)) {
      this.stepToward(e, gx, gy, step);
      return;
    }
    e.pathAge -= q;
    if (e.path.length === 0 || e.goalX !== gtx || e.goalY !== gty || e.pathAge <= 0) {
      const p = findPath(this.grid, Math.floor(e.x / ONE), Math.floor(e.y / ONE), gtx, gty, this, 3000);
      e.path = p ?? [];
      e.goalX = gtx;
      e.goalY = gty;
      e.pathAge = sec(1) * 4;
    }
    if (e.path.length === 0) return;
    const n = e.path[0];
    const nx = fx((n % W) + 0.5);
    const ny = fx(Math.floor(n / W) + 0.5);
    if (dist2(nx, ny, e.x, e.y) <= mulSq(Math.max(step, fx(0.08)))) {
      e.x = nx;
      e.y = ny;
      e.path.shift();
      return;
    }
    this.stepToward(e, nx, ny, step);
  }

  private directPath(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const d = len(dx, dy);
    if (d > fx(6)) return false;
    const n = Math.max(1, Math.ceil(d / fx(0.25)));
    for (let i = 1; i <= n; i++) {
      const px = x0 + Math.trunc((dx * i) / n);
      const py = y0 + Math.trunc((dy * i) / n);
      if (circleHitsGrid(this.grid, px, py, ENEMY_R - fx(0.08), this)) return false;
    }
    return true;
  }

  private stepToward(e: Enemy, gx: number, gy: number, step: number): void {
    const dx = gx - e.x;
    const dy = gy - e.y;
    const d = len(dx, dy);
    if (d === 0) return;
    const s = Math.min(step, d);
    const nx = e.x + Math.trunc((dx * s) / d);
    const ny = e.y + Math.trunc((dy * s) / d);
    const r = ENEMY_R - fx(0.08);
    if (!circleHitsGrid(this.grid, nx, e.y, r, this)) e.x = nx;
    if (!circleHitsGrid(this.grid, e.x, ny, r, this)) e.y = ny;
    if (e.type !== 'shield' || this.alarmTick < 0) e.face = turnToward(e.face, atan2(dy, dx), 40);
    else e.face = turnToward(e.face, atan2(dy, dx), 12);
  }

  private flyToward(e: Enemy, gx: number, gy: number, speed: number, q: number): void {
    const step = Math.trunc((Math.round((speed * ONE) / TICK) * q) / 4);
    const dx = gx - e.x;
    const dy = gy - e.y;
    const d = len(dx, dy);
    if (d === 0) return;
    const s = Math.min(step, d);
    e.x += Math.trunc((dx * s) / d);
    e.y += Math.trunc((dy * s) / d);
    e.face = atan2(dy, dx);
  }

  /** Hostile shot: hit roll, then a ray to the wall / unit / shield wall. */
  private enemyShoot(e: { id: number; x: number; y: number }, tx: number, ty: number, dmg: number, acc: number, range: number): void {
    let a = atan2(ty - e.y, tx - e.x);
    const r = hrand(this.seed, e.id, this.tick, 7) % 1000;
    if (r >= acc * 1000) a = (a + (r % 2 ? 1 : -1) * (60 + (r % 110))) & ANG_MASK;
    const dx = cos(a);
    const dy = sin(a);
    const wall = rayToWall(this.grid, e.x, e.y, a, range, this);
    let bestT = wall.dist;
    let hitU: Unit | null = null;
    let hitW: ShieldWall | null = null;
    for (const u of this.units) {
      if (!u.alive || u.extracted) continue;
      const tt = rayCircle(e.x, e.y, dx, dy, u.x, u.y, UNIT_R);
      if (tt >= 0 && tt < bestT) {
        bestT = tt;
        hitU = u;
      }
    }
    for (const w of this.walls) {
      const tt = raySeg(e.x, e.y, dx, dy, w.x1, w.y1, w.x2, w.y2);
      if (tt >= 0 && tt < bestT) {
        bestT = tt;
        hitW = w;
        hitU = null;
      }
    }
    let decoyHit = false;
    for (const d of this.decoys) {
      const tt = rayCircle(e.x, e.y, dx, dy, d.x, d.y, UNIT_R);
      if (tt >= 0 && tt < bestT) {
        bestT = tt;
        hitU = null;
        hitW = null;
        decoyHit = true;
      }
    }
    // cover: a low wall within 1.5 tiles in front of the target has a 50% chance to absorb it
    if (hitU) {
      const back = Math.max(0, bestT - fx(1.5));
      const cover = this.lowWallBetween(e.x, e.y, dx, dy, back, bestT);
      if (cover >= 0 && hrand(this.seed, e.id, this.tick, 8) % 2 === 0) {
        bestT = cover;
        hitU = null;
      }
    }
    const ex = e.x + mul(dx, bestT);
    const ey = e.y + mul(dy, bestT);
    this.fxq({ k: 'tracer', x: e.x, y: e.y, x2: ex, y2: ey, c: -1 });
    if (hitU) this.damageUnit(hitU, dmg, e.x, e.y);
    else if (hitW) hitW.hp -= dmg;
    else if (!decoyHit && wall.hitWall && bestT === wall.dist) {
      if (this.grid.get(wall.tx, wall.ty) === T.GLASS) this.breakGlass(wall.tx, wall.ty);
    }
  }

  private lowWallBetween(x: number, y: number, dx: number, dy: number, t0: number, t1: number): number {
    const step = fx(0.25);
    for (let tt = t0; tt < t1; tt += step) {
      const px = x + mul(dx, tt);
      const py = y + mul(dy, tt);
      if (this.grid.get(Math.floor(px / ONE), Math.floor(py / ONE)) === T.LOW) return tt;
    }
    return -1;
  }

  private updateRusher(e: Enemy, q: number): void {
    const S = BAL.enemies.rusher;
    // wind-up
    if (e.windupQ > 0) {
      e.windupQ -= q;
      if (e.windupQ <= 0) {
        e.chargeQ = sec(0.6) * 4;
        e.chargeHit = false;
      }
      return;
    }
    if (e.chargeQ > 0) {
      e.chargeQ -= q;
      const step = Math.trunc((Math.round((S.charge * this.enemySpeedMul * ONE) / TICK) * q) / 4);
      const nx = e.x + mul(e.cvx, step);
      const ny = e.y + mul(e.cvy, step);
      const r = ENEMY_R - fx(0.08);
      let blocked = false;
      if (!circleHitsGrid(this.grid, nx, e.y, r, this)) e.x = nx;
      else blocked = true;
      if (!circleHitsGrid(this.grid, e.x, ny, r, this)) e.y = ny;
      else blocked = true;
      if (!e.chargeHit) {
        for (const u of this.units) {
          if (!u.alive || u.extracted) continue;
          if (dist2(u.x, u.y, e.x, e.y) <= mulSq(UNIT_R + ENEMY_R + fx(0.1))) {
            this.damageUnit(u, S.dmg, e.x, e.y);
            this.fxq({ k: 'shake', x: 0, y: 0, v: 4 });
            e.chargeHit = true;
            e.chargeQ = 0;
            break;
          }
        }
      }
      if (blocked) e.chargeQ = 0;
      if (e.chargeQ <= 0) e.cdQ = sec(1) * 4;
      return;
    }
    if (e.cdQ > 0) e.cdQ -= q;
    // chase the nearest unit
    let best: Unit | null = null;
    let bd = 0;
    for (const u of this.units) {
      if (!u.alive || u.extracted || u.veil > 0) continue;
      const d2 = dist2(u.x, u.y, e.x, e.y);
      if (!best || d2 < bd) {
        best = u;
        bd = d2;
      }
    }
    if (!best) return;
    const range = fx(S.range);
    if (e.cdQ <= 0 && bd <= range * range && this.losClear(e.x, e.y, best.x, best.y)) {
      const a = atan2(best.y - e.y, best.x - e.x);
      e.face = a;
      e.cvx = cos(a);
      e.cvy = sin(a);
      e.windupQ = sec(S.windup) * 4;
      return;
    }
    this.moveEnemyToward(e, best.x, best.y, S.speed, q);
  }

  private updateSniper(e: Enemy, q: number): void {
    const S = BAL.enemies.sniper;
    if (e.cdQ > 0) {
      e.cdQ -= q;
      return;
    }
    const fov = deg(S.fov);
    const target = this.visibleUnitFor(e.x, e.y, e.face, fov, fx(S.range * (this.mods.has('fog') ? 0.7 : 1)), false);
    if (!target) {
      if (e.aimQ > 0) {
        e.aimQ -= q;
        if (e.aimQ <= 0) e.aimQ = 0;
      }
      // slow sweep
      e.sweepQ += q;
      const ph = Math.trunc(e.sweepQ / 4) % (sec(8) * 2);
      const off = ph < sec(8) ? ph : sec(8) * 2 - ph;
      e.face = (e.baseFace + Math.trunc(((off - sec(4)) * deg(22)) / sec(4))) & ANG_MASK;
      return;
    }
    e.targetId = target.id;
    e.face = turnToward(e.face, atan2(target.y - e.y, target.x - e.x), Math.trunc((50 * q) / 4) + 1);
    e.aimX = target.x;
    e.aimY = target.y;
    if (e.aimQ === 0) this.ev('sniper', -1, target.x, target.y, target.id);
    e.aimQ += q;
    if (e.aimQ >= sec(S.aim) * 4) {
      e.aimQ = 0;
      e.cdQ = sec(S.cooldown) * 4;
      const acc = e.suppressed > 0 ? 0.6 : 1.0;
      this.enemyShoot(e, target.x, target.y, S.dmg, acc, fx(S.range));
      this.fxq({ k: 'shake', x: 0, y: 0, v: 2 });
    }
  }

  private updateDrone(e: Enemy, q: number): void {
    const S = BAL.enemies.drone;
    if (e.emp > 0) {
      e.emp--;
      return;
    }
    const r = fx(S.sight * this.sightMul);
    let seen: Unit | null = null;
    for (const u of this.units) {
      if (!u.alive || u.extracted || u.veil > 0) continue;
      // the drone's camera cannot see through walls or smoke
      if (dist2(u.x, u.y, e.x, e.y) <= r * r && this.losClear(e.x, e.y, u.x, u.y)) {
        seen = u;
        break;
      }
    }
    if (seen && this.alarmTick < 0) {
      e.detect += q;
      e.targetId = seen.id;
      if (e.detect >= sec(BAL.alarm.droneSight) * 4) this.raiseAlarm(seen.x, seen.y, 'drone');
    } else {
      e.targetId = -1;
      if (e.detect > 0) e.detect = Math.max(0, e.detect - 1);
    }
    if (seen && this.alarmTick < 0) return; // hover and signal
    this.patrol(e, S.speed, q);
  }

  private updateCamera(c: Camera, q: number): void {
    c.seeing = false;
    if (c.hacked) return;
    if (c.emp > 0) {
      c.emp--;
      return;
    }
    const S = BAL.enemies.camera;
    c.sweepQ += q;
    const period = sec(S.period);
    const ph = Math.trunc(c.sweepQ / 4) % period;
    const half = period / 2;
    const off = ph < half ? ph : period - ph; // 0..half
    c.face = (c.baseFace + Math.trunc(((off - half / 2) * deg(S.sweep)) / (half / 2))) & ANG_MASK;
    if (this.alarmTick >= 0) return;
    const range = fx(S.range * this.sightMul);
    const u = this.visibleUnitFor(c.x, c.y, c.face, deg(S.fov / 2 + 6), range, true, true);
    if (u) {
      c.seeing = true;
      c.detect += q;
      if (c.detect >= sec(BAL.alarm.cameraSight) * 4) this.raiseAlarm(u.x, u.y, 'camera');
    } else if (c.detect > 0) c.detect = Math.max(0, c.detect - 2);
  }

  private updateTurret(tr: Turret, q: number): void {
    if (!tr.alive || tr.disabled) return;
    if (tr.hitFlash > 0) tr.hitFlash--;
    if (tr.emp > 0) {
      tr.emp--;
      return;
    }
    const S = BAL.enemies.turret;
    const half = deg(S.arc / 2);
    const range = fx(S.range);
    if (tr.friendly > 0) {
      // hacked turret: fires at enemies
      tr.friendly--;
      if (tr.friendly === 0) {
        tr.disabled = true;
        return;
      }
      let best: Enemy | null = null;
      let bd = 0;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d2 = dist2(e.x, e.y, tr.x, tr.y);
        if (d2 > range * range || !this.losClear(tr.x, tr.y, e.x, e.y)) continue;
        if (!best || d2 < bd) {
          best = e;
          bd = d2;
        }
      }
      if (best) {
        tr.face = turnToward(tr.face, atan2(best.y - tr.y, best.x - tr.x), 60);
        tr.cdQ -= 4;
        if (tr.cdQ <= 0) {
          tr.cdQ += Math.round((TICK * 4) / S.rate);
          const r = hrand(this.seed, tr.id, this.tick, 5) % 1000;
          if (r < 700) {
            this.fxq({ k: 'tracer', x: tr.x, y: tr.y, x2: best.x, y2: best.y, c: 9 });
            this.damageEnemy(best, S.dmg, null);
          }
        }
      }
      return;
    }
    // sweep within its arc
    const target = this.visibleUnitFor(tr.x, tr.y, tr.face, deg(30), range, false);
    let inArc = target && Math.abs(angDiff(atan2(target.y - tr.y, target.x - tr.x), tr.baseFace)) <= half ? target : null;
    if (!inArc) {
      tr.sweepQ += q;
      const period = sec(5);
      const ph = Math.trunc(tr.sweepQ / 4) % period;
      const off = ph < period / 2 ? ph : period - ph;
      tr.face = (tr.baseFace + Math.trunc(((off - period / 4) * half) / (period / 4))) & ANG_MASK;
      if (tr.detect > 0) tr.detect = Math.max(0, tr.detect - 2);
      return;
    }
    tr.face = turnToward(tr.face, atan2(inArc.y - tr.y, inArc.x - tr.x), Math.trunc((70 * q) / 4) + 1);
    if (this.alarmTick < 0) {
      tr.detect += q;
      if (tr.detect >= sec(S.sight) * 4) this.raiseAlarm(inArc.x, inArc.y, 'turret');
      return;
    }
    tr.cdQ -= q;
    if (tr.cdQ <= 0) {
      tr.cdQ += Math.round((TICK * 4) / S.rate);
      this.enemyShoot(tr, inArc.x, inArc.y, S.dmg, S.acc, range);
    }
  }

  // =========================================================================
  // State hash (once per second)
  // =========================================================================
  stateHash(): number {
    const h = new Hasher();
    h.int(this.tick);
    h.int(this.alarmTick);
    h.int(this.fracture);
    h.int(this.kronit);
    for (const u of this.units) {
      h.int(u.id);
      h.int(u.x);
      h.int(u.y);
      h.int(u.hp);
      h.int(u.alive ? 1 : 0);
      h.int(u.extracted ? 1 : 0);
      h.int(u.carry.length);
      h.int(u.kind === 'present' ? 0 : u.kind === 'echo' ? 1 : 2);
    }
    for (const e of this.enemies) {
      h.int(e.id);
      h.int(e.x);
      h.int(e.y);
      h.int(e.hp);
      h.int(e.face);
    }
    for (const l of this.loot) {
      h.int(l.x);
      h.int(l.y);
      h.int(l.carrier);
      h.int(l.state.length);
    }
    for (const tr of this.turrets) h.int(tr.hp);
    for (let i = 0; i < this.grid.t.length; i++) if (this.grid.t[i] === T.RUBBLE || this.grid.t[i] === T.GLASS_BROKEN) h.int(i);
    return h.value;
  }

  /** Finalize the present's recording (end of the loop). */
  finishRecording(): Recording {
    const r = this.rec;
    if (r.len === 0) {
      r.len = 1;
      r.px[0] = this.present.x;
      r.py[0] = this.present.y;
    }
    return {
      loop: r.loop, setup: { ...r.setup }, len: r.len, px: r.px.slice(0, r.len), py: r.py.slice(0, r.len), face: r.face.slice(0, r.len),
      actions: r.actions.slice(), end: r.end,
    };
  }
}

// --- geometry helpers (fixed point) ----------------------------------------
export function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}
function mulSq(v: number): number {
  return v * v;
}
/** Squared point–segment distance. */
export function segDistSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const ab2 = abx * abx + aby * aby;
  if (ab2 === 0) return apx * apx + apy * apy;
  let tq = Math.trunc(((apx * abx + apy * aby) / ab2) * 65536);
  tq = clamp(tq, 0, 65536);
  const cx = ax + Math.trunc((abx * tq) / 65536);
  const cy = ay + Math.trunc((aby * tq) / 65536);
  return dist2(px, py, cx, cy);
}
/** Ray–circle intersection: hit parameter, or −1. */
function rayCircle(ox: number, oy: number, dx: number, dy: number, cx: number, cy: number, r: number): number {
  const vx = cx - ox;
  const vy = cy - oy;
  const t = mul(vx, dx) + mul(vy, dy);
  if (t < 0) return -1;
  const perp2 = vx * vx + vy * vy - t * t;
  if (perp2 > r * r) return -1;
  return Math.max(0, t - isqrt(Math.max(0, r * r - perp2)));
}
/** Ray–segment intersection. */
function raySeg(ox: number, oy: number, dx: number, dy: number, ax: number, ay: number, bx: number, by: number): number {
  const ex = bx - ax;
  const ey = by - ay;
  const den = mul(dx, ey) - mul(dy, ex);
  if (den === 0) return -1;
  const wx = ax - ox;
  const wy = ay - oy;
  const t = Math.trunc(((mul(wx, ey) - mul(wy, ex)) * ONE) / den);
  const s = Math.trunc(((mul(wx, dy) - mul(wy, dx)) * ONE) / den);
  if (t < 0 || s < 0 || s > ONE) return -1;
  return t;
}

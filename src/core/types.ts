import type { EnemyType, LootType } from './level';

export type KitId = 'breacher' | 'shade' | 'gunner' | 'tech';
export const KITS: KitId[] = ['breacher', 'shade', 'gunner', 'tech'];
export type GadgetId = 'none' | 'smoke' | 'decoy' | 'emp' | 'stim';
export const GADGETS: GadgetId[] = ['none', 'smoke', 'decoy', 'emp', 'stim'];
export type GearId = 'none' | 'plate' | 'mag' | 'barrel' | 'silencer' | 'ap' | 'akku' | 'amp';
export const GEARS: GearId[] = ['none', 'plate', 'mag', 'barrel', 'silencer', 'ap', 'akku', 'amp'];
export const GEAR_RARITY: Record<GearId, 'common' | 'rare' | 'epic' | ''> = {
  none: '', plate: 'common', mag: 'common', barrel: 'common', silencer: 'rare', ap: 'rare', akku: 'epic', amp: 'epic',
};

export type Modifier = 'fog' | 'armored' | 'fast' | 'lateAlarm' | 'slowEnemies' | 'sentinelsFire' | 'friendlyFire';

/** Per-tick input (4 bytes): move 2 × 8 bit, aim 8 bit, buttons 8 bit. */
export interface InputFrame {
  mx: number; // −127..127
  my: number;
  aim: number; // 0..255 → 0..4080 angle units
  b: number;
}
export const B = { FIRE: 1, DODGE: 2, ABILITY: 4, GADGET: 8, INTERACT: 16, FRACTURE: 32, JUMP: 64 } as const;
export const EMPTY_INPUT: InputFrame = { mx: 0, my: 0, aim: 0, b: 0 };

export function encodeInputs(frames: InputFrame[]): Uint8Array {
  const out = new Uint8Array(frames.length * 4);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    out[i * 4] = f.mx & 255;
    out[i * 4 + 1] = f.my & 255;
    out[i * 4 + 2] = f.aim & 255;
    out[i * 4 + 3] = f.b & 255;
  }
  return out;
}
export function decodeInputs(bytes: Uint8Array): InputFrame[] {
  const out: InputFrame[] = [];
  for (let i = 0; i + 3 < bytes.length; i += 4) {
    out.push({ mx: (bytes[i] << 24) >> 24, my: (bytes[i + 1] << 24) >> 24, aim: bytes[i + 2], b: bytes[i + 3] });
  }
  return out;
}

export interface LoopSetup {
  kit: KitId;
  gadget: GadgetId;
  gear: GearId;
  spawn: number;
}

export type ActionKind = 'shot' | 'dodge' | 'ability' | 'gadget' | 'interact' | 'fracture';
export interface Action {
  t: number;
  k: ActionKind;
  a: number; // angle
  c: number; // interaction target code
}

/** Recording of a kept loop: path and actions (not raw input). */
export interface Recording {
  loop: number;
  setup: LoopSetup;
  len: number;
  px: Int32Array;
  py: Int32Array;
  face: Int16Array;
  actions: Action[];
  end: 'time' | 'death' | 'extract' | 'jump';
}

export type UnitKind = 'present' | 'echo' | 'sentinel';

export interface Interact {
  code: number;
  left: number;
  total: number;
  x: number;
  y: number;
}

export interface Unit {
  id: number; // = loop index (0-based)
  loop: number;
  kind: UnitKind;
  kit: KitId;
  gear: GearId;
  gadget: GadgetId;
  gadgetUsed: boolean;
  abilityUses: number;
  x: number;
  y: number;
  face: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  extracted: boolean;
  carry: number[];
  dodgeCharges: number;
  dodgeRecharge: number;
  dodgeTicks: number;
  dvx: number;
  dvy: number;
  iframes: number;
  fireCd: number;
  spin: number;
  veil: number;
  stim: number;
  armorCd: number;
  interact: Interact | null;
  prevB: number;
  // echo
  rec: Recording | null;
  pathIdx: number;
  actIdx: number;
  stuck: boolean;
  pendingInteract: { code: number; until: number } | null;
  selfSaved: boolean;
  noSelfSave: boolean;
  sentinelCd: number;
  deathTick: number;
  lastHitBy: number;
}

export type EnemyState = 'patrol' | 'suspicious' | 'investigate' | 'alert';

export interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  y: number;
  face: number;
  baseFace: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  state: EnemyState;
  route: { x: number; y: number }[];
  wp: number;
  waitQ: number;
  waitMaxQ: number;
  detect: number; // in quarter ticks
  targetId: number; // unit id or −1; decoys use 1000+
  lastX: number;
  lastY: number;
  hasLast: boolean;
  cdQ: number;
  aimQ: number; // sniper aim progress
  aimX: number;
  aimY: number;
  suppressed: number;
  path: number[];
  pathAge: number;
  goalX: number;
  goalY: number;
  investigateQ: number;
  windupQ: number;
  chargeQ: number;
  cvx: number;
  cvy: number;
  chargeHit: boolean;
  emp: number;
  sweepQ: number;
  hitFlash: number;
}

export interface Camera {
  id: number;
  x: number;
  y: number;
  baseFace: number;
  face: number;
  detect: number;
  hacked: boolean;
  emp: number;
  sweepQ: number;
  seeing: boolean;
}

export interface Turret {
  id: number;
  x: number;
  y: number;
  baseFace: number;
  face: number;
  hp: number;
  alive: boolean;
  friendly: number; // ticks left
  disabled: boolean;
  emp: number;
  detect: number;
  cdQ: number;
  sweepQ: number;
  hitFlash: number;
}

export type LootState = 'world' | 'terminal' | 'carried' | 'extracted';
export interface Loot {
  id: number;
  type: LootType;
  value: number;
  x: number;
  y: number;
  state: LootState;
  carrier: number;
  terminal: number;
  dropped: boolean;
}

export interface Terminal {
  id: number;
  x: number;
  y: number;
  chips: number[];
}

export interface Charge { id: number; x: number; y: number; fuse: number; owner: number }
export interface Smoke { x: number; y: number; ticks: number; r: number }
export interface Decoy { id: number; x: number; y: number; ticks: number }
export interface ShieldWall { id: number; x1: number; y1: number; x2: number; y2: number; hp: number; ticks: number; owner: number }
export interface Barrel { id: number; x: number; y: number; hp: number; alive: boolean }

export type EventType =
  | 'pickup' | 'death' | 'extract' | 'alarm' | 'hack' | 'kill' | 'selfsave' | 'miss' | 'sentinel'
  | 'breach' | 'gates' | 'reinforce' | 'explosion' | 'fracture' | 'jumpcut' | 'handover' | 'sniper' | 'heliOpen' | 'heliClose' | 'spawn';

export interface SimEvent {
  t: number;
  u: number; // unit (loop) or −1
  type: EventType;
  x: number;
  y: number;
  v: number;
}

/** Presentation only: tracers, explosions, damage numbers. Not part of the state hash. */
export interface Vfx {
  k: 'tracer' | 'explosion' | 'dmg' | 'spark' | 'glass' | 'laser' | 'arc' | 'pickup' | 'extract' | 'hitstop' | 'death' | 'selfsave' | 'echoDeath' | 'shake' | 'emp' | 'smoke' | 'sentinel';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  v?: number;
  c?: number; // color index: loop index or −1 (enemy)
}

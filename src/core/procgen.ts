// Deterministic procedural level generator for the Kronos Depths.
// It places hand-designed room modules on the simulation grid by rules, then
// adds guards, cameras, loot and a time-windowed exit. The same seed always
// rebuilds the same level, so every run can be replayed and verified.
import { PCG32 } from './fixed';
import type { EnemyDef, LevelDef, LootType, P } from './level';
import { Grid, MapBuilder, findPath } from './map';
import type { Modifier } from './types';

export const GEN_VERSION = 1;

type ModuleKind = 'vault' | 'office' | 'storage' | 'post' | 'catwalk' | 'hall';

interface Cell {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  kind: ModuleKind;
}

export interface DepthLevel {
  level: LevelDef;
  modules: ModuleKind[];
}

const W = 64;
const H = 36;
const COLS = [
  [8, 22],
  [24, 38],
  [40, 55],
];
const ROWS = [
  [2, 16],
  [18, 33],
];

export function generateDepth(seed: number, depth: number): DepthLevel {
  for (let attempt = 0; attempt < 40; attempt++) {
    const lv = tryGenerate((seed + attempt * 7919) >>> 0, depth);
    if (lv) return lv;
  }
  throw new Error('generator failed for seed ' + seed);
}

function tryGenerate(seed: number, depth: number): DepthLevel | null {
  const rng = new PCG32(seed, 77);
  const b = new MapBuilder(W, H, ',');
  b.outline(0, 0, W - 1, H - 1, '#');
  b.room(7, 1, 56, 34);
  // inner partitions
  b.vline(23, 1, 34);
  b.vline(39, 1, 34);
  b.hline(7, 56, 17);

  // module assignment: exactly one vault in the middle or east column
  const kinds: ModuleKind[] = ['office', 'storage', 'post', 'catwalk', 'hall', 'storage', 'office', 'hall'];
  const cells: Cell[] = [];
  const vaultIdx = 1 + rng.range(0, 1) + 3 * rng.range(0, 1); // col 1..2, row 0..1
  const pool = kinds.slice();
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      let kind: ModuleKind;
      if (idx === vaultIdx) kind = 'vault';
      else kind = pool.splice(rng.range(0, pool.length - 1), 1)[0];
      cells.push({ x0: COLS[c][0], y0: ROWS[r][0], x1: COLS[c][1], y1: ROWS[r][1], kind });
    }
  }

  // doors between cells (2 wide), west and east exits of the building
  const door = (x0: number, y0: number, x1: number, y1: number, c = '.') => b.fill(x0, y0, x1, y1, c);
  for (let r = 0; r < 2; r++) {
    const [ry0, ry1] = ROWS[r];
    const dy = ry0 + 2 + rng.range(0, ry1 - ry0 - 6);
    door(23, dy, 23, dy + 1);
    const dy2 = ry0 + 2 + rng.range(0, ry1 - ry0 - 6);
    door(39, dy2, 39, dy2 + 1);
    const wy = ry0 + 3 + rng.range(0, ry1 - ry0 - 8);
    door(7, wy, 7, wy + 1, 'L');
    const ey = ry0 + 3 + rng.range(0, ry1 - ry0 - 8);
    door(56, ey, 56, ey + 2);
  }
  for (let c = 0; c < 3; c++) {
    if (c !== 1 && rng.range(0, 2) === 0) continue;
    const [cx0, cx1] = COLS[c];
    const dx = cx0 + 2 + rng.range(0, cx1 - cx0 - 5);
    door(dx, 17, dx + 1, 17);
  }

  const enemies: EnemyDef[] = [];
  const cameras: { x: number; y: number; face: number }[] = [];
  const turrets: { x: number; y: number; face: number }[] = [];
  const terminals: LevelDef['terminals'] = [];
  const loot: LevelDef['loot'] = [];
  const barrels: P[] = [];
  const mult = 1 + 0.1 * depth;
  const val = (lo: number, hi: number): [number, number] => [Math.round(lo * mult), Math.round(hi * mult)];
  const guardsPerCell = depth >= 6 ? 2 : 1;

  const patrolIn = (c: Cell, inset = 2): P[] => [
    { x: c.x0 + inset + 0.5, y: c.y0 + inset + 0.5 },
    { x: c.x1 - inset + 0.5, y: c.y0 + inset + 0.5 },
    { x: c.x1 - inset + 0.5, y: c.y1 - inset + 0.5 },
    { x: c.x0 + inset + 0.5, y: c.y1 - inset + 0.5 },
  ];

  for (const c of cells) {
    const cx = Math.floor((c.x0 + c.x1) / 2);
    const cy = Math.floor((c.y0 + c.y1) / 2);
    switch (c.kind) {
      case 'vault': {
        // inner vault room with one weak side wall
        const vx0 = cx - 4;
        const vx1 = cx + 4;
        const vy0 = cy - 3;
        const vy1 = cy + 3;
        b.room(vx0, vy0, vx1, vy1, 'V');
        const side = rng.range(0, 1);
        if (side === 0) b.fill(vx0, cy - 1, vx0, cy, 'W');
        else b.fill(vx1, cy - 1, vx1, cy, 'W');
        loot.push({ type: 'core', x: cx + 0.5, y: cy + 0.5, value: val(6000, 9000) });
        const tx = side === 0 ? vx0 - 2 : vx1 + 2;
        const ty = c.y0 + 1;
        turrets.push({ x: tx + 0.5, y: ty + 0.5, face: 90 });
        barrels.push({ x: (side === 0 ? vx1 + 2 : vx0 - 2) + 0.5, y: c.y1 - 1.5 });
        enemies.push({ type: 'guard', x: c.x0 + 1.5, y: c.y1 - 1.5, face: 0, route: [{ x: c.x0 + 1.5, y: c.y1 - 1.5 }, { x: c.x1 - 1.5, y: c.y1 - 1.5 }], wait: 1.5 });
        break;
      }
      case 'office': {
        b.fill(c.x0 + 2, c.y0 + 2, c.x0 + 5, c.y0 + 2, '=');
        b.fill(c.x1 - 5, c.y1 - 3, c.x1 - 2, c.y1 - 3, '=');
        if (rng.range(0, 1)) b.fill(c.x0 + 3, cy, c.x1 - 3, cy, 'G');
        terminals.push({ x: c.x0 + 2.5, y: c.y0 + 3.5, chips: 2, value: val(900, 1500) });
        loot.push({ type: 'cash', x: c.x1 - 1.5, y: c.y1 - 1.5, value: val(300, 600) });
        for (let i = 0; i < guardsPerCell; i++) enemies.push({ type: 'guard', x: c.x0 + 2.5, y: c.y1 - 2.5, face: 0, route: patrolIn(c, 2 + i), wait: 1.2 });
        break;
      }
      case 'storage': {
        b.fill(c.x0 + 3, c.y0 + 3, c.x0 + 5, c.y0 + 6, 'C');
        b.fill(c.x1 - 5, c.y1 - 6, c.x1 - 3, c.y1 - 3, 'C');
        b.fill(cx - 1, cy + 1, cx + 1, cy + 1, '=');
        loot.push({ type: 'cash', x: c.x1 - 2.5, y: c.y0 + 2.5, value: val(300, 600) });
        loot.push({ type: 'cash', x: c.x0 + 2.5, y: c.y1 - 2.5, value: val(300, 600) });
        if (depth >= 3 && rng.range(0, 1)) loot.push({ type: 'relic', x: cx + 0.5, y: cy - 1.5, value: val(3000, 4500) });
        enemies.push({ type: depth >= 3 ? 'shield' : 'guard', x: cx + 0.5, y: c.y0 + 2.5, face: 90, route: [{ x: cx + 0.5, y: c.y0 + 2.5 }, { x: cx + 0.5, y: c.y1 - 2.5 }], wait: 2 });
        barrels.push({ x: c.x0 + 1.5, y: cy + 0.5 });
        break;
      }
      case 'post': {
        cameras.push({ x: c.x0 + 1.4, y: c.y0 + 1.4, face: 45 });
        b.fill(cx - 2, cy, cx + 2, cy, '=');
        loot.push({ type: 'cash', x: cx + 0.5, y: cy + 2.5, value: val(300, 600) });
        for (let i = 0; i < guardsPerCell; i++) enemies.push({ type: 'guard', x: c.x1 - 2.5, y: c.y0 + 2.5, face: 180, route: patrolIn(c, 3 + i), wait: 1 });
        break;
      }
      case 'catwalk': {
        b.fill(c.x1 - 3, c.y0 + 1, c.x1 - 1, c.y1 - 1, '_');
        b.fill(c.x1 - 4, c.y0 + 3, c.x1 - 4, cy - 1, '=');
        b.fill(c.x1 - 4, cy + 2, c.x1 - 4, c.y1 - 3, '=');
        if (depth >= 2) enemies.push({ type: 'sniper', x: c.x1 - 1.5, y: cy + 0.5, face: 180 });
        else enemies.push({ type: 'guard', x: c.x0 + 2.5, y: cy + 0.5, face: 0, route: [{ x: c.x0 + 2.5, y: cy + 0.5 }, { x: c.x1 - 6.5, y: cy + 0.5 }], wait: 1.5 });
        loot.push({ type: 'cash', x: c.x1 - 1.5, y: c.y0 + 1.5, value: val(300, 600) });
        break;
      }
      case 'hall': {
        b.fill(c.x0 + 3, c.y0 + 3, c.x0 + 4, c.y0 + 4, '=');
        b.fill(c.x1 - 4, c.y0 + 3, c.x1 - 3, c.y0 + 4, '=');
        b.fill(c.x0 + 3, c.y1 - 4, c.x0 + 4, c.y1 - 3, '=');
        b.fill(c.x1 - 4, c.y1 - 4, c.x1 - 3, c.y1 - 3, '=');
        loot.push({ type: 'cash', x: cx + 0.5, y: cy + 0.5, value: val(300, 600) });
        if (depth >= 2) enemies.push({ type: 'drone', x: c.x0 + 2.5, y: cy + 0.5, face: 0, route: patrolIn(c, 2), wait: 0.5 });
        else enemies.push({ type: 'guard', x: c.x0 + 2.5, y: c.y0 + 2.5, face: 0, route: patrolIn(c, 2), wait: 1 });
        barrels.push({ x: cx + 2.5, y: cy - 2.5 });
        break;
      }
    }
  }
  // outdoor strips: helipad and gate
  b.fill(58, 2, 62, 8, 'H');
  b.fill(1, 1, 6, 34, ',');
  b.fill(2, 14, 4, 15, 'C');
  b.fill(59, 15, 61, 17, 'C');

  const rows = b.build();
  const grid = Grid.fromRows(rows);
  const spawns = [
    { x: 3.5, y: 6.5, nameKey: 'spawn.west' },
    { x: 3.5, y: 28.5, nameKey: 'spawn.south' },
  ];
  // validation: every loot item and both exits reachable from both spawns (weak walls count as breachable)
  const g2 = grid.clone();
  for (let i = 0; i < g2.t.length; i++) if (g2.t[i] === 6) g2.t[i] = 13;
  const targets: P[] = [...loot, ...terminals.map((t) => ({ x: t.x, y: t.y + 1 })), { x: 60, y: 5 }, { x: 60, y: 29 }];
  for (const s of spawns) {
    for (const tg of targets) {
      if (!findPath(g2, Math.floor(s.x), Math.floor(s.y), Math.floor(tg.x), Math.floor(tg.y), null, W * H)) return null;
    }
  }
  let total = 0;
  for (const l of loot) total += (l.value[0] + l.value[1]) / 2;
  for (const t of terminals) total += t.chips * ((t.value[0] + t.value[1]) / 2);
  const par = Math.round((total * 0.7) / 100) * 100;

  const level: LevelDef = {
    id: `depth_${seed}_${depth}`,
    nameKey: 'level.depth',
    descKey: 'level.depth.desc',
    district: 5,
    rows,
    loopSeconds: 60,
    loops: 4,
    par,
    spawns,
    exits: [
      { id: 'gate', kind: 'gate', x0: 58, y0: 26, x1: 62, y1: 32, nameKey: 'exit.gate' },
      { id: 'heli', kind: 'heli', x0: 58, y0: 2, x1: 62, y1: 8, open: [30, 52], nameKey: 'exit.heli' },
    ],
    enemies,
    cameras,
    turrets,
    terminals,
    loot,
    barrels,
    security: [{ x: 60.5, y: 20.5 }, { x: 61.5, y: 21.5 }],
  };
  return { level, modules: cells.map((c) => c.kind) };
}

/** Three anomaly choices for a depth; harder ones pay more. */
export function anomalyChoices(seed: number, depth: number): { mods: Modifier[]; bonus: number }[] {
  const rng = new PCG32(seed ^ (depth * 2654435761), 91);
  const all: { mods: Modifier[]; bonus: number }[] = [
    { mods: ['fog'], bonus: 0.05 },
    { mods: ['lateAlarm'], bonus: 0 },
    { mods: ['sentinelsFire'], bonus: 0 },
    { mods: ['armored'], bonus: 0.2 },
    { mods: ['fast'], bonus: 0.15 },
    { mods: ['friendlyFire'], bonus: 0.25 },
    { mods: ['armored', 'fast'], bonus: 0.4 },
  ];
  const out: { mods: Modifier[]; bonus: number }[] = [];
  while (out.length < 3) {
    const pick = all[rng.range(0, all.length - 1)];
    if (!out.includes(pick)) out.push(pick);
  }
  return out.sort((a, b) => a.bonus - b.bonus);
}

/** Daily seed: the same for everyone on a given UTC date. */
export function dailySeed(date = new Date()): number {
  const s = `${date.getUTCFullYear()}-${date.getUTCMonth() + 1}-${date.getUTCDate()}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function weeklySeed(date = new Date()): number {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const week = Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  return (d.getUTCFullYear() * 100 + week) >>> 0;
}

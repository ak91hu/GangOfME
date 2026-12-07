// Grid-based map: 1 tile = 1 m. The renderer builds visuals from it, the
// simulation uses it for collision, line of sight and bullet traces.
import { ONE, cos, sin } from './fixed';

export const T = {
  FLOOR: 0, // indoor floor
  OUT: 1, // outdoor asphalt
  WALL: 2,
  LOW: 3, // low wall / crates: cover
  CONT: 4, // shipping container
  GLASS: 5,
  WEAK: 6, // weak wall, breachable with a charge
  GATE: 7, // lockdown gate
  WATER: 8,
  LASER: 9, // laser gate (tutorial)
  CATWALK: 10,
  PAD: 11, // helipad
  VAULT: 12, // vault floor
  RUBBLE: 13,
  GLASS_BROKEN: 14,
  PLATE: 15, // pressure plate (tutorial)
} as const;
export type T = (typeof T)[keyof typeof T];

export const CHAR_TO_TILE: Record<string, T> = {
  '.': T.FLOOR, ',': T.OUT, '#': T.WALL, '=': T.LOW, C: T.CONT, G: T.GLASS, W: T.WEAK, L: T.GATE,
  '~': T.WATER, X: T.LASER, _: T.CATWALK, H: T.PAD, V: T.VAULT, r: T.RUBBLE, g: T.GLASS_BROKEN, P: T.PLATE,
};
export const TILE_TO_CHAR: string[] = [];

for (const [c, t] of Object.entries(CHAR_TO_TILE)) TILE_TO_CHAR[t] = c;

/** Dynamic tile state supplied by the world to the queries. */
export interface TileState {
  gateClosed(idx: number): boolean;
  laserClosed(idx: number): boolean;
}

export class Grid {
  readonly w: number;
  readonly h: number;
  readonly t: Uint8Array;
  constructor(w: number, h: number, t?: Uint8Array) {
    this.w = w;
    this.h = h;
    this.t = t ? t : new Uint8Array(w * h);
  }
  static fromRows(rows: string[]): Grid {
    const h = rows.length;
    const w = rows[0].length;
    const g = new Grid(w, h);
    for (let y = 0; y < h; y++) {
      if (rows[y].length !== w) throw new Error(`row ${y} width ${rows[y].length} != ${w}`);
      for (let x = 0; x < w; x++) {
        const c = rows[y][x];
        const tt = CHAR_TO_TILE[c];
        if (tt === undefined) throw new Error(`unknown tile '${c}' at ${x},${y}`);
        g.t[y * w + x] = tt;
      }
    }
    return g;
  }
  clone(): Grid {
    return new Grid(this.w, this.h, new Uint8Array(this.t));
  }
  get(x: number, y: number): T {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return T.WALL;
    return this.t[y * this.w + x] as T;
  }
  set(x: number, y: number, v: T): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.t[y * this.w + x] = v;
  }
}

export function blocksMove(t: T, idx: number, s: TileState | null): boolean {
  switch (t) {
    case T.WALL: case T.LOW: case T.CONT: case T.GLASS: case T.WEAK: case T.WATER:
      return true;
    case T.GATE:
      return s ? s.gateClosed(idx) : false;
    case T.LASER:
      return s ? s.laserClosed(idx) : true;
    default:
      return false;
  }
}

export function blocksSight(t: T, idx: number, s: TileState | null): boolean {
  switch (t) {
    case T.WALL: case T.CONT: case T.WEAK:
      return true;
    case T.GATE:
      return s ? s.gateClosed(idx) : false;
    default:
      return false;
  }
}

/** Bullets: glass also stops them (and shatters). */
export function blocksShot(t: T, idx: number, s: TileState | null): boolean {
  switch (t) {
    case T.WALL: case T.CONT: case T.WEAK: case T.GLASS:
      return true;
    case T.GATE:
      return s ? s.gateClosed(idx) : false;
    default:
      return false;
  }
}

/** Circle–grid collision: does a circle at (x, y) with radius r overlap a movement-blocking tile? */
export function circleHitsGrid(g: Grid, x: number, y: number, r: number, s: TileState | null, ignoreWalls = false): boolean {
  const x0 = Math.floor((x - r) / ONE);
  const x1 = Math.floor((x + r) / ONE);
  const y0 = Math.floor((y - r) / ONE);
  const y1 = Math.floor((y + r) / ONE);
  const r2 = r * r;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) return true;
      const idx = ty * g.w + tx;
      const tt = g.t[idx] as T;
      if (ignoreWalls) {
        if (tx === 0 || ty === 0 || tx === g.w - 1 || ty === g.h - 1) {
          /* the map border is a wall for drones too */
        } else continue;
      }
      if (!blocksMove(tt, idx, s)) continue;
      const cx = x < tx * ONE ? tx * ONE : x > (tx + 1) * ONE ? (tx + 1) * ONE : x;
      const cy = y < ty * ONE ? ty * ONE : y > (ty + 1) * ONE ? (ty + 1) * ONE : y;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < r2) return true;
    }
  }
  return false;
}

const STEP = ONE / 8;

/** Line of sight: no sight-blocking tile between two points (sampled every 1/8 tile). */
export function lineOfSight(g: Grid, x0: number, y0: number, x1: number, y1: number, s: TileState | null): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.max(Math.abs(dx), Math.abs(dy));
  const n = Math.max(1, Math.ceil(dist / STEP));
  let lastIdx = -1;
  for (let i = 1; i < n; i++) {
    const px = x0 + Math.trunc((dx * i) / n);
    const py = y0 + Math.trunc((dy * i) / n);
    const tx = Math.floor(px / ONE);
    const ty = Math.floor(py / ONE);
    const idx = ty * g.w + tx;
    if (idx === lastIdx) continue;
    lastIdx = idx;
    if (blocksSight(g.get(tx, ty), idx, s)) return false;
  }
  return true;
}

/** Number of distinct sight-blocking tiles crossed between two points (walls, closed gates, containers). */
export function wallsBetween(g: Grid, x0: number, y0: number, x1: number, y1: number, s: TileState | null, cap = 3): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.max(Math.abs(dx), Math.abs(dy));
  const n = Math.max(1, Math.ceil(dist / STEP));
  let lastIdx = -1;
  let walls = 0;
  let inWall = false;
  for (let i = 1; i < n; i++) {
    const px = x0 + Math.trunc((dx * i) / n);
    const py = y0 + Math.trunc((dy * i) / n);
    const tx = Math.floor(px / ONE);
    const ty = Math.floor(py / ONE);
    const idx = ty * g.w + tx;
    if (idx === lastIdx) continue;
    lastIdx = idx;
    const solid = blocksSight(g.get(tx, ty), idx, s);
    // a thick wall (several tiles in a row) counts once per crossing
    if (solid && !inWall && ++walls >= cap) return cap;
    inWall = solid;
  }
  return walls;
}

export interface RayHit {
  dist: number; // fixed-point distance to the wall
  tx: number;
  ty: number;
  hitWall: boolean;
}

/** Ray to the first wall (for bullets), up to `range`. */
export function rayToWall(g: Grid, x: number, y: number, ang: number, range: number, s: TileState | null): RayHit {
  const dx = cos(ang);
  const dy = sin(ang);
  const n = Math.ceil(range / STEP);
  let lastIdx = -1;
  for (let i = 1; i <= n; i++) {
    const d = i * STEP;
    const px = x + Math.trunc((dx * d) / ONE);
    const py = y + Math.trunc((dy * d) / ONE);
    const tx = Math.floor(px / ONE);
    const ty = Math.floor(py / ONE);
    const idx = ty * g.w + tx;
    if (idx === lastIdx) continue;
    lastIdx = idx;
    if (blocksShot(g.get(tx, ty), idx, s)) return { dist: d, tx, ty, hitWall: true };
  }
  return { dist: range, tx: -1, ty: -1, hitWall: false };
}

// --- A* pathfinding (deterministic, 8 directions, no corner cutting) --------

export function findPath(
  g: Grid,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  s: TileState | null,
  maxNodes = 4000,
): number[] | null {
  const W = g.w;
  const H = g.h;
  if (sx < 0 || sy < 0 || gx < 0 || gy < 0 || sx >= W || gx >= W || sy >= H || gy >= H) return null;
  const start = sy * W + sx;
  const goal = gy * W + gx;
  const walk = (i: number) => !blocksMove(g.t[i] as T, i, s);
  if (!walk(goal)) return null;
  const gScore = new Int32Array(W * H).fill(0x7fffffff);
  const came = new Int32Array(W * H).fill(-1);
  const closed = new Uint8Array(W * H);
  // binary heap: [f, sequence, index]
  const heap: number[][] = [];
  let seq = 0;
  const push = (f: number, i: number) => {
    const node = [f, seq++, i];
    heap.push(node);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (less(heap[k], heap[p])) {
        [heap[k], heap[p]] = [heap[p], heap[k]];
        k = p;
      } else break;
    }
  };
  const less = (a: number[], b: number[]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const pop = (): number[] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === k) break;
        [heap[k], heap[m]] = [heap[m], heap[k]];
        k = m;
      }
    }
    return top;
  };
  const hfun = (i: number) => {
    const x = i % W;
    const y = (i / W) | 0;
    const ddx = Math.abs(x - gx);
    const ddy = Math.abs(y - gy);
    return 10 * (ddx + ddy) - 6 * Math.min(ddx, ddy);
  };
  gScore[start] = 0;
  push(hfun(start), start);
  let expanded = 0;
  const DX = [1, -1, 0, 0, 1, 1, -1, -1];
  const DY = [0, 0, 1, -1, 1, -1, 1, -1];
  while (heap.length) {
    const cur = pop()[2];
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (++expanded > maxNodes) return null;
    const cx = cur % W;
    const cy = (cur / W) | 0;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DX[d];
      const ny = cy + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (!walk(ni)) continue;
      if (d >= 4) {
        if (!walk(cy * W + nx) || !walk(ny * W + cx)) continue;
      }
      const ng = gScore[cur] + (d >= 4 ? 14 : 10);
      if (ng < gScore[ni]) {
        gScore[ni] = ng;
        came[ni] = cur;
        push(ng + hfun(ni), ni);
      }
    }
  }
  if (came[goal] === -1 && goal !== start) return null;
  const path: number[] = [];
  let c = goal;
  while (c !== start && c !== -1) {
    path.push(c);
    c = came[c];
  }
  path.reverse();
  return path;
}

/** Is one tile reachable from another (ignoring dynamic elements)? */
export function reachable(g: Grid, sx: number, sy: number, gx: number, gy: number): boolean {
  return findPath(g, sx, sy, gx, gy, null, g.w * g.h) !== null;
}

// --- Map builder (levels are built in code, so they are versionable and diffable) ---

export class MapBuilder {
  readonly w: number;
  readonly h: number;
  readonly rows: string[][];
  constructor(w: number, h: number, fill = ',') {
    this.w = w;
    this.h = h;
    this.rows = [];
    for (let y = 0; y < h; y++) this.rows.push(new Array(w).fill(fill));
  }
  set(x: number, y: number, c: string): this {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.rows[y][x] = c;
    return this;
  }
  fill(x0: number, y0: number, x1: number, y1: number, c: string): this {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, c);
    return this;
  }
  outline(x0: number, y0: number, x1: number, y1: number, c = '#'): this {
    for (let x = x0; x <= x1; x++) {
      this.set(x, y0, c);
      this.set(x, y1, c);
    }
    for (let y = y0; y <= y1; y++) {
      this.set(x0, y, c);
      this.set(x1, y, c);
    }
    return this;
  }
  room(x0: number, y0: number, x1: number, y1: number, floor = '.'): this {
    this.fill(x0, y0, x1, y1, floor);
    return this.outline(x0, y0, x1, y1, '#');
  }
  hline(x0: number, x1: number, y: number, c = '#'): this {
    return this.fill(x0, y, x1, y, c);
  }
  vline(x: number, y0: number, y1: number, c = '#'): this {
    return this.fill(x, y0, x, y1, c);
  }
  build(): string[] {
    return this.rows.map((r) => r.join(''));
  }
}

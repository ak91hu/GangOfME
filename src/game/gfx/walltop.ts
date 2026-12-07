// Wall-top services: the partition walls stop short of the (unrendered) ceiling, so their tops
// carry what a real warehouse runs along them: open cable trays with bundled cables, and
// sections of galvanised ventilation duct with seam bands and grilles. Placement is derived
// from the tile grid alone (stable between runs); everything is merged into one mesh per
// material. Nothing here touches the floor, so it can never look like an obstacle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T, type Grid } from '../../core/map';

function hash(x: number, y: number, k: number): number {
  let h = (x * 374761393 + y * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

let mats: Record<'steel' | 'duct' | 'seam' | 'grille' | 'black' | 'grey' | 'orange' | 'blue', THREE.MeshStandardMaterial> | null = null;
function materials(): NonNullable<typeof mats> {
  // the wall tops sit above the lamps' reach: a faint self-lit lift (hex colours are sRGB, so
  // a light colour at low intensity) keeps the services as readable as the tops they stand on
  const lift = { emissive: 0x9aa4b4, emissiveIntensity: 0.12 };
  return (mats ??= {
    steel: new THREE.MeshStandardMaterial({ color: 0xa6adb6, roughness: 0.45, metalness: 0.8, ...lift }),
    duct: new THREE.MeshStandardMaterial({ color: 0xb9c0c8, roughness: 0.36, metalness: 0.85, ...lift, envMapIntensity: 1.2 }),
    seam: new THREE.MeshStandardMaterial({ color: 0x8e959e, roughness: 0.5, metalness: 0.8, ...lift }),
    grille: new THREE.MeshStandardMaterial({ color: 0x24282e, roughness: 0.7, metalness: 0.5 }),
    black: new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.55, metalness: 0, emissive: 0x08090b }),
    grey: new THREE.MeshStandardMaterial({ color: 0x6a7079, roughness: 0.6, metalness: 0, ...lift }),
    orange: new THREE.MeshStandardMaterial({ color: 0xc8692a, roughness: 0.55, metalness: 0, emissive: 0x1a0c04 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x2d5ea6, roughness: 0.55, metalness: 0, emissive: 0x060c18 }),
  });
}

type Mats = ReturnType<typeof materials>;

/** Collects transformed geometries per material and merges them at the end. */
class Batch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(mat: THREE.Material, geo: THREE.BufferGeometry): void {
    const list = this.parts.get(mat) ?? [];
    list.push(geo);
    this.parts.set(mat, list);
  }
  /** A box `len` long along the run axis, centred at run coordinate u (see Run.at). */
  box(mat: THREE.Material, run: Run, u: number, len: number, w: number, h: number, y: number, across = 0): void {
    const geo = run.alongX ? new THREE.BoxGeometry(len, h, w) : new THREE.BoxGeometry(w, h, len);
    const p = run.at(u, across);
    geo.translate(p.x, y, p.z);
    this.add(mat, geo);
  }
  /** A cylinder lying along the run axis. */
  rod(mat: THREE.Material, run: Run, u0: number, u1: number, r: number, y: number, across: number): void {
    const geo = new THREE.CylinderGeometry(r, r, u1 - u0, 7, 1);
    geo.rotateZ(Math.PI / 2);
    if (!run.alongX) geo.rotateY(Math.PI / 2);
    const p = run.at((u0 + u1) / 2, across);
    geo.translate(p.x, y, p.z);
    this.add(mat, geo);
  }
  build(): THREE.Group {
    const g = new THREE.Group();
    for (const [mat, list] of this.parts) {
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      for (const geo of list) geo.dispose();
    }
    return g;
  }
}

/** A straight run of single-thickness wall tiles. u runs along it in metres from its start. */
class Run {
  constructor(
    readonly alongX: boolean,
    readonly fixed: number, // the tile row (alongX) or column
    readonly start: number,
    readonly len: number,
  ) {}
  at(u: number, across: number): { x: number; z: number } {
    return this.alongX ? { x: this.start + u, z: this.fixed + 0.5 + across } : { x: this.fixed + 0.5 + across, z: this.start + u };
  }
}

function findRuns(g: Grid): Run[] {
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < g.w && y < g.h && g.get(x, y) === T.WALL;
  const runs: Run[] = [];
  // horizontal partitions: wall tiles with open tiles above and below
  for (let y = 1; y < g.h - 1; y++) {
    let s = -1;
    for (let x = 0; x <= g.w; x++) {
      const ok = x < g.w && wall(x, y) && !wall(x, y - 1) && !wall(x, y + 1);
      if (ok && s < 0) s = x;
      if (!ok && s >= 0) {
        if (x - s >= 4) runs.push(new Run(true, y, s, x - s));
        s = -1;
      }
    }
  }
  for (let x = 1; x < g.w - 1; x++) {
    let s = -1;
    for (let y = 0; y <= g.h; y++) {
      const ok = y < g.h && wall(x, y) && !wall(x - 1, y) && !wall(x + 1, y);
      if (ok && s < 0) s = y;
      if (!ok && s >= 0) {
        if (y - s >= 4) runs.push(new Run(false, x, s, y - s));
        s = -1;
      }
    }
  }
  return runs;
}

function cableTray(b: Batch, m: Mats, run: Run, top: number, seed: number): void {
  const u0 = 0.35;
  const u1 = run.len - 0.35;
  const len = u1 - u0;
  const mid = (u0 + u1) / 2;
  const off = (hash(seed, 3, 1) - 0.5) * 0.3; // not always dead centre
  const y = top + 0.09;
  // supports (short stands on the wall top) every ~1.5 m
  const n = Math.max(2, Math.round(len / 1.5) + 1);
  for (let i = 0; i < n; i++) {
    const u = u0 + 0.1 + ((len - 0.2) * i) / (n - 1);
    b.box(m.steel, run, u, 0.04, 0.3, 0.08, top + 0.04, off);
  }
  // the tray: a perforated floor plate and two side rails
  b.box(m.steel, run, mid, len, 0.32, 0.012, y, off);
  b.box(m.steel, run, mid, len, 0.012, 0.06, y + 0.03, off - 0.16);
  b.box(m.steel, run, mid, len, 0.012, 0.06, y + 0.03, off + 0.16);
  // cables, each with its own sag-free lay across the tray
  const colours = [m.black, m.grey, m.black, m.orange, m.blue, m.grey];
  const count = 3 + Math.floor(hash(seed, 7, 2) * 3);
  for (let i = 0; i < count; i++) {
    const r = 0.012 + hash(seed, i, 3) * 0.014;
    const across = off - 0.12 + (0.24 * (i + 0.5)) / count;
    const mat = colours[Math.floor(hash(seed, i, 4) * colours.length)];
    b.rod(mat, run, u0 + 0.02, u1 - 0.02, r, y + 0.006 + r, across);
  }
  // a cable tie band every metre or so
  for (let u = u0 + 0.6; u < u1 - 0.3; u += 1.1) b.box(m.black, run, u, 0.02, 0.3, 0.01, y + 0.05, off);
}

function duct(b: Batch, m: Mats, run: Run, top: number, seed: number): void {
  const u0 = 0.4;
  const u1 = run.len - 0.4;
  const len = u1 - u0;
  const mid = (u0 + u1) / 2;
  const w = 0.5;
  const h = 0.3;
  const y = top + 0.06 + h / 2;
  // cradles holding the duct off the wall top
  for (let u = u0 + 0.3; u < u1; u += 1.6) b.box(m.seam, run, u, 0.06, w + 0.06, 0.06, top + 0.03, 0);
  b.box(m.duct, run, mid, len, w, h, y, 0);
  // slip-joint bands every 1.2 m and end caps
  for (let u = u0 + 1.2; u < u1 - 0.2; u += 1.2) b.box(m.seam, run, u, 0.035, w + 0.025, h + 0.025, y, 0);
  b.box(m.seam, run, u0 + 0.02, 0.04, w + 0.03, h + 0.03, y, 0);
  b.box(m.seam, run, u1 - 0.02, 0.04, w + 0.03, h + 0.03, y, 0);
  // a supply grille on top of one section
  const gu = u0 + 0.6 + hash(seed, 5, 6) * Math.max(0.1, len - 1.2);
  b.box(m.seam, run, gu, 0.42, 0.34, 0.012, y + h / 2 + 0.004, 0);
  for (let i = 0; i < 6; i++) b.box(m.grille, run, gu - 0.17 + i * 0.068, 0.03, 0.28, 0.008, y + h / 2 + 0.012, 0);
}

/** Cable trays and ducts along the tops of the interior partition walls. */
export function buildWallTops(g: Grid, wallH: number): THREE.Group {
  const m = materials();
  const b = new Batch();
  for (const run of findRuns(g)) {
    const seed = run.fixed * 131 + run.start * 17 + (run.alongX ? 0 : 7);
    const k = hash(run.fixed, run.start, run.alongX ? 11 : 13);
    if (k < 0.5) cableTray(b, m, run, wallH, seed);
    else if (k < 0.8 && run.len >= 5) duct(b, m, run, wallH, seed);
  }
  return b.build();
}

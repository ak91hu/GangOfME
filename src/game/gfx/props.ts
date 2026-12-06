// Environment dressing built from the level grid: wall fixtures (pipe runs, conduit,
// junction boxes, extinguishers, vents, signs; downspouts, meters, AC units and
// floodlights outside), real cover pieces for LOW tiles (concrete jersey barriers,
// pallets, steel-cornered crates, workbenches) and shipping-container hardware
// (corner castings, door locking bars, stencils). Everything static is merged per
// material to keep draw calls low.
import * as THREE from 'three';
import { T, type Grid } from '../../core/map';
import { M, extrude, glow, mergeStatic, mesh, rbox, tubeX } from './common';
import * as TX from './textures';

export const WALL_H = 2.7;
export const LOW_H = 0.95;

function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const isOutside = (t: number) => t === T.OUT || t === T.PAD || t === T.WATER || t === T.CONT;
const isOpen = (t: number) => t !== T.WALL && t !== T.WEAK && t !== T.GLASS && t !== T.GATE && t !== T.CONT;

// --- shared prop materials ---------------------------------------------------------------------
let PM: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  const pm = TX.paintedMetal();
  const paint = (color: number, rough = 0.55, metal = 0.4) =>
    new THREE.MeshStandardMaterial({ color, roughnessMap: pm.roughnessMap, normalMap: pm.normalMap, normalScale: new THREE.Vector2(0.4, 0.4), roughness: rough * 1.4, metalness: metal });
  const conc = TX.concrete();
  const wood = TX.wood();
  return {
    pipe: paint(0x6a7280, 0.45, 0.7),
    pipeRed: paint(0x8a2a24, 0.5, 0.4),
    pipeYellow: paint(0xb08a1e, 0.5, 0.4),
    conduit: paint(0x8a929e, 0.4, 0.8),
    box: paint(0x7c8590, 0.5, 0.6),
    boxDark: paint(0x3a4048, 0.5, 0.6),
    red: paint(0xb0201a, 0.35, 0.2),
    galv: paint(0x9aa2aa, 0.35, 0.85),
    concrete: new THREE.MeshStandardMaterial({ ...conc, color: 0xb4b8be, roughness: 1 }),
    wood: new THREE.MeshStandardMaterial({ ...wood, color: 0xb89a74, roughness: 1 }),
    woodDark: new THREE.MeshStandardMaterial({ ...wood, color: 0x7a644a, roughness: 1 }),
    steelTop: paint(0x50585f, 0.35, 0.8),
    bench: paint(0x2f5a7a, 0.5, 0.5),
    plastic: new THREE.MeshStandardMaterial({ color: 0x1f4f8a, roughness: 0.55 }),
    wrap: new THREE.MeshStandardMaterial({ color: 0xc8d0d8, roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.78 }),
    cardboard: new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 0.9 }),
    reflector: new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.3, metalness: 0.2, emissive: 0x302820, emissiveIntensity: 1 }),
    stripeRed: new THREE.MeshStandardMaterial({ color: 0xa02018, roughness: 0.5 }),
    screen: glow(0x4fb8ff, 1.2),
    lampWarm: glow(0xffd9a0, 4),
    ledGreen: glow(0x40ff80, 4),
    ledRed: glow(0xff3030, 4),
  };
}
function mats() {
  return (PM ??= makeMats());
}

const signCache = new Map<string, THREE.MeshStandardMaterial>();
function signMat(text: string, bg: string, fg = '#f2f2f2'): THREE.MeshStandardMaterial {
  let m = signCache.get(text + bg);
  if (!m) {
    const tex = TX.signPlate(text, bg, fg);
    m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.1, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
    signCache.set(text + bg, m);
  }
  return m;
}

/**
 * A face anchor: a group on the wall face at tile (x, y) with local +Z along the outward
 * normal, +X along the wall and y = 0 at floor level.
 */
function anchor(parent: THREE.Group, x: number, y: number, nx: number, nz: number): THREE.Group {
  const a = new THREE.Group();
  a.position.set(x + 0.5 + nx * 0.5, 0, y + 0.5 + nz * 0.5);
  a.rotation.y = Math.atan2(nx, nz);
  parent.add(a);
  return a;
}

// --- interior wall fixtures ----------------------------------------------------------------------
function extinguisher(a: THREE.Group, u: number): void {
  const m = mats();
  a.add(mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.48, 14), m.red, u, 0.62, 0.1));
  a.add(mesh(new THREE.SphereGeometry(0.075, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), m.red, u, 0.86, 0.1));
  a.add(mesh(rbox(0.05, 0.08, 0.04, 0.01), M.darkSteel, u, 0.95, 0.1));
  a.add(mesh(tubeX(0.012, 0.16), M.rubber, u + 0.07, 0.8, 0.13));
  a.add(mesh(rbox(0.16, 0.04, 0.1, 0.008), M.darkSteel, u, 0.42, 0.05)); // bracket
  a.add(mesh(new THREE.PlaneGeometry(0.22, 0.22), signMat('FIRE', '#b01a14'), u, 1.3, 0.012));
}
function junctionBox(a: THREE.Group, u: number): void {
  const m = mats();
  a.add(mesh(rbox(0.42, 0.55, 0.14, 0.015), m.box, u, 1.45, 0.07));
  a.add(mesh(rbox(0.38, 0.5, 0.01, 0.004), m.boxDark, u, 1.45, 0.145));
  a.add(mesh(new THREE.PlaneGeometry(0.12, 0.1), signMat('⚡', '#e0b020', '#111'), u, 1.6, 0.152));
  a.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.08, 8).rotateX(Math.PI / 2), m.ledGreen, u + 0.14, 1.28, 0.16));
  a.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, WALL_H - 1.72, 10), m.conduit, u - 0.1, (WALL_H + 1.72) / 2, 0.05)); // conduit to the ceiling
  a.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 10), m.conduit, u + 0.1, 0.94, 0.05)); // down to a socket
  a.add(mesh(rbox(0.1, 0.12, 0.06, 0.01), m.box, u + 0.1, 0.65, 0.04));
}
function vent(a: THREE.Group, u: number): void {
  const m = mats();
  a.add(mesh(rbox(0.6, 0.4, 0.06, 0.01), m.galv, u, 2.15, 0.03));
  for (let i = 0; i < 6; i++) a.add(mesh(new THREE.BoxGeometry(0.54, 0.025, 0.05), M.darkSteel, u, 2.0 + i * 0.058, 0.05, -0.5, 0, 0));
}
function wallSign(a: THREE.Group, u: number, k: number): void {
  const signs: [string, string, string?][] = [['AUTHORISED\nPERSONNEL ONLY', '#1d4f9a'], ['B-07', '#e2e4e6', '#1a1a1a'], ['NO SMOKING', '#b01a14'], ['HIGH VOLTAGE', '#e0b020', '#111'], ['EXIT →', '#14804a']];
  const [t, bg, fg] = signs[k % signs.length];
  a.add(mesh(rbox(0.6, 0.24, 0.015, 0.004), M.darkSteel, u, 1.75, 0.008));
  a.add(mesh(new THREE.PlaneGeometry(0.58, 0.22), signMat(t, bg, fg), u, 1.75, 0.017));
}
function locker(a: THREE.Group, u: number): void {
  const m = mats();
  for (let i = 0; i < 2; i++) {
    a.add(mesh(rbox(0.38, 1.85, 0.45, 0.01), m.bench, u - 0.2 + i * 0.4, 0.925, 0.23));
    for (let j = 0; j < 4; j++) a.add(mesh(new THREE.BoxGeometry(0.2, 0.012, 0.01), M.darkSteel, u - 0.2 + i * 0.4, 1.6 + j * 0.035, 0.456));
    a.add(mesh(rbox(0.03, 0.1, 0.02, 0.005), m.galv, u - 0.06 + i * 0.4, 1.0, 0.46));
  }
}

// --- exterior wall fixtures ----------------------------------------------------------------------
function downspout(a: THREE.Group, u: number): void {
  const m = mats();
  a.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, WALL_H - 0.3, 10), m.galv, u, (WALL_H - 0.1) / 2, 0.08));
  a.add(mesh(rbox(0.18, 0.12, 0.2, 0.02), m.galv, u, WALL_H - 0.08, 0.1)); // hopper
  a.add(mesh(tubeX(0.05, 0.22).rotateY(Math.PI / 2), m.galv, u, 0.12, 0.17)); // shoe
  for (const y of [0.7, 1.6, 2.3]) a.add(mesh(rbox(0.13, 0.03, 0.12, 0.006), M.darkSteel, u, y, 0.06));
}
function meterBox(a: THREE.Group, u: number): void {
  const m = mats();
  a.add(mesh(rbox(0.55, 0.75, 0.22, 0.02), m.galv, u, 1.2, 0.11));
  a.add(mesh(rbox(0.5, 0.06, 0.26, 0.01), m.galv, u, 1.6, 0.13)); // rain hood
  a.add(mesh(new THREE.PlaneGeometry(0.2, 0.1), signMat('⚡ 400V', '#e0b020', '#111'), u, 1.42, 0.222));
  a.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 10), m.conduit, u + 0.18, 0.4, 0.06));
  a.add(mesh(new THREE.SphereGeometry(0.015, 8, 6), m.ledRed, u - 0.18, 1.48, 0.225));
}
function acUnit(a: THREE.Group, u: number): void {
  const m = mats();
  a.add(mesh(rbox(0.9, 0.65, 0.4, 0.03), m.galv, u, 0.42, 0.28));
  a.add(mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.02, 20).rotateX(Math.PI / 2), M.darkSteel, u - 0.12, 0.44, 0.485));
  for (let i = -3; i <= 3; i++) a.add(mesh(new THREE.BoxGeometry(0.44, 0.012, 0.012), m.galv, u - 0.12, 0.44 + i * 0.06, 0.495));
  for (const dx of [-0.38, 0.38]) a.add(mesh(rbox(0.06, 0.1, 0.42, 0.01), M.darkSteel, u + dx, 0.05, 0.28));
  a.add(mesh(new THREE.TorusGeometry(0.16, 0.025, 8, 16, Math.PI / 2), m.pipe, u + 0.3, 0.75, 0.15, 0, Math.PI / 2, 0));
}
function floodlight(a: THREE.Group, u: number): void {
  const m = mats();
  a.add(mesh(rbox(0.06, 0.06, 0.25, 0.01), M.darkSteel, u, WALL_H - 0.25, 0.12));
  const head = mesh(rbox(0.3, 0.16, 0.12, 0.02), M.darkSteel, u, WALL_H - 0.3, 0.27, 0.6, 0, 0);
  a.add(head);
  a.add(mesh(new THREE.PlaneGeometry(0.26, 0.12), m.lampWarm, u, WALL_H - 0.34, 0.31, Math.PI / 2 + 0.6, 0, 0));
}

/**
 * Wall fixtures for every exposed wall face. Continuous pipe runs follow whole wall
 * lines; single fixtures are scattered deterministically by tile hash.
 */
export function buildWallDressing(g: Grid): THREE.Group {
  const group = new THREE.Group();
  const m = mats();
  const solid = (t: number) => t === T.WALL;
  const dirs: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (!solid(g.get(x, y))) continue;
      for (const [nx, nz] of dirs) {
        const n = g.get(x + nx, y + nz);
        if (!isOpen(n) || x + nx < 0 || y + nz < 0 || x + nx >= g.w || y + nz >= g.h) continue;
        const outside = isOutside(n);
        // the wall line this face belongs to (constant coordinate + facing)
        const line = nz !== 0 ? (y + nz * 0.5) * 2 + (nz > 0 ? 1000 : 2000) : (x + nx * 0.5) * 2 + (nx > 0 ? 3000 : 4000);
        const a = anchor(group, x, y, nx, nz);
        const h = hash2(x * 7 + nx * 3 + 11, y * 13 + nz * 5 + 17);
        if (!outside) {
          // overhead pipe runs along about half the interior wall lines
          const pr = hash2(line, 77);
          if (pr < 0.55) {
            a.add(mesh(tubeX(0.055, 1.0, 12), pr < 0.2 ? m.pipeRed : m.pipe, 0, 2.42, 0.1));
            if (pr < 0.35) a.add(mesh(tubeX(0.035, 1.0, 10), pr < 0.1 ? m.pipeYellow : m.conduit, 0, 2.27, 0.07));
            if ((x + y) % 3 === 0) a.add(mesh(rbox(0.04, 0.2, 0.14, 0.006), M.darkSteel, 0, 2.38, 0.06)); // hanger
          }
          // a cable tray on a few lines
          if (hash2(line, 91) < 0.25) a.add(mesh(rbox(1.0, 0.05, 0.24, 0.004), m.galv, 0, 2.6, 0.13));
          if (h < 0.07) extinguisher(a, 0);
          else if (h < 0.15) junctionBox(a, 0);
          else if (h < 0.21) vent(a, 0);
          else if (h < 0.26) wallSign(a, 0, Math.floor(h * 1000));
          else if (h < 0.29 && isOpen(g.get(x + nx * 2, y + nz * 2))) locker(a, 0);
        } else {
          if (h < 0.1) downspout(a, 0);
          else if (h < 0.16) meterBox(a, 0);
          else if (h < 0.22 && isOpen(g.get(x + nx * 2, y + nz * 2))) acUnit(a, 0);
          else if (h < 0.27) floodlight(a, 0);
          else if (h < 0.31) wallSign(a, 0, 1);
          // a gutter along the roof edge
          a.add(mesh(rbox(1.0, 0.1, 0.14, 0.01), m.galv, 0, WALL_H - 0.05, 0.07));
        }
      }
    }
  }
  flatten(group);
  return group;
}

// --- cover pieces ------------------------------------------------------------------------------------
/** Concrete jersey barrier cross-section, extruded along X (length 1 m). */
let jerseyGeo: THREE.BufferGeometry | null = null;
function jersey(): THREE.BufferGeometry {
  if (!jerseyGeo) {
    // profile in (z, y): wide base, steep upper face
    const p: [number, number][] = [[-0.32, 0], [0.32, 0], [0.32, 0.08], [0.2, 0.26], [0.11, LOW_H - 0.02], [0.09, LOW_H], [-0.09, LOW_H], [-0.11, LOW_H - 0.02], [-0.2, 0.26], [-0.32, 0.08]];
    const g = extrude(p, 0.96, 0.012);
    g.rotateY(Math.PI / 2); // extrusion axis Z → X
    // box-project UVs so the concrete texture doesn't stretch
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(nor.getX(i)) > 0.7;
      uv[i * 2] = (ax ? pos.getZ(i) : pos.getX(i)) * 0.5;
      uv[i * 2 + 1] = pos.getY(i) * 0.5 + (Math.abs(nor.getY(i)) > 0.7 ? pos.getZ(i) * 0.5 : 0);
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    jerseyGeo = g;
  }
  return jerseyGeo;
}

function crate(p: THREE.Group, x: number, z: number, s: number, ry: number, y = 0): void {
  const m = mats();
  const c = new THREE.Group();
  c.position.set(x, y, z);
  c.rotation.y = ry;
  p.add(c);
  c.add(mesh(rbox(s, s, s, 0.01), m.wood, 0, s / 2, 0));
  // plank seams and battens on each side
  for (const sx of [-1, 1]) {
    c.add(mesh(new THREE.BoxGeometry(0.06, s * 0.98, 0.02), m.woodDark, sx * (s / 2 - 0.05), s / 2, s / 2 + 0.005));
    c.add(mesh(new THREE.BoxGeometry(0.06, s * 0.98, 0.02), m.woodDark, sx * (s / 2 - 0.05), s / 2, -s / 2 - 0.005));
    c.add(mesh(new THREE.BoxGeometry(0.02, s * 0.98, 0.06), m.woodDark, s / 2 + 0.005, s / 2, sx * (s / 2 - 0.05)));
    c.add(mesh(new THREE.BoxGeometry(0.02, s * 0.98, 0.06), m.woodDark, -s / 2 - 0.005, s / 2, sx * (s / 2 - 0.05)));
  }
  c.add(mesh(new THREE.BoxGeometry(s * 0.9, 0.06, 0.02), m.woodDark, 0, s / 2, s / 2 + 0.006, 0, 0, 0.9)); // diagonal brace
  // steel corner caps
  for (const cx of [-1, 1]) for (const cz of [-1, 1]) for (const cy of [0, 1]) c.add(mesh(rbox(0.09, 0.09, 0.09, 0.008), M.darkSteel, cx * (s / 2 - 0.035), 0.035 + cy * (s - 0.07), cz * (s / 2 - 0.035)));
  const st = new THREE.Mesh(new THREE.PlaneGeometry(s * 0.6, s * 0.2), stencilMat(['FRAGILE', 'CARGO 7', 'THIS SIDE UP', 'LOT 0417'][Math.floor(hash2(x * 31, z * 17) * 4)]));
  st.position.set(0, s * 0.62, s / 2 + 0.012);
  c.add(st);
}
const stencilCache = new Map<string, THREE.MeshStandardMaterial>();
function stencilMat(text: string, color = 'rgba(20,20,20,0.85)'): THREE.MeshStandardMaterial {
  let m = stencilCache.get(text + color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ map: TX.textDecal(text, { color, w: 512, h: 128 }), transparent: true, depthWrite: false, roughness: 0.9 });
    stencilCache.set(text + color, m);
  }
  return m;
}

function pallet(p: THREE.Group, x: number, z: number, ry: number, load: 'boxes' | 'wrap' | 'drums'): void {
  const m = mats();
  const c = new THREE.Group();
  c.position.set(x, 0, z);
  c.rotation.y = ry;
  p.add(c);
  for (const dz of [-0.4, 0, 0.4]) c.add(mesh(new THREE.BoxGeometry(0.96, 0.08, 0.1), m.woodDark, 0, 0.04, dz));
  for (let i = 0; i < 7; i++) c.add(mesh(new THREE.BoxGeometry(0.13, 0.025, 0.96), m.wood, -0.42 + i * 0.14, 0.095, 0));
  if (load === 'boxes') {
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) c.add(mesh(rbox(0.44, 0.38, 0.44, 0.01), m.cardboard, -0.23 + i * 0.46, 0.3 + k * 0.39, -0.23 + j * 0.46));
    c.add(mesh(rbox(0.94, 0.8, 0.94, 0.02), m.wrap, 0, 0.5, 0)); // stretch wrap
  } else if (load === 'wrap') {
    c.add(mesh(rbox(0.92, 0.78, 0.92, 0.04), m.wrap, 0, 0.5, 0));
    c.add(mesh(rbox(0.86, 0.72, 0.86, 0.02), m.plastic, 0, 0.48, 0));
  } else {
    for (const [dx, dz] of [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]]) {
      c.add(mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.82, 16), m.plastic, dx, 0.52, dz));
      c.add(mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.03, 16), m.plastic, dx, 0.3, dz));
      c.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 8), m.galv, dx + 0.1, 0.94, dz));
    }
  }
}

function workbench(p: THREE.Group, x: number, z: number, ry: number, k: number): void {
  const m = mats();
  const c = new THREE.Group();
  c.position.set(x, 0, z);
  c.rotation.y = ry;
  p.add(c);
  c.add(mesh(rbox(0.98, 0.05, 0.75, 0.01), m.steelTop, 0, 0.9, 0)); // top
  for (const dx of [-0.45, 0.45]) for (const dz of [-0.33, 0.33]) c.add(mesh(rbox(0.05, 0.88, 0.05, 0.008), m.bench, dx, 0.44, dz));
  c.add(mesh(rbox(0.96, 0.62, 0.02, 0.005), m.bench, 0, 0.52, -0.34)); // modesty / back panel
  c.add(mesh(rbox(0.94, 0.03, 0.68, 0.005), m.bench, 0, 0.2, 0)); // lower shelf
  // drawer unit
  c.add(mesh(rbox(0.38, 0.62, 0.66, 0.01), m.bench, 0.28, 0.53, 0));
  for (let i = 0; i < 4; i++) {
    c.add(mesh(new THREE.BoxGeometry(0.34, 0.006, 0.005), M.darkSteel, 0.28, 0.3 + i * 0.15, 0.333));
    c.add(mesh(rbox(0.12, 0.02, 0.02, 0.005), m.galv, 0.28, 0.36 + i * 0.15, 0.345));
  }
  if (k % 3 === 0) {
    // monitor + keyboard
    c.add(mesh(rbox(0.5, 0.32, 0.03, 0.01), M.polymer, -0.15, 1.18, -0.2, -0.1, 0, 0));
    c.add(mesh(new THREE.PlaneGeometry(0.46, 0.28), m.screen, -0.15, 1.18, -0.183, -0.1, 0, 0));
    c.add(mesh(rbox(0.06, 0.16, 0.05, 0.01), M.polymer, -0.15, 1.0, -0.24));
    c.add(mesh(rbox(0.4, 0.02, 0.14, 0.005), M.polymer, -0.15, 0.935, 0.08));
  } else if (k % 3 === 1) {
    // toolbox + vice
    c.add(mesh(rbox(0.42, 0.2, 0.22, 0.01), mats().red, -0.18, 1.02, -0.1));
    c.add(mesh(rbox(0.3, 0.03, 0.04, 0.005), M.darkSteel, -0.18, 1.14, -0.1));
    c.add(mesh(rbox(0.16, 0.12, 0.14, 0.01), mats().bench, 0.32, 0.99, 0.2));
  } else {
    // parts bins
    for (let i = 0; i < 3; i++) c.add(mesh(rbox(0.22, 0.12, 0.3, 0.01), i % 2 ? mats().pipeYellow : m.plastic, -0.3 + i * 0.25, 0.99, -0.1));
  }
}

/**
 * Cover for LOW tiles: jersey barriers outdoors, workbenches indoors along runs,
 * crates and pallets as single blocks.
 */
export function buildCover(g: Grid): THREE.Group {
  const group = new THREE.Group();
  const m = mats();
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (g.get(x, y) !== T.LOW) continue;
      let out = 0;
      let inn = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const t = g.get(x + dx, y + dy);
        if (t === T.OUT || t === T.PAD || t === T.WATER) out++;
        else if (t === T.FLOOR || t === T.VAULT || t === T.CATWALK) inn++;
      }
      const horiz = g.get(x - 1, y) === T.LOW || g.get(x + 1, y) === T.LOW;
      const vert = g.get(x, y - 1) === T.LOW || g.get(x, y + 1) === T.LOW;
      const run = horiz || vert;
      const ry = horiz ? 0 : Math.PI / 2;
      const h = hash2(x * 5 + 3, y * 9 + 1);
      const cx = x + 0.5;
      const cz = y + 0.5;
      if (out >= inn) {
        if (run || h < 0.4) {
          // jersey barrier with reflective stripes
          const b = new THREE.Mesh(jersey(), m.concrete);
          b.position.set(cx, 0, cz);
          b.rotation.y = ry;
          b.castShadow = b.receiveShadow = true;
          group.add(b);
          const a = new THREE.Group();
          a.position.set(cx, 0, cz);
          a.rotation.y = ry;
          group.add(a);
          for (const s of [-1, 1]) {
            a.add(mesh(new THREE.BoxGeometry(0.28, 0.08, 0.005), (x + y) % 2 ? m.stripeRed : m.reflector, -0.2, 0.68, s * 0.122, s * 0.05, 0, 0));
            a.add(mesh(new THREE.BoxGeometry(0.28, 0.08, 0.005), (x + y) % 2 ? m.reflector : m.stripeRed, 0.15, 0.68, s * 0.122, s * 0.05, 0, 0));
          }
          a.add(mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12, Math.PI), M.darkSteel, 0, LOW_H, 0, 0, Math.PI / 2, 0)); // lifting loop
        } else pallet(group, cx, cz, h * 0.3, h < 0.7 ? 'drums' : 'wrap');
      } else if (run && h < 0.6) workbench(group, cx, cz, ry + (hash2(x, y) < 0.5 ? 0 : Math.PI), Math.floor(h * 30));
      else if (h < 0.85) {
        crate(group, cx, cz, 0.92, (h - 0.5) * 0.3);
      } else pallet(group, cx, cz, h, 'boxes');
    }
  }
  flatten(group);
  return group;
}

// --- container hardware --------------------------------------------------------------------------------
/**
 * Doors, locking bars, corner castings and stencils for a container centered at
 * (cx, cz) with length `len` along local X, width `wid` and height `h`.
 */
export function containerDetail(p: THREE.Group, cx: number, cz: number, len: number, wid: number, h: number, alongX: boolean, seed: number, body: THREE.Material): void {
  const c = new THREE.Group();
  c.position.set(cx, 0, cz);
  c.rotation.y = alongX ? 0 : Math.PI / 2;
  p.add(c);
  const m = mats();
  // corner posts and castings
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    c.add(mesh(new THREE.BoxGeometry(0.12, h, 0.12), body, sx * (len / 2 - 0.06), h / 2, sz * (wid / 2 - 0.06)));
    for (const y of [0.06, h - 0.06]) c.add(mesh(rbox(0.16, 0.12, 0.16, 0.01), M.darkSteel, sx * (len / 2 - 0.07), y, sz * (wid / 2 - 0.07)));
  }
  // top and bottom rails along the long sides
  for (const sz of [-1, 1]) for (const y of [0.08, h - 0.08]) c.add(mesh(new THREE.BoxGeometry(len - 0.1, 0.14, 0.08), body, 0, y, sz * (wid / 2 - 0.02)));
  // door end (+X): two leaves, four vertical locking bars with cams and handles
  const dx = len / 2 + 0.01;
  c.add(mesh(new THREE.BoxGeometry(0.02, h - 0.3, 0.012), M.darkSteel, dx, h / 2, 0)); // leaf seam
  for (const z of [-0.85, -0.35, 0.35, 0.85].map((f) => (f * wid) / 2)) {
    c.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, h - 0.25, 8), m.galv, dx + 0.03, h / 2, z));
    for (const y of [0.18, h - 0.18]) c.add(mesh(rbox(0.06, 0.08, 0.08, 0.01), M.darkSteel, dx + 0.02, y, z));
    c.add(mesh(rbox(0.04, 0.03, 0.22, 0.006), m.galv, dx + 0.05, h * 0.45, z + 0.09)); // handle
  }
  c.add(mesh(new THREE.PlaneGeometry(0.5, 0.34), stencilMat('MAX 30480 KG','rgba(235,235,235,0.8)'), dx + 0.012, h * 0.78, wid * 0.22, 0, Math.PI / 2, 0));
  // stencils on both long sides
  const lines = ['ORBITA FREIGHT', 'KESTRA LINES', 'NOVA BULK', 'HALCYON SEA'];
  const name = lines[Math.floor(seed * lines.length)];
  const code = 'OBFU ' + String(Math.floor(seed * 899999 + 100000)) + ' 2';
  for (const sz of [-1, 1]) {
    const big = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(len * 0.6, 3.6), 0.5), stencilMat(name, 'rgba(236,236,236,0.82)'));
    big.position.set(-len * 0.08, h * 0.6, sz * (wid / 2 + 0.012));
    big.rotation.y = sz > 0 ? 0 : Math.PI;
    c.add(big);
    const small = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.2), stencilMat(code, 'rgba(236,236,236,0.75)'));
    small.position.set(len * 0.32 * sz, h - 0.35, sz * (wid / 2 + 0.012));
    small.rotation.y = sz > 0 ? 0 : Math.PI;
    c.add(small);
  }
  // roof: transverse corrugations read from the top-down camera
  for (let x = -len / 2 + 0.3; x < len / 2 - 0.2; x += 0.28) c.add(mesh(new THREE.BoxGeometry(0.1, 0.025, wid - 0.16), body, x, h + 0.012, 0));
}

/** Merge static meshes and drop shadow casting on tiny pieces. */
function flatten(group: THREE.Group): void {
  // bake anchors into the group so everything with the same material merges together
  group.updateMatrixWorld(true);
  const keep: THREE.Mesh[] = [];
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) keep.push(o as THREE.Mesh);
  });
  for (const m of keep) {
    m.updateWorldMatrix(true, false);
    const mat = m.matrixWorld.clone();
    // group itself sits at the identity in its parent at build time
    m.removeFromParent();
    mat.decompose(m.position, m.quaternion, m.scale);
    group.add(m);
  }
  for (const c of [...group.children]) if (!(c as THREE.Mesh).isMesh) group.remove(c);
  mergeStatic(group);
}

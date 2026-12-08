// Flat floor decals: oil stains, cracks, tyre marks, scuffs, drain grates, manhole covers,
// painted arrows, wet patches and painted lane lines along interior walls.
// Everything lies flat on walkable tiles (a few millimetres above the floor) so nothing reads
// as an obstacle, and all decals are merged into two meshes (dry + wet) sharing one atlas.
// Placement is a pure function of the tile coordinates, so the look is stable between runs.
import * as THREE from 'three';
import { T } from '../../core/map';

interface Grid {
  w: number;
  h: number;
  get(x: number, y: number): number;
}

const CELLS = 4; // the atlas is CELLS x CELLS
const PX = 128; // pixels per atlas cell
const D = { OIL_A: 0, OIL_B: 1, CRACK_A: 2, CRACK_B: 3, TYRE: 4, DRAIN: 5, MANHOLE: 6, ARROW: 7, WET: 8, LANE: 9, SCUFF: 10 } as const;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x: number, y: number, k: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k, 974634581)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

let atlasCache: THREE.CanvasTexture | null = null;

/** 512x512 decal atlas, drawn once with a fixed seed. */
function atlas(): THREE.CanvasTexture {
  if (atlasCache) return atlasCache;
  const cv = document.createElement('canvas');
  cv.width = cv.height = PX * CELLS;
  const c = cv.getContext('2d')!;
  const r = rng(7331);
  const cell = (i: number, draw: () => void) => {
    c.save();
    c.translate((i % CELLS) * PX, Math.floor(i / CELLS) * PX);
    c.beginPath();
    c.rect(5, 5, PX - 10, PX - 10);
    c.clip();
    draw();
    c.restore();
  };
  const wear = (n: number, a: number, size: number) => {
    c.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < n; k++) {
      c.fillStyle = `rgba(0,0,0,${a * (0.4 + r() * 0.6)})`;
      c.beginPath();
      c.arc(r() * PX, r() * PX, 0.6 + r() * size, 0, Math.PI * 2);
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
  };

  // oil stains: overlapping soft brown blobs (a stain, never a hole) with a faint sheen ring
  for (const i of [D.OIL_A, D.OIL_B]) {
    cell(i, () => {
      for (let k = 0; k < 16; k++) {
        const x = 64 + (r() - 0.5) * 60;
        const y = 64 + (r() - 0.5) * 60;
        const rad = 8 + r() * 26;
        const gr = c.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, `rgba(38,30,22,${0.12 + r() * 0.12})`);
        gr.addColorStop(1, 'rgba(38,30,22,0)');
        c.fillStyle = gr;
        c.fillRect(0, 0, PX, PX);
      }
      c.strokeStyle = 'rgba(96,78,128,0.10)';
      c.lineWidth = 3;
      c.beginPath();
      c.ellipse(64, 64, 26 + r() * 10, 18 + r() * 8, r() * 3, 0, Math.PI * 2);
      c.stroke();
    });
  }

  // hairline cracks: a dark core in a faint shadowed edge. A light lip read as a bright line
  // on the dark night floor, so the edge is darkened instead
  for (const i of [D.CRACK_A, D.CRACK_B]) {
    cell(i, () => {
      const paths: [number, number][][] = [];
      const walk = (x: number, y: number, a: number, n: number) => {
        const pts: [number, number][] = [[x, y]];
        for (let k = 0; k < n; k++) {
          a += (r() - 0.5) * 0.9;
          x += Math.cos(a) * 7;
          y += Math.sin(a) * 7;
          pts.push([x, y]);
          if (r() < 0.14 && paths.length < 5) paths.push(walk(x, y, a + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), 3 + Math.floor(r() * 5)));
        }
        return pts;
      };
      paths.push(walk(10, 40 + r() * 48, (r() - 0.5) * 0.6, 16));
      for (const [col, w, o] of [['rgba(20,20,24,0.16)', 3.2, 0.5], ['rgba(14,14,18,0.72)', 1.5, 0]] as const) {
        c.strokeStyle = col;
        c.lineWidth = w;
        for (const p of paths) {
          c.beginPath();
          p.forEach(([x, y], k) => (k ? c.lineTo(x + o, y + o) : c.moveTo(x + o, y + o)));
          c.stroke();
        }
      }
    });
  }

  // tyre marks: two curved treads
  cell(D.TYRE, () => {
    for (const off of [-17, 17]) {
      c.lineWidth = 12;
      c.strokeStyle = 'rgba(16,16,16,0.11)';
      c.beginPath();
      c.moveTo(6, 96 + off);
      c.quadraticCurveTo(64, 70 + off, 122, 30 + off);
      c.stroke();
      c.setLineDash([3, 4]);
      c.strokeStyle = 'rgba(16,16,16,0.09)';
      c.stroke();
      c.setLineDash([]);
    }
    wear(60, 0.6, 3);
  });

  // drain grate: steel frame with slots (mid grey, not black) and a rust bloom
  cell(D.DRAIN, () => {
    c.fillStyle = 'rgba(20,20,22,0.45)';
    c.fillRect(18, 18, 92, 92);
    c.fillStyle = '#767b83';
    c.fillRect(21, 21, 86, 86);
    c.fillStyle = '#4a4e55';
    for (let k = 0; k < 7; k++) c.fillRect(29 + k * 11, 30, 6, 68);
    c.fillStyle = 'rgba(255,255,255,0.18)';
    for (let k = 0; k < 7; k++) c.fillRect(29 + k * 11 - 2, 30, 2, 68);
    const gr = c.createRadialGradient(70, 76, 4, 70, 76, 40);
    gr.addColorStop(0, 'rgba(130,72,30,0.35)');
    gr.addColorStop(1, 'rgba(130,72,30,0)');
    c.fillStyle = gr;
    c.fillRect(0, 0, PX, PX);
  });

  // manhole cover: cast iron disc with a raised chequer pattern
  cell(D.MANHOLE, () => {
    c.fillStyle = 'rgba(18,18,20,0.5)';
    c.beginPath();
    c.arc(64, 64, 57, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#5d6066';
    c.beginPath();
    c.arc(64, 64, 54, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#878a90';
    c.lineWidth = 4;
    c.stroke();
    for (let gy = -5; gy <= 5; gy++) {
      for (let gx = -5; gx <= 5; gx++) {
        const x = 64 + gx * 8;
        const y = 64 + gy * 8;
        if ((x - 64) ** 2 + (y - 64) ** 2 > 42 * 42) continue;
        c.fillStyle = '#74787e';
        if ((gx + gy) & 1) c.fillRect(x - 3, y - 1, 6, 2.5);
        else c.fillRect(x - 1, y - 3, 2.5, 6);
      }
    }
    c.fillStyle = '#2e3034';
    for (const s of [-1, 1]) c.fillRect(64 + s * 30 - 4, 62, 8, 3);
    wear(40, 0.25, 2);
  });

  // painted direction arrow, worn
  cell(D.ARROW, () => {
    c.fillStyle = 'rgba(232,234,238,0.85)';
    c.beginPath();
    c.moveTo(54, 116);
    c.lineTo(74, 116);
    c.lineTo(74, 52);
    c.lineTo(94, 52);
    c.lineTo(64, 12);
    c.lineTo(34, 52);
    c.lineTo(54, 52);
    c.closePath();
    c.fill();
    wear(260, 0.9, 2.5);
  });

  // wet patch: soft irregular alpha, darkened and made glossy by the wet material
  cell(D.WET, () => {
    for (let k = 0; k < 12; k++) {
      const x = 64 + (r() - 0.5) * 56;
      const y = 64 + (r() - 0.5) * 40;
      const rad = 14 + r() * 28;
      const gr = c.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.32)');
      gr.addColorStop(0.7, 'rgba(255,255,255,0.18)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, PX, PX);
    }
  });

  // lane paint: white base (tinted per vertex), worn edges and specks
  cell(D.LANE, () => {
    c.fillStyle = 'rgba(245,245,245,0.92)';
    c.fillRect(0, 0, PX, PX);
    wear(420, 0.9, 1.8);
  });

  // scuffs: short faint rubber streaks
  cell(D.SCUFF, () => {
    c.lineCap = 'round';
    for (let k = 0; k < 26; k++) {
      const x = 14 + r() * 100;
      const y = 14 + r() * 100;
      const a = r() * 0.8 - 0.4;
      const l = 8 + r() * 26;
      c.strokeStyle = `rgba(18,18,18,${0.1 + r() * 0.14})`;
      c.lineWidth = 1 + r() * 2.5;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + l * 0.5, y + (r() - 0.5) * 8, x + Math.cos(a) * l, y + Math.sin(a) * l);
      c.stroke();
    }
  });

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  atlasCache = t;
  return t;
}

class Quads {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  /** A flat quad of w x d metres centred on (cx, cz), rotated by rot around +Y, showing atlas cell id. */
  add(cx: number, cz: number, w: number, d: number, rot: number, id: number, y: number, rgb: [number, number, number]): void {
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    const cc = id % CELLS;
    const rr = Math.floor(id / CELLS);
    const S = PX * CELLS;
    const u0 = (cc * PX + 6) / S;
    const u1 = ((cc + 1) * PX - 6) / S;
    const vt = 1 - (rr * PX + 6) / S;
    const vb = 1 - ((rr + 1) * PX - 6) / S;
    const corners: [number, number, number, number][] = [
      [-w / 2, -d / 2, u0, vt],
      [-w / 2, d / 2, u0, vb],
      [w / 2, d / 2, u1, vb],
      [w / 2, -d / 2, u1, vt],
    ];
    const base = this.pos.length / 3;
    for (const [lx, lz, u, v] of corners) {
      this.pos.push(cx + lx * cs - lz * sn, y, cz + lx * sn + lz * cs);
      this.nrm.push(0, 1, 0);
      this.uv.push(u, v);
      this.col.push(rgb[0], rgb[1], rgb[2]);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.renderOrder = 1;
    return m;
  }
}

const isWallish = (t: number) => t === T.WALL || t === T.WEAK || t === T.GLASS;

/** Build the merged floor decal layer for a level grid. */
export function buildFloorDecals(g: Grid): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'floorDecals';
  const tex = atlas();
  const dry = new Quads();
  const wet = new Quads();
  const k0 = g.w * 131 + g.h * 7;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < g.w && y < g.h;
  const at = (x: number, y: number) => (inside(x, y) ? g.get(x, y) : T.WALL);
  // a decal may spill over its tile, so only use tiles whose whole 3x3 block is ground-level floor
  // (spill under walls/containers is hidden; spill over water would float)
  const safe = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = at(x + dx, y + dy);
        if (!inside(x + dx, y + dy) || t === T.WATER || t === T.CATWALK || t === T.PAD) return false;
      }
    }
    return true;
  };
  const open3 = (x: number, y: number, tile: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy) !== tile) return false;
    return true;
  };
  let layer = 0;
  const lift = () => 0.004 + (layer++ % 7) * 0.0006;
  const grey = (v: number): [number, number, number] => [v, v, v];

  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const t = at(x, y);
      if (t !== T.FLOOR && t !== T.OUT) continue;
      const indoor = t === T.FLOOR;

      // painted lane line 0.3 m off every interior wall, trimmed at inner corners
      if (indoor) {
        const hw = 0.035;
        const off = 0.3;
        const yellow: [number, number, number] = [0.95, 0.7, 0.16];
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
          if (!isWallish(at(x + dx, y + dy))) continue;
          if (dy !== 0) {
            const a = x + (isWallish(at(x - 1, y)) ? off - hw : 0);
            const b = x + 1 - (isWallish(at(x + 1, y)) ? off - hw : 0);
            const z = dy < 0 ? y + off : y + 1 - off;
            dry.add((a + b) / 2, z, b - a, hw * 2, 0, D.LANE, 0.005, yellow);
          } else {
            const a = y + (isWallish(at(x, y - 1)) ? off - hw : 0);
            const b = y + 1 - (isWallish(at(x, y + 1)) ? off - hw : 0);
            const xx = dx < 0 ? x + off : x + 1 - off;
            dry.add(xx, (a + b) / 2, hw * 2, b - a, 0, D.LANE, 0.005, yellow);
          }
        }
      }

      if (!safe(x, y)) continue;
      const h = hash(x, y, k0);
      const h2 = hash(x, y, k0 + 1);
      const h3 = hash(x, y, k0 + 2);
      const rot = h2 * Math.PI * 2;
      const cx = x + 0.5 + (h3 - 0.5) * 0.4;
      const cz = y + 0.5 + (h2 - 0.5) * 0.4;
      if (indoor) {
        if (h < 0.06) dry.add(cx, cz, 0.8 + h3 * 0.7, 0.8 + h2 * 0.6, rot, h3 < 0.5 ? D.OIL_A : D.OIL_B, lift(), grey(1));
        else if (h < 0.11) dry.add(cx, cz, 1.1 + h3 * 0.4, 1.1 + h3 * 0.4, rot, h2 < 0.5 ? D.CRACK_A : D.CRACK_B, lift(), grey(1));
        else if (h < 0.17) dry.add(cx, cz, 1.2, 1.2, rot, D.SCUFF, lift(), grey(1));
        else if (h < 0.185 && open3(x, y, T.FLOOR)) dry.add(x + 0.5, y + 0.5, 0.62, 0.62, Math.floor(h3 * 4) * (Math.PI / 2), D.DRAIN, lift(), grey(0.95));
        else if (h < 0.2) wet.add(cx, cz, 1 + h3 * 0.6, 0.8 + h2 * 0.5, rot, D.WET, lift(), [0.035, 0.038, 0.045]);
      } else {
        if (h < 0.07) dry.add(cx, cz, 0.9 + h3 * 0.8, 0.9 + h2 * 0.7, rot, h3 < 0.5 ? D.OIL_A : D.OIL_B, lift(), grey(1));
        else if (h < 0.14) dry.add(cx, cz, 1.2 + h3 * 0.5, 1.2 + h3 * 0.5, rot, h2 < 0.5 ? D.CRACK_A : D.CRACK_B, lift(), grey(1));
        else if (h < 0.2) dry.add(cx, cz, 1.8, 1.8, rot, D.TYRE, lift(), grey(1));
        else if (h < 0.215 && open3(x, y, T.OUT)) dry.add(x + 0.5, y + 0.5, 0.95, 0.95, rot, D.MANHOLE, lift(), grey(1));
        else if (h < 0.29) wet.add(cx, cz, 1.2 + h3 * 0.9, 0.9 + h2 * 0.7, rot, D.WET, lift(), [0.03, 0.033, 0.04]);
        else if (h < 0.3 && open3(x, y, T.OUT)) dry.add(x + 0.5, y + 0.5, 0.7, 1.3, Math.floor(h3 * 4) * (Math.PI / 2), D.ARROW, lift(), grey(0.95));
      }
    }
  }

  const dryM = dry.mesh(
    new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.8, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  // decals lie on the floor: draw them first among the transparent objects, or a level-wide
  // mesh sorted by its centre could paint over holograms and glass standing in front of it
  if (dryM) {
    dryM.renderOrder = -2;
    grp.add(dryM);
  }
  // wet ground is darker than dry (the water film kills the diffuse bounce) and glossy: a
  // near-black, non-metallic film that only shows reflected lamps and the neon environment.
  // A light tint here would read as glowing white blobs on the floor
  const wetM = wet.mesh(
    new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.08, metalness: 0, envMapIntensity: 1.2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  if (wetM) {
    wetM.renderOrder = -1;
    grp.add(wetM);
  }
  return grp;
}

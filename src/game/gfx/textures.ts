// Procedural PBR textures generated on canvases at startup: albedo, roughness and
// normal maps for concrete, wet asphalt, metal, corrugated steel, walls and wood.
// Everything is deterministic (seeded), so the world looks the same on every run.
import * as THREE from 'three';

export interface PbrSet {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap: THREE.Texture;
}

class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    // xorshift32
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
}

/** Tileable value noise with octaves, values 0..1. */
function noiseField(size: number, seed: number, cells: number, octaves = 4): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    const r = new Rng(seed + o * 101);
    const grid = new Float32Array(n * n);
    for (let i = 0; i < grid.length; i++) grid[i] = r.next();
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * n;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * n;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const a = grid[(y0 % n) * n + (x0 % n)];
        const b = grid[(y0 % n) * n + ((x0 + 1) % n)];
        const c = grid[((y0 + 1) % n) * n + (x0 % n)];
        const d = grid[((y0 + 1) % n) * n + ((x0 + 1) % n)];
        out[y * size + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Normal map from a height field (Sobel). */
function normalFromHeight(h: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const [c, ctx] = canvas(size);
  const img = ctx.createImageData(size, size);
  const H = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) * strength;
      const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function grayCanvas(v: Float32Array, size: number): HTMLCanvasElement {
  const [c, ctx] = canvas(size);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < v.length; i++) {
    const g = Math.max(0, Math.min(255, v[i] * 255));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = g;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function colorCanvas(size: number, fn: (i: number, x: number, y: number) => [number, number, number]): HTMLCanvasElement {
  const [c, ctx] = canvas(size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const [r, g, b] = fn(i, x, y);
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = g;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const cache = new Map<string, PbrSet>();

function make(key: string, size: number, build: () => { albedo: HTMLCanvasElement; rough: HTMLCanvasElement; height: Float32Array; nStrength: number }): PbrSet {
  const hit = cache.get(key);
  if (hit) return hit;
  const b = build();
  const set = {
    map: toTexture(b.albedo, true),
    roughnessMap: toTexture(b.rough, false),
    normalMap: toTexture(normalFromHeight(b.height, size, b.nStrength), false),
  };
  cache.set(key, set);
  return set;
}

/**
 * Indoor concrete floor: 2 × 2 m slabs with seams, stains, wear and damp patches.
 * One texture covers 4 × 4 m.
 */
export function concrete(): PbrSet {
  const S = 512;
  return make('concrete', S, () => {
    const n = noiseField(S, 11, 8, 5);
    const m = noiseField(S, 23, 3, 3);
    const damp = noiseField(S, 37, 2, 3);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i, x, y) => {
      const seam = x % (S / 2) < 2 || y % (S / 2) < 2;
      const wet = Math.max(0, (damp[i] - 0.55) * 4);
      let v = 0.34 + (n[i] - 0.5) * 0.22 + (m[i] - 0.5) * 0.18;
      if (seam) v *= 0.45;
      v *= 1 - Math.min(0.45, wet * 0.5);
      height[i] = seam ? 0 : 0.5 + n[i] * 0.3;
      rough[i] = seam ? 0.95 : Math.max(0.18, 0.86 - wet * 0.7 - (n[i] - 0.5) * 0.15);
      return [v * 0.86 * 255, v * 0.9 * 255, v * 255];
    });
    const ctx = albedo.getContext('2d')!;
    const r = new Rng(5);
    // oil stains and tyre marks
    for (let i = 0; i < 7; i++) {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, 'rgba(10,10,14,0.5)');
      g.addColorStop(1, 'rgba(10,10,14,0)');
      ctx.save();
      ctx.translate(r.range(0, S), r.range(0, S));
      ctx.scale(r.range(15, 60), r.range(10, 40));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // hairline cracks
    ctx.strokeStyle = 'rgba(15,17,22,0.55)';
    for (let i = 0; i < 5; i++) {
      ctx.lineWidth = r.range(0.6, 1.4);
      ctx.beginPath();
      let x = r.range(0, S);
      let y = r.range(0, S);
      ctx.moveTo(x, y);
      for (let k = 0; k < 12; k++) {
        x += r.range(-14, 14);
        y += r.range(-14, 14);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 2.2 };
  });
}

/** Wet asphalt with puddles (mirror-like roughness) and painted grain. One texture = 6 × 6 m. */
export function asphalt(): PbrSet {
  const S = 512;
  return make('asphalt', S, () => {
    const grain = noiseField(S, 3, 96, 2);
    const big = noiseField(S, 7, 3, 4);
    const pud = noiseField(S, 13, 4, 4);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i) => {
      const puddle = pud[i] > 0.62 ? Math.min(1, (pud[i] - 0.62) * 8) : 0;
      let v = 0.22 + (grain[i] - 0.5) * 0.06 + (big[i] - 0.5) * 0.08;
      v *= 1 - puddle * 0.15;
      height[i] = puddle > 0 ? 0.3 : 0.4 + grain[i] * 0.12;
      rough[i] = puddle > 0 ? 0.05 + (1 - puddle) * 0.45 : 0.62 + (grain[i] - 0.5) * 0.12 - (big[i] - 0.5) * 0.2;
      return [v * 0.85 * 255, v * 0.9 * 255, v * 1.0 * 255];
    });
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 1.2 };
  });
}

/** Diamond tread steel plate (vault floor). One texture = 2 × 2 m. */
export function treadPlate(): PbrSet {
  const S = 256;
  return make('tread', S, () => {
    const n = noiseField(S, 41, 6, 4);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i, x, y) => {
      const cx = (x % 32) - 16;
      const cy = (y % 32) - 16;
      const rot = (cx + cy) * 0.7;
      const rot2 = (cx - cy) * 0.7;
      const bump = (x / 32 + y / 32) % 2 < 1 ? Math.abs(rot) < 3 && Math.abs(rot2) < 10 : Math.abs(rot2) < 3 && Math.abs(rot) < 10;
      height[i] = bump ? 1 : 0.2;
      rough[i] = 0.35 + n[i] * 0.3 + (bump ? -0.1 : 0);
      const v = 0.42 + (n[i] - 0.5) * 0.2 + (bump ? 0.1 : 0);
      return [v * 0.95 * 255, v * 0.97 * 255, v * 255];
    });
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 4 };
  });
}

/** Steel grating for catwalks. */
export function grating(): PbrSet {
  const S = 256;
  return make('grating', S, () => {
    const n = noiseField(S, 51, 4, 3);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i, x, y) => {
      // galvanized bearing bars and cross rods over a visible deck below, so the walkway
      // reads as solid footing rather than a black void
      const bar = x % 16 < 5 || y % 32 < 4;
      const frame = x % 128 < 3 || y % 128 < 3;
      height[i] = frame ? 1 : bar ? 0.8 : 0;
      rough[i] = bar || frame ? 0.5 : 0.95;
      const v = frame ? 0.5 + n[i] * 0.1 : bar ? 0.62 + n[i] * 0.16 : 0.24 + n[i] * 0.08;
      return [v * 0.92 * 255, v * 0.96 * 255, v * 255];
    });
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 5 };
  });
}

/** Cracked plasterboard with yellow-black hazard tape: the breachable weak wall. */
export function weakWall(): PbrSet {
  const S = 256;
  return make('weak', S, () => {
    const n = noiseField(S, 71, 8, 4);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i, x, y) => {
      const tape = y > S * 0.42 && y < S * 0.55;
      const stripe = Math.floor((x + y) / 18) % 2 === 0;
      height[i] = n[i] * 0.6;
      rough[i] = tape ? 0.5 : 0.85;
      if (tape) return stripe ? [235, 180, 30] : [20, 20, 22];
      const v = 0.5 + (n[i] - 0.5) * 0.15;
      return [v * 0.95 * 255, v * 0.92 * 255, v * 0.85 * 255];
    });
    const ctx = albedo.getContext('2d')!;
    const r = new Rng(9);
    ctx.strokeStyle = 'rgba(30,25,20,0.8)';
    for (let i = 0; i < 6; i++) {
      ctx.lineWidth = r.range(1, 2.4);
      ctx.beginPath();
      let x = S / 2 + r.range(-30, 30);
      let y = S / 2 + r.range(-30, 30);
      ctx.moveTo(x, y);
      for (let k = 0; k < 8; k++) {
        x += r.range(-22, 22);
        y += r.range(-22, 22);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 2 };
  });
}

/** Corrugated, scratched and rusty container steel (tinted by the material color). */
export function corrugated(): PbrSet {
  const S = 256;
  return make('corr', S, () => {
    const n = noiseField(S, 81, 6, 5);
    const rust = noiseField(S, 83, 4, 4);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i, x) => {
      const ridge = 0.5 + 0.5 * Math.sin((x / S) * Math.PI * 2 * 12);
      const r = Math.max(0, (rust[i] - 0.62) * 4);
      height[i] = ridge;
      rough[i] = 0.55 + r * 0.35 + (n[i] - 0.5) * 0.2;
      const v = 0.78 + (n[i] - 0.5) * 0.2 - ridge * 0.12;
      return [(v * (1 - r) + r * 0.45) * 255, (v * (1 - r) + r * 0.22) * 255, (v * (1 - r) + r * 0.1) * 255];
    });
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 3 };
  });
}

/** Worn wooden crate planks. */
export function wood(): PbrSet {
  const S = 256;
  return make('wood', S, () => {
    const n = noiseField(S, 91, 4, 5);
    const fib = noiseField(S, 93, 32, 2);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i, x, y) => {
      const plank = y % 64 < 3;
      const v = 0.45 + (n[i] - 0.5) * 0.3 + (fib[(y * S + ((x * 7) % S))] - 0.5) * 0.15;
      height[i] = plank ? 0 : 0.6 + n[i] * 0.2;
      rough[i] = 0.85;
      const k = plank ? 0.4 : 1;
      return [v * 0.62 * k * 255, v * 0.45 * k * 255, v * 0.3 * k * 255];
    });
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 2.5 };
  });
}

/** A transparent decal texture with painted text (floor stencils, signs). */
export function textDecal(text: string, opts: { color?: string; font?: string; w?: number; h?: number; worn?: boolean } = {}): THREE.Texture {
  const w = opts.w ?? 1024;
  const h = opts.h ?? 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = opts.color ?? 'rgba(214,170,40,0.85)';
  ctx.font = opts.font ?? `700 ${Math.round(h * 0.78)}px "Chakra Petch", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + h * 0.04);
  if (opts.worn !== false) {
    // scuff the paint
    ctx.globalCompositeOperation = 'destination-out';
    const r = new Rng(text.length * 77 + w);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(0,0,0,${r.range(0.2, 0.9)})`;
      ctx.fillRect(r.range(0, w), r.range(0, h), r.range(1, 6), r.range(1, 3));
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Hazard stripes (yellow / black) for floor markings. */
export function hazardStripes(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  for (let x = -64; x < 320; x += 32) {
    ctx.fillStyle = 'rgba(220,170,30,0.85)';
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 16, 64);
    ctx.lineTo(x + 48, 0);
    ctx.lineTo(x + 32, 0);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Soft round sprite (smoke, glow, splashes). */
export function softDot(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)'): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Puffy smoke sprite with noise. */
export function smokePuff(): THREE.Texture {
  const S = 128;
  const n = noiseField(S, 101, 4, 4);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x - S / 2, y - S / 2) / (S / 2);
      const a = Math.max(0, 1 - d) * (0.4 + n[y * S + x] * 0.8);
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 200;
      img.data[i + 3] = Math.min(255, a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// --- tall wall textures: 1 m wide × 2.7 m high (UV u = metres along the wall, v = 0..1 up the wall) ---
const WALL_PX_W = 256;
const WALL_PX_H = 704;

function tallSet(key: string, build: (S: { w: number; h: number }) => { albedo: HTMLCanvasElement; rough: Float32Array; height: Float32Array; nStrength: number }): PbrSet {
  const hit = cache.get(key);
  if (hit) return hit;
  const w = WALL_PX_W;
  const h = WALL_PX_H;
  const b = build({ w, h });
  const rough = document.createElement('canvas');
  rough.width = w;
  rough.height = h;
  const rc = rough.getContext('2d')!;
  const rimg = rc.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const g = Math.max(0, Math.min(255, b.rough[i] * 255));
    rimg.data[i * 4] = rimg.data[i * 4 + 1] = rimg.data[i * 4 + 2] = g;
    rimg.data[i * 4 + 3] = 255;
  }
  rc.putImageData(rimg, 0, 0);
  // normal map from the height field
  const nc = document.createElement('canvas');
  nc.width = w;
  nc.height = h;
  const nctx = nc.getContext('2d')!;
  const nimg = nctx.createImageData(w, h);
  const H = (x: number, y: number) => b.height[Math.max(0, Math.min(h - 1, y)) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * b.nStrength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * b.nStrength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      nimg.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
      nimg.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      nimg.data[i + 2] = (1 / l) * 255;
      nimg.data[i + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);
  const mk = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    t.flipY = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const set = { map: mk(b.albedo, true), roughnessMap: mk(rough, false), normalMap: mk(nc, false) };
  cache.set(key, set);
  return set;
}

/**
 * Interior wall: painted concrete blocks (40 × 20 cm), dark lower band up to 1.1 m,
 * a yellow safety stripe, light upper paint, grime and water streaks near the floor.
 * Canvas y = 0 is the top of the wall.
 */
export function interiorWall(): PbrSet {
  return tallSet('wallIn', ({ w, h }) => {
    const n = noiseField(256, 211, 8, 5);
    const streak = noiseField(256, 223, 24, 2);
    const ppm = h / 2.7; // pixels per metre
    const height = new Float32Array(w * h);
    const rough = new Float32Array(w * h);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const bw = 0.4 * ppm;
    const bh = 0.2 * ppm;
    for (let y = 0; y < h; y++) {
      const hm = (h - y) / ppm; // metres above the floor
      const row = Math.floor(y / bh);
      const off = row % 2 ? bw / 2 : 0;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const nv = n[(y % 256) * 256 + x];
        const mortar = (x + off) % bw < 2.2 || y % bh < 2.2;
        let r: number, g: number, b: number;
        if (hm < 1.1) [r, g, b] = [52, 62, 78]; // dark lower band
        else if (hm < 1.18) [r, g, b] = [214, 168, 34]; // safety stripe
        else [r, g, b] = [150, 158, 168]; // light upper paint
        const v = 0.86 + (nv - 0.5) * 0.22;
        // grime toward the floor, water streaks from the top
        const grime = Math.max(0, 1 - hm / 0.6) * 0.45 + Math.max(0, (streak[(y % 256) * 256 + x] - 0.62)) * 0.9 * (hm > 1.2 ? 1 : 0.4);
        const k = v * (1 - grime) * (mortar ? 0.72 : 1);
        img.data[i * 4] = r * k;
        img.data[i * 4 + 1] = g * k;
        img.data[i * 4 + 2] = b * k;
        img.data[i * 4 + 3] = 255;
        height[i] = mortar ? 0 : 0.6 + nv * 0.25;
        rough[i] = mortar ? 0.95 : hm < 1.18 ? 0.45 : 0.7 - grime * 0.2;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { albedo: c, rough, height, nStrength: 2.2 };
  });
}

/**
 * Exterior wall: vertical corrugated steel siding over a 40 cm concrete plinth,
 * with rust runs and dirt splashed up from the ground.
 */
export function exteriorWall(): PbrSet {
  return tallSet('wallOut', ({ w, h }) => {
    const n = noiseField(256, 241, 6, 5);
    const rust = noiseField(256, 251, 5, 4);
    const ppm = h / 2.7;
    const height = new Float32Array(w * h);
    const rough = new Float32Array(w * h);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const hm = (h - y) / ppm;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const nv = n[(y % 256) * 256 + x];
        let r: number, g: number, b: number, hh: number, ro: number;
        if (hm < 0.4) {
          const v = 0.42 + (nv - 0.5) * 0.25;
          [r, g, b] = [150 * v, 152 * v, 156 * v];
          hh = nv * 0.5;
          ro = 0.9;
        } else {
          const ridge = 0.5 + 0.5 * Math.sin((x / w) * Math.PI * 2 * 6);
          const rr = Math.max(0, (rust[(y % 256) * 256 + x] - 0.6) * 3) * Math.min(1, (2.7 - hm) * 0.8 + 0.3);
          const v = (0.62 + ridge * 0.16 + (nv - 0.5) * 0.12) * (1 - Math.max(0, 1 - (hm - 0.4) / 0.5) * 0.35);
          r = (88 * (1 - rr) + 120 * rr) * v * 1.6;
          g = (104 * (1 - rr) + 62 * rr) * v * 1.6;
          b = (118 * (1 - rr) + 34 * rr) * v * 1.6;
          hh = ridge;
          ro = 0.42 + rr * 0.4 + (nv - 0.5) * 0.1;
        }
        img.data[i * 4] = r;
        img.data[i * 4 + 1] = g;
        img.data[i * 4 + 2] = b;
        img.data[i * 4 + 3] = 255;
        height[i] = hh;
        rough[i] = ro;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { albedo: c, rough, height, nStrength: 3 };
  });
}

/** Woven fabric (ripstop) for uniforms: albedo-neutral, used as roughness + normal detail. */
export function fabric(): PbrSet {
  const S = 128;
  return make('fabric', S, () => {
    const n = noiseField(S, 301, 16, 3);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i, x, y) => {
      const weave = (Math.sin(x * 1.6) * Math.sin(y * 1.6) + 1) / 2;
      const grid = x % 16 === 0 || y % 16 === 0 ? 0.85 : 1; // ripstop grid
      height[i] = weave * 0.6 + n[i] * 0.4;
      rough[i] = 0.82 + (n[i] - 0.5) * 0.1;
      const v = (0.86 + weave * 0.1 + (n[i] - 0.5) * 0.12) * grid;
      return [v * 255, v * 255, v * 255];
    });
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 1.6 };
  });
}

/** Painted steel with scratches and edge wear (tinted by material color). */
export function paintedMetal(): PbrSet {
  const S = 256;
  return make('paintedMetal', S, () => {
    const n = noiseField(S, 311, 6, 5);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    const albedo = colorCanvas(S, (i) => {
      const chip = n[i] > 0.72 ? 1 : 0;
      height[i] = chip ? 0 : 0.5;
      rough[i] = chip ? 0.35 : 0.55 + (n[i] - 0.5) * 0.2;
      const v = chip ? 0.45 : 0.9 + (n[i] - 0.5) * 0.15;
      return [v * 255, v * 255, v * 255];
    });
    const ctx = albedo.getContext('2d')!;
    const r = new Rng(17);
    ctx.strokeStyle = 'rgba(40,40,44,0.5)';
    for (let i = 0; i < 40; i++) {
      ctx.lineWidth = r.range(0.4, 1);
      ctx.beginPath();
      const x = r.range(0, S);
      const y = r.range(0, S);
      ctx.moveTo(x, y);
      ctx.lineTo(x + r.range(-30, 30), y + r.range(-8, 8));
      ctx.stroke();
    }
    return { albedo, rough: grayCanvas(rough, S), height, nStrength: 1.5 };
  });
}

/** A small sign plate texture (white text on a colored plate). */
export function signPlate(text: string, bg: string, fg = '#f2f2f2', w = 256, h = 96): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = fg;
  ctx.font = `700 ${Math.round(h * 0.34)}px "Chakra Petch", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = text.split('\n');
  lines.forEach((l, i) => ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * h * 0.36));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Camouflage palettes (base color first). */
export const CAMO: Record<string, string[]> = {
  olive: ['#5f6843', '#4a5233', '#717050', '#383d29'], // olive drab woodland
  mtp: ['#988d68', '#5f6c3c', '#7f8a55', '#735a3a', '#bdb38c', '#3f3223'], // multi-terrain: tan, greens, browns, cream, dark branches
  urban: ['#4b5059', '#3c4048', '#5d626b', '#2b2e34'],
  woodland: ['#5b5a3d', '#3e4a2c', '#6b5737', '#26281e'],
  forest: ['#56603e', '#3a4429', '#6e7650', '#7b7356', '#22271a'], // green woodland
};

const camoCache = new Map<string, THREE.Texture>();
/** Tileable camouflage albedo: layered soft blobs over the base color. */
export function camo(name: string): THREE.Texture {
  const hit = camoCache.get(name);
  if (hit) return hit;
  const cols = CAMO[name] ?? CAMO.olive;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = cols[0];
  g.fillRect(0, 0, S, S);
  const r = new Rng(9001 + name.length * 31 + name.charCodeAt(0));
  for (let layer = 1; layer < cols.length; layer++) {
    g.fillStyle = cols[layer];
    const last = layer === cols.length - 1;
    const n = last ? 16 : 20;
    for (let i = 0; i < n; i++) {
      const x = r.next() * S;
      const y = r.next() * S;
      const rad = r.range(8, last ? 14 : 26);
      // each blob is a cluster of overlapping ellipses, drawn wrapped so the map tiles
      for (let k = 0; k < 4; k++) {
        const ox = x + r.range(-rad, rad);
        const oy = y + r.range(-rad * 0.6, rad * 0.6);
        const rx = rad * r.range(0.5, 1);
        const ry = rad * r.range(0.3, 0.7);
        const rot = r.range(0, Math.PI);
        for (const dx of [-S, 0, S]) {
          for (const dy of [-S, 0, S]) {
            g.beginPath();
            g.ellipse(ox + dx, oy + dy, rx, ry, rot, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
    }
  }
  if (name === 'mtp') {
    // multi-terrain patterns carry thin dark "branches" over the soft blobs
    g.strokeStyle = cols[cols.length - 1];
    g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const x = r.next() * S;
      const y = r.next() * S;
      const a = r.range(0, Math.PI * 2);
      g.lineWidth = r.range(1.5, 3.5);
      for (const dx of [-S, 0, S]) {
        for (const dy of [-S, 0, S]) {
          let px = x + dx;
          let py = y + dy;
          let pa = a;
          g.beginPath();
          g.moveTo(px, py);
          for (let k = 0; k < 4; k++) {
            pa += Math.sin(i * 7.3 + k * 2.1) * 0.9;
            px += Math.cos(pa) * 9;
            py += Math.sin(pa) * 5;
            g.lineTo(px, py);
          }
          g.stroke();
        }
      }
    }
  }
  // field wear: sun-faded patches, grime and a few scuffs (all tileable)
  const fade = noiseField(S, 4242 + name.length, 4, 3);
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const f = (fade[p] - 0.5) * 34; // + lighter (faded), − darker (grime)
    const grain = (r.next() - 0.5) * 10;
    d[i] = Math.max(0, Math.min(255, d[i] + f + grain));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + f * 0.95 + grain));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + f * 0.85 + grain));
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(210,200,170,0.18)';
  g.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    const x = r.next() * S;
    const y = r.next() * S;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + r.range(-6, 6), y + r.range(2, 7));
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  camoCache.set(name, t);
  return t;
}

let armorTex: THREE.Texture | null = null;
/**
 * Battle-worn white hard-shell armor: off-white base, grey scuffs and scratches,
 * grime gathered in patches and a few scorch marks from near misses.
 */
export function armorWear(): THREE.Texture {
  if (armorTex) return armorTex;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const r = new Rng(777);
  const grime = noiseField(S, 31, 5, 4);
  const img = g.createImageData(S, S);
  for (let i = 0, p = 0; p < S * S; i += 4, p++) {
    const v = 236 - Math.max(0, grime[p] - 0.55) * 120 + (r.next() - 0.5) * 6;
    img.data[i] = v;
    img.data[i + 1] = v * 0.995;
    img.data[i + 2] = v * 0.985;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // scuffs: short grey drags
  g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = r.next() * S;
    const y = r.next() * S;
    const a = r.range(0, Math.PI);
    const l = r.range(4, 22);
    g.strokeStyle = `rgba(90,92,96,${r.range(0.12, 0.35)})`;
    g.lineWidth = r.range(0.6, 2.2);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  // scorch marks
  for (let i = 0; i < 5; i++) {
    const x = r.next() * S;
    const y = r.next() * S;
    const rad = r.range(6, 16);
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(25,20,16,0.85)');
    gr.addColorStop(0.5, 'rgba(60,48,38,0.45)');
    gr.addColorStop(1, 'rgba(60,48,38,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  armorTex = t;
  return t;
}

/** Muzzle flash: hot core with four long and four short spikes (white, tinted by the material). */
export function muzzleStar(): THREE.Texture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.translate(S / 2, S / 2);
  g.globalCompositeOperation = 'lighter';
  const spike = (len: number, w: number, a: number) => {
    g.save();
    g.rotate(a);
    const gr = g.createLinearGradient(0, 0, len, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, -w);
    g.lineTo(len, 0);
    g.lineTo(0, w);
    g.closePath();
    g.fill();
    g.restore();
  };
  for (let i = 0; i < 4; i++) spike(60, 7, (i * Math.PI) / 2 + 0.1);
  for (let i = 0; i < 4; i++) spike(34, 5, (i * Math.PI) / 2 + Math.PI / 4 + 0.1);
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 26);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.4, 'rgba(255,255,255,0.7)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = core;
  g.fillRect(-S / 2, -S / 2, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Bullet streak along +u: transparent tail (u = 0) to a hot head (u = 1), soft across v. */
export function tracerStreak(): THREE.Texture {
  const W = 128;
  const H = 16;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const across = Math.max(0, 1 - Math.abs((y + 0.5) / H - 0.5) * 2);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const along = Math.pow(u, 2.2) * (u > 0.94 ? 1 - (u - 0.94) / 0.06 * 0.4 : 1);
      const a = along * Math.pow(across, 1.6);
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.min(255, a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Bullet hole in concrete: soot halo, chipped pale rim, dark crater and hairline cracks. */
export function bulletHole(): THREE.Texture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const C0 = S / 2;
  const soot = g.createRadialGradient(C0, C0, 8, C0, C0, 62);
  soot.addColorStop(0, 'rgba(14,12,10,0.95)');
  soot.addColorStop(0.5, 'rgba(24,22,20,0.55)');
  soot.addColorStop(1, 'rgba(30,28,26,0)');
  g.fillStyle = soot;
  g.fillRect(0, 0, S, S);
  // chipped rim: irregular pale fragments
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2;
    const d = 20 + r() * 16;
    g.fillStyle = `rgba(${190 + r() * 40},${185 + r() * 40},${175 + r() * 40},${0.35 + r() * 0.4})`;
    g.beginPath();
    const x = C0 + Math.cos(a) * d;
    const y = C0 + Math.sin(a) * d;
    g.moveTo(x, y);
    for (let k = 0; k < 3; k++) g.lineTo(x + (r() - 0.5) * 14, y + (r() - 0.5) * 14);
    g.closePath();
    g.fill();
  }
  // cracks
  g.strokeStyle = 'rgba(15,14,12,0.7)';
  g.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    let a = r() * Math.PI * 2;
    let x = C0 + Math.cos(a) * 14;
    let y = C0 + Math.sin(a) * 8;
    g.beginPath();
    g.moveTo(x, y);
    const n = 3 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      a += (r() - 0.5) * 0.9;
      x += Math.cos(a) * (5 + r() * 6);
      y += Math.sin(a) * (5 + r() * 6);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // crater and hole
  const cr = g.createRadialGradient(C0, C0, 0, C0, C0, 22);
  cr.addColorStop(0, 'rgba(2,2,2,1)');
  cr.addColorStop(0.5, 'rgba(8,7,6,1)');
  cr.addColorStop(0.8, 'rgba(50,46,42,0.85)');
  cr.addColorStop(1, 'rgba(50,46,42,0)');
  g.fillStyle = cr;
  g.beginPath();
  g.arc(C0, C0, 22, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

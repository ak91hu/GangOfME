// Procedural textures and materials for soldier gear: uniform cloth with creases and a
// fine weave (tangent-space normal + roughness maps), solid-colour cordura for carriers
// and pouches, suede boot uppers and the stencilled unit decal. Everything is generated
// once on a canvas and cached; materials are cached per colour.
import * as THREE from 'three';
import { addRim } from './common';
import * as TX from './textures';

let unitDecal: THREE.MeshStandardMaterial | null = null;

/**
 * Stencilled unit marking for the security troopers' shoulder plates: a dark spray-painted
 * "07" with stencil bridges and a short tally bar, on a transparent background so the white
 * armor shows through. Generated once (128x64 canvas) and shared by every trooper.
 */
export function unitDecalMat(): THREE.MeshStandardMaterial {
  if (unitDecal) return unitDecal;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#26282c';
  g.font = 'bold 50px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('07', 52, 34);
  g.fillRect(96, 12, 8, 40); // tally bars
  g.fillRect(110, 12, 8, 40);
  // stencil bridges: thin gaps cut through the glyphs
  g.globalCompositeOperation = 'destination-out';
  g.fillRect(0, 31, 92, 3);
  g.fillRect(36, 0, 3, 64);
  g.fillRect(66, 0, 3, 64);
  g.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  unitDecal = new THREE.MeshStandardMaterial({
    map: t,
    alphaTest: 0.4,
    roughness: 0.75,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return unitDecal;
}

/** Seeded xorshift32 in 0..1. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Tileable value noise (0..1) on an S x S grid, `cells` lattice cells per side. */
function vnoise(S: number, cells: number, seed: number, octaves = 3): Float32Array {
  const out = new Float32Array(S * S);
  const rnd = rng(seed);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    const grid = new Float32Array(n * n);
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    for (let y = 0; y < S; y++) {
      const gy = (y / S) * n;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      const r0 = (y0 % n) * n;
      const r1 = ((y0 + 1) % n) * n;
      for (let x = 0; x < S; x++) {
        const gx = (x / S) * n;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const x1 = (x0 + 1) % n;
        const a = grid[r0 + x0];
        const b = grid[r0 + x1];
        const c = grid[r1 + x0];
        const d = grid[r1 + x1];
        out[y * S + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function texFromPixels(S: number, fill: (d: Uint8ClampedArray) => void, srgb = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  fill(img.data);
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface DetailSet {
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}
let clothSet: DetailSet | null = null;

/**
 * Uniform cloth detail (512 x 512, tileable): soft wrinkles, creases and a fine ripstop
 * weave as a tangent-space normal map, plus a roughness map (creases worn slightly
 * smoother, blotchy grime). The body parts' UV v runs along the bone (0..1), so the
 * creases are bunched toward both ends of the texture, where the joints are: knees,
 * elbows, the waist and the boot tops. Use it with repeat (2, 1).
 */
export function clothDetail(): DetailSet {
  if (clothSet) return clothSet;
  const S = 512;
  const h = new Float32Array(S * S);
  const crease = new Float32Array(S * S);
  const low = vnoise(S, 5, 91, 3);
  const mid = vnoise(S, 20, 17, 2);
  for (let i = 0; i < h.length; i++) h[i] = (low[i] - 0.5) * 2.2 + (mid[i] - 0.5) * 0.6;
  const rnd = rng(7331);
  const TAU = Math.PI * 2;
  for (let k = 0; k < 34; k++) {
    // folds run around the limb (along u); most sit near the ends (the joints)
    const e = Math.pow(rnd(), 1.6) * 0.32;
    const middle = k < 6;
    const v0 = middle ? 0.3 + rnd() * 0.4 : rnd() < 0.5 ? e : 1 - e;
    const yc = v0 * S;
    const depth = (middle ? 0.5 : 0.9) + rnd() * 0.8;
    const sig = 5 + rnd() * 8;
    const f1 = 1 + Math.floor(rnd() * 2);
    const f2 = 2 + Math.floor(rnd() * 3);
    const a1 = 6 + rnd() * 16;
    const a2 = 2 + rnd() * 6;
    const p1 = rnd() * TAU;
    const p2 = rnd() * TAU;
    const cx = rnd() * S;
    const hw = S * (0.18 + rnd() * 0.32); // partial folds that fade out around the limb
    for (let x = 0; x < S; x++) {
      let dx = Math.abs(x - cx);
      dx = Math.min(dx, S - dx);
      if (dx >= hw) continue;
      const wx = 0.5 + 0.5 * Math.cos((Math.PI * dx) / hw);
      const yk = yc + a1 * Math.sin((TAU * f1 * x) / S + p1) + a2 * Math.sin((TAU * f2 * x) / S + p2);
      const y0 = Math.floor(yk - 3 * sig);
      const y1 = Math.ceil(yk + 3 * sig);
      for (let y = y0; y <= y1; y++) {
        const yy = ((y % S) + S) % S;
        const d = (y - yk) / sig;
        // a rounded fold with a sharper valley on its lower side
        const g = (Math.exp(-d * d) - 0.45 * Math.exp(-(d - 1.3) * (d - 1.3) * 4)) * depth * wx;
        h[yy * S + x] += g;
        crease[yy * S + x] += Math.abs(g);
      }
    }
  }
  // fine weave and the ripstop grid (sub-pixel from afar, visible close up)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      h[i] += 0.07 * Math.sin((x * Math.PI) / 2) * Math.sin((y * Math.PI) / 2);
      if (x % 32 === 0 || y % 32 === 0) h[i] += 0.06;
    }
  }
  const H = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)];
  const k = 0.32; // height to slope
  const normalMap = texFromPixels(S, (d) => {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) * k;
        const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) * k;
        const l = Math.hypot(dx, dy, 1);
        const i = (y * S + x) * 4;
        d[i] = ((-dx / l) * 0.5 + 0.5) * 255;
        d[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
        d[i + 2] = (1 / l) * 255;
        d[i + 3] = 255;
      }
    }
  });
  const grime = vnoise(S, 8, 555, 3);
  const roughnessMap = texFromPixels(S, (d) => {
    for (let i = 0; i < S * S; i++) {
      const r = 0.9 + (grime[i] - 0.5) * 0.16 - Math.min(1, crease[i]) * 0.07;
      const v = Math.max(0, Math.min(255, r * 255));
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      d[i * 4 + 3] = 255;
    }
  });
  clothSet = { normalMap, roughnessMap };
  return clothSet;
}

const rep = (t: THREE.Texture, x: number, y: number): THREE.Texture => {
  const c = t.clone();
  c.repeat.set(x, y);
  c.needsUpdate = true;
  return c;
};

const matCache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * Uniform fabric (combat shirt, trousers, undersuit): an optional camouflage albedo over
 * the crease / weave detail of clothDetail().
 */
export function uniformCloth(camo: string | undefined, color: number, rim: number): THREE.MeshStandardMaterial {
  const key = 'uni:' + (camo ?? color) + ':' + rim;
  let m = matCache.get(key);
  if (!m) {
    const d = clothDetail();
    m = addRim(
      new THREE.MeshStandardMaterial({
        color: camo ? 0xffffff : color,
        map: camo ? rep(TX.camo(camo), 2.2, 2.2) : null,
        normalMap: rep(d.normalMap, 2, 1),
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: rep(d.roughnessMap, 2, 1),
        roughness: 1,
      }),
      rim,
      2.6,
    );
    matCache.set(key, m);
  }
  return m;
}

/** Solid-colour cordura nylon for plate carriers, pouches, belts and webbing. */
export function cordura(color: number, rim: number): THREE.MeshStandardMaterial {
  const key = 'cordura:' + color + ':' + rim;
  let m = matCache.get(key);
  if (!m) {
    const f = TX.fabric();
    m = addRim(
      new THREE.MeshStandardMaterial({
        color,
        normalMap: rep(f.normalMap, 5, 5),
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: rep(f.roughnessMap, 5, 5),
        roughness: 1,
      }),
      rim,
      2.6,
    );
    matCache.set(key, m);
  }
  return m;
}

/** Suede / nylon boot upper: very matte with a soft nap. */
export function suede(color: number, rim: number): THREE.MeshStandardMaterial {
  const key = 'suede:' + color + ':' + rim;
  let m = matCache.get(key);
  if (!m) {
    const f = TX.fabric();
    m = addRim(
      new THREE.MeshStandardMaterial({
        color,
        normalMap: rep(f.normalMap, 3, 3),
        normalScale: new THREE.Vector2(0.6, 0.6),
        roughnessMap: rep(f.roughnessMap, 3, 3),
        roughness: 1.08,
      }),
      rim,
      2.6,
    );
    matCache.set(key, m);
  }
  return m;
}

/**
 * Hard gear (knee / elbow pad caps, shoulder armor) with subtle edge wear: the paint is
 * lighter where the surface curves tightly (rounded box edges), found per pixel from the
 * screen-space change of the normal relative to the change of position (curvature).
 */
export function wornGear(color: number, rough: number, metal: number, rim: number): THREE.MeshStandardMaterial {
  const key = 'worn:' + [color, rough, metal, rim].join(':');
  let m = matCache.get(key);
  if (!m) {
    const p = TX.paintedMetal();
    const mat = addRim(new THREE.MeshStandardMaterial({ color, roughnessMap: p.roughnessMap, normalMap: p.normalMap, normalScale: new THREE.Vector2(0.15, 0.15), roughness: rough, metalness: metal }), rim, 2.6);
    const rimCompile = mat.onBeforeCompile;
    const rimKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (sh, r) => {
      rimCompile.call(mat, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    float curv = length(fwidth(vNormal)) / max(length(fwidth(vViewPosition)), 1e-5);
    float wear = smoothstep(30.0, 70.0, curv) * 0.5;
    diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb * 1.6 + 0.04, vec3(1.0)), wear);
  }`,
      );
    };
    mat.customProgramCacheKey = () => rimKey.call(mat) + 'wear';
    m = mat;
    matCache.set(key, m);
  }
  return m;
}

/** A colour scaled in brightness (gear tones: darker webbing, lighter binding). */
export function tone(color: number, k: number): number {
  return new THREE.Color(color).multiplyScalar(k).getHex();
}

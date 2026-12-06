// Procedurally generated faces. Each face is painted on a canvas from a seed (skin tone,
// eye colour and shape, brows, nose, mouth, stubble or a full beard, scars) and mapped
// onto a spherical patch over the front of the head. The four operatives share one face,
// because the whole crew is the same person; every enemy gets its own.
//
// Texture layout: the patch spans PHI_LEN radians around the head (u = 0 on the figure's
// right) and from THETA0 to THETA0 + THETA_LEN down from the crown (v = 0 at the top).
// The feature rows below were derived from the head's proportions in soldier.ts.
import * as THREE from 'three';
import { addRim } from './common';

export const PHI_LEN = 2.4;
export const THETA0 = Math.PI * 0.18;
export const THETA_LEN = Math.PI * 0.74;

const S = 256;
const CX = S / 2;
const BROW_Y = 72;
const EYE_Y = 92;
const EYE_DX = 45;
const NOSE_Y = 131;
const MOUTH_Y = 163;
const CHIN_Y = 205;

const SKIN = [0xf0c8a8, 0xe2b090, 0xd09a76, 0xb88060, 0x9a6648, 0x7a4e36, 0x5e3a28];
const HAIR = ['#17120e', '#2a1f16', '#3e2a1a', '#5a3c22', '#7a5a34', '#26262a', '#4a4440'];
const IRIS = ['#3e2614', '#5a3a1e', '#2f5a86', '#4f7090', '#4a6a3a', '#5e6266', '#6a4a20'];

export interface FaceSpec {
  seed: number;
  beard: number; // 0 clean shaven … 0.5 heavy stubble … 1 full beard
  balaclava: number | null; // cloth colour: only the eye slot shows
  scars: boolean;
}

function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
function shade(c: number, k: number, r = 0, g = 0, b = 0): string {
  const cr = Math.min(255, Math.max(0, ((c >> 16) & 255) * k + r));
  const cg = Math.min(255, Math.max(0, ((c >> 8) & 255) * k + g));
  const cb = Math.min(255, Math.max(0, (c & 255) * k + b));
  return `rgb(${cr | 0},${cg | 0},${cb | 0})`;
}

/** Skin tone of a face seed (so skull, ears, nose and neck match the painted face). */
export function skinTone(seed: number): number {
  const r = rng(seed);
  return SKIN[Math.floor(r() * SKIN.length)];
}

function paint(spec: FaceSpec): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const r = rng(spec.seed);
  const skin = SKIN[Math.floor(r() * SKIN.length)]; // same draw order as skinTone()
  const hair = HAIR[Math.floor(r() * HAIR.length)];
  const iris = IRIS[Math.floor(r() * IRIS.length)];
  const browW = 2.5 + r() * 3; // brow thickness
  const browArch = -2 + r() * 6;
  const browTilt = -3 + r() * 6;
  const eyeW = 15 + r() * 3;
  const eyeH = 5.8 + r() * 1.6;
  const mouthW = 24 + r() * 10;
  const lipH = 3 + r() * 3;
  const frown = -1.5 + r() * 3;
  const noseW = 9 + r() * 5;

  // base skin with a fine pore / blotch texture
  g.fillStyle = hex(skin);
  g.fillRect(0, 0, S, S);
  {
    // pores and blotches in one pixel pass (thousands of tiny draw calls are slow)
    const img = g.getImageData(0, 0, S, S);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (r() - 0.5) * 14;
      d[i] += n;
      d[i + 1] += n * 0.9;
      d[i + 2] += n * 0.8;
    }
    g.putImageData(img, 0, 0);
  }
  const radial = (x: number, y: number, rx: number, ry: number, col: string) => {
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    gr.addColorStop(0, col);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(-rx, -rx, rx * 2, rx * 2);
    g.restore();
  };
  // temples and jaw sides darker, cheeks warmer, deep-set eye sockets
  const side = g.createLinearGradient(0, 0, S, 0);
  side.addColorStop(0, 'rgba(60,30,20,0.28)');
  side.addColorStop(0.22, 'rgba(60,30,20,0)');
  side.addColorStop(0.78, 'rgba(60,30,20,0)');
  side.addColorStop(1, 'rgba(60,30,20,0.28)');
  g.fillStyle = side;
  g.fillRect(0, 0, S, S);
  for (const sx of [-1, 1]) {
    radial(CX + sx * EYE_DX, EYE_Y - 2, 30, 18, 'rgba(70,35,25,0.32)');
    radial(CX + sx * 52, 122, 26, 18, 'rgba(190,70,55,0.12)');
  }
  radial(CX, CHIN_Y - 12, 30, 14, 'rgba(70,35,25,0.12)');
  radial(CX, MOUTH_Y + 14, 16, 6, 'rgba(70,35,25,0.14)'); // under the lower lip

  // nose: lit bridge, shaded sides, nostrils
  const bridge = g.createLinearGradient(CX - noseW, 0, CX + noseW, 0);
  bridge.addColorStop(0, 'rgba(70,35,25,0.22)');
  bridge.addColorStop(0.5, 'rgba(255,235,215,0.16)');
  bridge.addColorStop(1, 'rgba(70,35,25,0.22)');
  g.fillStyle = bridge;
  g.fillRect(CX - noseW, EYE_Y + 4, noseW * 2, NOSE_Y - EYE_Y - 4);
  for (const sx of [-1, 1]) {
    g.fillStyle = 'rgba(40,18,12,0.65)';
    g.beginPath();
    g.ellipse(CX + sx * 7, NOSE_Y, 4, 2.4, sx * 0.3, 0, Math.PI * 2);
    g.fill();
    // nasolabial folds
    g.strokeStyle = 'rgba(70,35,25,0.2)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(CX + sx * (noseW + 3), NOSE_Y - 4);
    g.quadraticCurveTo(CX + sx * (mouthW * 0.75 + 6), NOSE_Y + 14, CX + sx * (mouthW * 0.6 + 6), MOUTH_Y + 6);
    g.stroke();
  }

  // stubble / beard (before the lips, so the lips stay readable)
  const inBeard = (x: number, y: number) => {
    const dx = (x - CX) / 110;
    if (y < NOSE_Y + 6 - Math.max(0, Math.abs(x - CX) - 30) * 0.35) return false;
    if (y > NOSE_Y + 20) return Math.abs(dx) < 1;
    return Math.abs(x - CX) < mouthW * 0.75 + 10 || y > NOSE_Y + 30;
  };
  if (spec.beard > 0.05) {
    const full = spec.beard > 0.7;
    const n = full ? 9000 : Math.floor(5200 * spec.beard);
    g.lineCap = 'round';
    g.strokeStyle = hair;
    g.lineWidth = full ? 1.4 : 1;
    // hairs batched into a few paths by opacity: one stroke call per bucket
    const buckets = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (let i = 0; i < n; i++) {
      const x = r() * S;
      const y = NOSE_Y - 10 + r() * (S - NOSE_Y + 10);
      if (!inBeard(x, y)) continue;
      const len = full ? 3 + r() * 4 : 1 + r() * 1.5;
      const a = Math.PI / 2 + (r() - 0.5) * 0.8;
      const p = buckets[Math.floor(r() * 4)];
      p.moveTo(x, y);
      p.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    }
    buckets.forEach((p, k) => {
      g.globalAlpha = full ? 0.55 + k * 0.13 : 0.25 + k * 0.1;
      g.stroke(p);
    });
    g.globalAlpha = 1;
  }

  // mouth: upper lip, lower lip with a highlight, a dark parting line
  const lip = (k: number) => shade(skin, k, 18, -12, -8);
  g.fillStyle = lip(0.72);
  g.beginPath();
  g.moveTo(CX - mouthW, MOUTH_Y + frown);
  g.quadraticCurveTo(CX - mouthW * 0.4, MOUTH_Y - lipH - 1, CX, MOUTH_Y - lipH + 1);
  g.quadraticCurveTo(CX + mouthW * 0.4, MOUTH_Y - lipH - 1, CX + mouthW, MOUTH_Y + frown);
  g.quadraticCurveTo(CX, MOUTH_Y + 1, CX - mouthW, MOUTH_Y + frown);
  g.fill();
  g.fillStyle = lip(0.85);
  g.beginPath();
  g.moveTo(CX - mouthW * 0.9, MOUTH_Y + frown);
  g.quadraticCurveTo(CX, MOUTH_Y + lipH * 2.2, CX + mouthW * 0.9, MOUTH_Y + frown);
  g.quadraticCurveTo(CX, MOUTH_Y + 1, CX - mouthW * 0.9, MOUTH_Y + frown);
  g.fill();
  radial(CX, MOUTH_Y + lipH * 0.9, mouthW * 0.35, 2.5, 'rgba(255,230,220,0.25)');
  g.strokeStyle = 'rgba(45,18,14,0.85)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(CX - mouthW, MOUTH_Y + frown);
  g.quadraticCurveTo(CX, MOUTH_Y + 2, CX + mouthW, MOUTH_Y + frown);
  g.stroke();
  if (spec.beard > 0.7) {
    // moustache over the upper lip
    g.strokeStyle = hair;
    g.lineWidth = 1.5;
    const mo = new Path2D();
    for (let i = 0; i < 260; i++) {
      const x = CX + (r() - 0.5) * mouthW * 2.1;
      const y = MOUTH_Y - lipH - 8 + r() * 8;
      mo.moveTo(x, y);
      mo.lineTo(x + (x - CX) * 0.08, y + 4 + r() * 3);
    }
    g.globalAlpha = 0.8;
    g.stroke(mo);
    g.globalAlpha = 1;
  }

  // eyes: almond shape with sclera, iris, pupil and a catch light, lids and a crease
  for (const sx of [-1, 1]) {
    const ex = CX + sx * EYE_DX;
    const ey = EYE_Y;
    const almond = () => {
      g.beginPath();
      g.moveTo(ex - eyeW, ey + 1);
      g.quadraticCurveTo(ex - sx * 2, ey - eyeH * 2.1, ex + eyeW, ey);
      g.quadraticCurveTo(ex + sx * 2, ey + eyeH * 1.6, ex - eyeW, ey + 1);
      g.closePath();
    };
    g.save();
    almond();
    g.clip();
    g.fillStyle = '#e6ded4';
    g.fillRect(ex - eyeW - 2, ey - eyeH * 3, eyeW * 2 + 4, eyeH * 6);
    g.fillStyle = iris;
    g.beginPath();
    g.arc(ex + sx * 1, ey + 0.5, eyeH * 1.15, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0a0806';
    g.beginPath();
    g.arc(ex + sx * 1, ey + 0.5, eyeH * 0.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(ex + sx * 1 - 2.5, ey - 2, 2, 2);
    // shadow cast by the upper lid
    g.fillStyle = 'rgba(40,20,15,0.35)';
    g.fillRect(ex - eyeW - 2, ey - eyeH * 3, eyeW * 2 + 4, eyeH * 1.9);
    g.restore();
    g.strokeStyle = '#24160f';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(ex - eyeW, ey + 1);
    g.quadraticCurveTo(ex - sx * 2, ey - eyeH * 2.1, ex + eyeW, ey);
    g.stroke();
    g.strokeStyle = 'rgba(60,30,22,0.35)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(ex - eyeW, ey + 1);
    g.quadraticCurveTo(ex + sx * 2, ey + eyeH * 1.6, ex + eyeW, ey);
    g.stroke();
    g.beginPath(); // lid crease
    g.moveTo(ex - eyeW * 0.9, ey - eyeH * 0.9);
    g.quadraticCurveTo(ex, ey - eyeH * 2.6, ex + eyeW * 1.05, ey - eyeH * 0.6);
    g.stroke();

    // brow: a tapered band of short hair strokes
    g.strokeStyle = hair;
    g.lineCap = 'round';
    const inner = ex - sx * (eyeW * 0.85);
    const outer = ex + sx * (eyeW * 1.25);
    const bp = [new Path2D(), new Path2D()];
    for (let i = 0; i < 110; i++) {
      const t = r();
      const x = inner + (outer - inner) * t;
      const arch = Math.sin(t * Math.PI) * browArch;
      const y = BROW_Y + browTilt * (t - 0.5) * 2 * 0.5 - arch + (r() - 0.5) * browW * (1.2 - t * 0.6);
      const p = bp[r() < 0.5 ? 0 : 1];
      p.moveTo(x, y);
      p.lineTo(x + sx * (2.5 + r() * 2), y - 0.8 - r());
    }
    g.lineWidth = 1.7;
    g.globalAlpha = 0.65;
    g.stroke(bp[0]);
    g.globalAlpha = 0.95;
    g.stroke(bp[1]);
    g.globalAlpha = 1;
  }

  if (spec.scars) {
    // an old scar: pale line with darker edges through a brow or across a cheek
    const sx = r() < 0.5 ? -1 : 1;
    const x0 = CX + sx * (30 + r() * 30);
    const y0 = BROW_Y - 14 + r() * 50;
    const x1 = x0 + sx * (8 + r() * 10);
    const y1 = y0 + 22 + r() * 16;
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(90,40,35,0.45)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    g.strokeStyle = shade(skin, 1.12, 20, 8, 8);
    g.lineWidth = 1.6;
    g.stroke();
  }

  if (spec.balaclava !== null) {
    // cover everything but an eye slot with knitted cloth
    const cloth = spec.balaclava;
    g.save();
    g.beginPath();
    g.rect(0, 0, S, S);
    const top = BROW_Y - 10;
    const bot = EYE_Y + 14;
    g.moveTo(CX - EYE_DX - 30, top);
    g.lineTo(CX + EYE_DX + 30, top);
    g.quadraticCurveTo(CX + EYE_DX + 38, (top + bot) / 2, CX + EYE_DX + 26, bot);
    g.lineTo(CX - EYE_DX - 26, bot);
    g.quadraticCurveTo(CX - EYE_DX - 38, (top + bot) / 2, CX - EYE_DX - 30, top);
    g.closePath();
    g.clip('evenodd');
    g.fillStyle = hex(cloth);
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 2) {
      g.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.08)';
      g.fillRect(0, y, S, 1);
    }
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = 2;
    g.strokeRect(CX - EYE_DX - 32, BROW_Y - 11, (EYE_DX + 32) * 2, EYE_Y + 15 - (BROW_Y - 11));
  }
  return c;
}

const texCache = new Map<string, THREE.Texture>();
const faceMatCache = new Map<string, THREE.MeshStandardMaterial>();
const skinCache = new Map<number, THREE.MeshStandardMaterial>();

/** Material of the face patch for a spec (cached: operatives share theirs). */
export function faceMaterial(spec: FaceSpec): THREE.MeshStandardMaterial {
  const key = [spec.seed, spec.beard.toFixed(2), spec.balaclava, spec.scars].join(':');
  let m = faceMatCache.get(key);
  if (!m) {
    let t = texCache.get(key);
    if (!t) {
      t = new THREE.CanvasTexture(paint(spec));
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      texCache.set(key, t);
    }
    m = addRim(new THREE.MeshStandardMaterial({ map: t, roughness: spec.balaclava !== null ? 0.95 : 0.58 }), 0x5f7fb0, 3);
    faceMatCache.set(key, m);
  }
  return m;
}

/** Plain skin material in a face's tone (skull, ears, nose, neck, bare forearms). */
export function skinMaterial(seed: number): THREE.MeshStandardMaterial {
  const tone = skinTone(seed);
  let m = skinCache.get(tone);
  if (!m) {
    m = addRim(new THREE.MeshStandardMaterial({ color: tone, roughness: 0.6 }), 0x5f7fb0, 3);
    skinCache.set(tone, m);
  }
  return m;
}

/** The face patch geometry for a head sphere of radius r (scaled like the skull). */
export function facePatch(r: number): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, 40, 28, Math.PI - PHI_LEN / 2, PHI_LEN, THETA0, THETA_LEN);
}

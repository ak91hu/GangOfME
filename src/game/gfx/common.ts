// Shared building blocks for the procedural 3D assets: PBR materials (fabric-textured
// uniforms, anodized metal, polymer, painted steel), geometry helpers (rounded boxes,
// extruded side profiles, limbs between two points, two-bone IK), the fresnel rim
// light, the hologram shader and a static-mesh merger that keeps draw calls low.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as TX from './textures';

/**
 * Subtle fresnel rim light. Kept weak on purpose: from the high top-down camera most
 * of a standing figure faces sideways, so a strong rim would wash the whole body out;
 * silhouettes come from the contour pass instead.
 */
export function addRim<T extends THREE.MeshStandardMaterial>(mat: T, color = 0x6f8fc0, power = 2.4): T {
  const rim = new THREE.Color(color);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = { value: rim };
    sh.fragmentShader = 'uniform vec3 uRim;\n' + sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance += uRim * 0.12 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), ' + (power + 2).toFixed(1) + ');',
    );
  };
  mat.customProgramCacheKey = () => 'rim' + rim.getHexString() + power;
  return mat;
}

const clothCache = new Map<string, THREE.MeshStandardMaterial>();
/** Ripstop uniform fabric in a given color, with a rim light. */
export function cloth(color: number, rim = 0x5f7fb0): THREE.MeshStandardMaterial {
  const key = color + ':' + rim;
  let m = clothCache.get(key);
  if (!m) {
    const f = TX.fabric();
    // fine weave: tile the fabric maps densely (limb UVs span 0..1 around the limb)
    const rep = (t: THREE.Texture) => {
      const c = t.clone();
      c.repeat.set(10, 10);
      c.needsUpdate = true;
      return c;
    };
    m = addRim(new THREE.MeshStandardMaterial({ color, roughnessMap: rep(f.roughnessMap), normalMap: rep(f.normalMap), normalScale: new THREE.Vector2(0.2, 0.2), roughness: 0.9 }), rim, 2.6);
    clothCache.set(key, m);
  }
  return m;
}

/** Camouflage uniform fabric: the pattern as albedo over the ripstop weave. */
export function camoCloth(name: string, rim = 0x5f7fb0): THREE.MeshStandardMaterial {
  const key = 'camo:' + name + ':' + rim;
  let m = clothCache.get(key);
  if (!m) {
    const f = TX.fabric();
    const rep = (t: THREE.Texture, n: number) => {
      const c = t.clone();
      c.repeat.set(n, n);
      c.needsUpdate = true;
      return c;
    };
    m = addRim(new THREE.MeshStandardMaterial({ color: 0xffffff, map: rep(TX.camo(name), 2.2), roughnessMap: rep(f.roughnessMap, 10), normalMap: rep(f.normalMap, 10), normalScale: new THREE.Vector2(0.2, 0.2), roughness: 0.9 }), rim, 2.6);
    clothCache.set(key, m);
  }
  return m;
}

const gearCache = new Map<string, THREE.MeshStandardMaterial>();
/** Hard gear (plates, helmets, pouches' stiff parts): painted / coated surfaces. */
export function gear(color: number, rough = 0.6, metal = 0.1, rim = 0x5f7fb0): THREE.MeshStandardMaterial {
  const key = [color, rough, metal, rim].join(':');
  let m = gearCache.get(key);
  if (!m) {
    const p = TX.paintedMetal();
    m = addRim(new THREE.MeshStandardMaterial({ color, roughnessMap: p.roughnessMap, normalMap: p.normalMap, normalScale: new THREE.Vector2(0.15, 0.15), roughness: rough, metalness: metal }), rim, 2.6);
    gearCache.set(key, m);
  }
  return m;
}

export const M = {
  gunMetal: addRim(new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.38, metalness: 0.75 }), 0x5f7fb0, 3),
  gunSteel: addRim(new THREE.MeshStandardMaterial({ color: 0x4a4e55, roughness: 0.3, metalness: 0.9 }), 0x5f7fb0, 3),
  polymer: addRim(new THREE.MeshStandardMaterial({ color: 0x1e2023, roughness: 0.7, metalness: 0.0 }), 0x5f7fb0, 3),
  fde: addRim(new THREE.MeshStandardMaterial({ color: 0x8b7757, roughness: 0.65, metalness: 0.0 }), 0x5f7fb0, 3),
  glass: new THREE.MeshStandardMaterial({ color: 0x0a1420, roughness: 0.05, metalness: 0.6 }),
  boot: addRim(new THREE.MeshStandardMaterial({ color: 0x1c1813, roughness: 0.6 }), 0x5f7fb0, 3),
  sole: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 }),
  glove: addRim(new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.75 }), 0x5f7fb0, 3),
  skin: addRim(new THREE.MeshStandardMaterial({ color: 0xa8745a, roughness: 0.6 }), 0x5f7fb0, 3),
  webbing: cloth(0x2d2a22),
  steel: new THREE.MeshStandardMaterial({ color: 0x5a6270, roughness: 0.35, metalness: 0.9 }),
  darkSteel: new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.4, metalness: 0.85 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.95 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xb08a3a, roughness: 0.35, metalness: 1 }),
  shellRed: new THREE.MeshStandardMaterial({ color: 0x8a1a16, roughness: 0.5 }),
  mag: addRim(new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.55, metalness: 0.0 }), 0x5f7fb0, 3), // polymer rifle magazines (lighter than the receiver so they read)
  riot: new THREE.MeshStandardMaterial({ color: 0xa8bcd4, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.38, depthWrite: false }),
};

const emissiveCache = new Map<string, THREE.MeshStandardMaterial>();
/** Emissive accent material (visors, LEDs): bright enough to bloom. */
export function glow(color: THREE.ColorRepresentation, intensity = 3): THREE.MeshStandardMaterial {
  const key = new THREE.Color(color).getHexString() + intensity;
  let m = emissiveCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(color), emissiveIntensity: intensity, roughness: 0.4 });
    emissiveCache.set(key, m);
  }
  return m;
}

// --- geometry helpers ---------------------------------------------------------------------
export function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const cyl = (rt: number, rb: number, h: number, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
export const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
export const sph = (r: number, ws = 16, hs = 12) => new THREE.SphereGeometry(r, ws, hs);
/** Rounded box (soft edges catch highlights like real gear). */
export function rbox(w: number, h: number, d: number, r = 0.015, seg = 2): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, Math.max(0.0005, Math.min(r, Math.min(w, h, d) / 2 - 0.0005)));
}
/** Cylinder along X (barrels, tubes). */
export function tubeX(r: number, len: number, seg = 12, r2 = r): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r2, r, len, seg);
  g.rotateZ(-Math.PI / 2);
  return g;
}
/** Extruded side profile in the X/Y plane (gun stocks, grips, magazines), centered in Z. */
export function extrude(pts: [number, number][], depth: number, bevel = 0.003): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -depth / 2 + bevel);
  g.computeVertexNormals();
  return g;
}
const UP = new THREE.Vector3(0, 1, 0);
/** A tapered cylinder from a to b (radius ra at a, rb at b). */
export function limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, mat: THREE.Material, seg = 12): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const m = mesh(new THREE.CylinderGeometry(rb, ra, len, seg), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
/** Shape of an organic body part: radius profile along the bone plus cross-section and cloth folds. */
export interface Organic {
  r: [number, number][]; // [t 0..1 from a to b, radius] knots, smoothly interpolated
  ex?: number; // cross-section scale toward `front` (depth)
  ez?: number; // cross-section scale sideways (width)
  bulge?: [number, number][]; // [t, offset toward front] knots: calf and glutes push back, chest pushes forward
  folds?: number; // cloth crease depth, relative to the radius
  foldAt?: [number, number][]; // [t, weight] knots: where the creases bunch (knees, elbows, boot tops)
  seed?: number;
  rings?: number;
  seg?: number;
}

const knot = (k: [number, number][], t: number): number => {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) {
      const u = (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
      const e = u * u * (3 - 2 * u); // smoothstep between knots: rounded muscle contours
      return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * e;
    }
  }
  return k[k.length - 1][1];
};

/**
 * A body part from a to b with a muscle-like radius profile, an elliptical cross-section
 * oriented by `front`, and optional cloth creases (bunching at joints, blousing at boots).
 */
export function organic(a: THREE.Vector3, b: THREE.Vector3, front: THREE.Vector3, o: Organic, mat: THREE.Material): THREE.Mesh {
  const rings = o.rings ?? 16;
  const seg = o.seg ?? 18;
  const ex = o.ex ?? 1;
  const ez = o.ez ?? 1;
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const Y = d.clone().normalize();
  const X = front.clone().addScaledVector(Y, -front.dot(Y));
  if (X.lengthSq() < 1e-6) X.set(1, 0, 0).addScaledVector(Y, -Y.x);
  X.normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y);
  const seed = o.seed ?? 1;
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    const r = knot(o.r, t);
    const off = o.bulge ? knot(o.bulge, t) : 0;
    const fw = o.folds ? o.folds * (o.foldAt ? knot(o.foldAt, t) : 1) : 0;
    for (let j = 0; j <= seg; j++) {
      const th = (j / seg) * Math.PI * 2;
      // creases: wavy horizontal folds that wander around the limb
      const crease = fw ? fw * (Math.sin(t * len * 70 + Math.sin(th * 2 + seed) * 2.2 + seed) * 0.6 + Math.sin(th * 3 + t * 9 + seed * 2) * 0.4) : 0;
      const rr = r * (1 + crease);
      pos.push(Math.cos(th) * rr * ex + off, t * len, Math.sin(th) * rr * ez);
      uv.push(j / seg, t);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const p = i * (seg + 1) + j;
      const q = p + seg + 1;
      idx.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld the normals across the UV seam
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < rings; i++) {
    const p = i * (seg + 1);
    const q = p + seg;
    const v = new THREE.Vector3(n.getX(p) + n.getX(q), n.getY(p) + n.getY(q), n.getZ(p) + n.getZ(q)).normalize();
    n.setXYZ(p, v.x, v.y, v.z);
    n.setXYZ(q, v.x, v.y, v.z);
  }
  // the geometry's x / y / z become front / bone / side
  g.applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(a));
  return new THREE.Mesh(g, mat);
}

/** Two-bone IK: the elbow / knee position for a chain from s to h with lengths l1, l2 bending toward `pole`. */
export function ik(s: THREE.Vector3, h: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const dir = new THREE.Vector3().subVectors(h, s);
  const d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, dir.length()));
  dir.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return s.clone().addScaledVector(dir, a).addScaledVector(p, hh);
}
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Merge every group's direct child meshes that share a material into one mesh
 * (transforms baked in). Objects named "keep" and meshes with children are left alone.
 */
export function mergeStatic(root: THREE.Object3D): void {
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) groups.push(o);
  });
  for (const g of groups) {
    const buckets = new Map<THREE.Material, THREE.Mesh[]>();
    for (const c of g.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || m.children.length || m.name === 'keep' || Array.isArray(m.material)) continue;
      const list = buckets.get(m.material as THREE.Material) ?? [];
      list.push(m);
      buckets.set(m.material as THREE.Material, list);
    }
    for (const [mat, list] of buckets) {
      if (list.length < 2) continue;
      const geos: THREE.BufferGeometry[] = [];
      for (const m of list) {
        m.updateMatrix();
        let geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
        if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((geo.attributes.position.count) * 2), 2));
        geo.clearGroups();
        geo.applyMatrix4(m.matrix);
        geos.push(geo);
        g.remove(m);
        m.geometry.dispose();
      }
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const mm = new THREE.Mesh(merged, mat);
      mm.castShadow = mat.transparent ? false : true;
      mm.receiveShadow = true;
      g.add(mm);
      for (const geo of geos) geo.dispose();
    }
  }
}

// --- hologram shader -----------------------------------------------------------------------
const holoVS = /* glsl */ `
  varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const holoFS = /* glsl */ `
  uniform vec3 uColor; uniform float uTime; uniform float uAlpha; uniform float uGlitch;
  varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
    float scan = 0.55 + 0.45 * sin(vW.y * 90.0 - uTime * 14.0);
    float band = step(0.96, fract(vW.y * 2.0 - uTime * 0.8));
    float flick = 0.85 + 0.15 * sin(uTime * 41.0) + uGlitch * (fract(sin(uTime * 91.7) * 4375.5) - 0.5);
    float a = (0.16 + fres * 0.85 + band * 0.35) * scan * flick * uAlpha;
    vec3 col = uColor * (0.6 + fres * 2.4 + band);
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  }`;

export function hologramMaterial(color: THREE.ColorRepresentation): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uAlpha: { value: 1 }, uGlitch: { value: 0 } },
    vertexShader: holoVS,
    fragmentShader: holoFS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

// --- rigged figure -------------------------------------------------------------------------
export interface Figure {
  root: THREE.Group;
  body: THREE.Group; // rotates with facing
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  torso: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  accent: THREE.MeshStandardMaterial[];
  phase: number;
  dead: number; // seconds since death (−1 alive)
  flinch: number;
  meshes: THREE.Mesh[];
  holo: THREE.ShaderMaterial | null;
  origMats: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
  extra: Record<string, THREE.Object3D>;
}

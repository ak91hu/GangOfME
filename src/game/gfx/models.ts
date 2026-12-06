// Procedurally modeled 3D assets: kit-specific operatives (helmet, vest, pack,
// weapon, emissive time-code light), the enemy roster with unique silhouettes,
// loot, terminals, barrels, lamps and the extraction helicopter.
// Figures are rigged with simple pivots and animated procedurally (walk cycle,
// aim, dodge lean, hit flinch, death fall). Echoes swap to a hologram shader.
import * as THREE from 'three';
import type { EnemyType, LootType } from '../../core/level';
import type { KitId } from '../../core/types';

// --- shared materials ----------------------------------------------------------
const M = {
  fabric: new THREE.MeshStandardMaterial({ color: 0x2a3342, roughness: 0.85 }),
  fabric2: new THREE.MeshStandardMaterial({ color: 0x3a4456, roughness: 0.85 }),
  armor: new THREE.MeshStandardMaterial({ color: 0x55627a, roughness: 0.5, metalness: 0.3 }),
  armorDark: new THREE.MeshStandardMaterial({ color: 0x343c4c, roughness: 0.45, metalness: 0.35 }),
  gun: new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.38, metalness: 0.85 }),
  gunLight: new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.45, metalness: 0.8 }),
  boot: new THREE.MeshStandardMaterial({ color: 0x0f1114, roughness: 0.7 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.8 }),
  strap: new THREE.MeshStandardMaterial({ color: 0x4a4030, roughness: 0.85 }),
  enemyCloth: new THREE.MeshStandardMaterial({ color: 0x3a3236, roughness: 0.85 }),
  enemyArmor: new THREE.MeshStandardMaterial({ color: 0x7a2a30, roughness: 0.5, metalness: 0.25 }),
  enemyHelmet: new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.35, metalness: 0.4 }),
  riot: new THREE.MeshStandardMaterial({ color: 0x9fb2c8, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.55 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x5a6270, roughness: 0.35, metalness: 0.9 }),
  darkSteel: new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.4, metalness: 0.85 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.95 }),
};

/**
 * Fresnel rim light (spec: "rim light lifts units from the background"): adds a cool
 * edge glow to figure materials so silhouettes read on dark wet ground.
 */
function addRim(mat: THREE.MeshStandardMaterial, color = 0x6f8fc0, power = 2.4): THREE.MeshStandardMaterial {
  const rim = new THREE.Color(color);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = { value: rim };
    sh.fragmentShader = 'uniform vec3 uRim;\n' + sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance += uRim * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), ' + power.toFixed(1) + ');',
    );
  };
  mat.customProgramCacheKey = () => 'rim' + rim.getHexString() + power;
  return mat;
}
for (const k of ['fabric', 'fabric2', 'armor', 'armorDark', 'gun', 'gunLight', 'boot', 'glove', 'strap', 'enemyCloth', 'enemyArmor', 'enemyHelmet'] as const) addRim(M[k], k.startsWith('enemy') ? 0xa05060 : 0x6f8fc0);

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

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
const sph = (r: number, ws = 16, hs = 12) => new THREE.SphereGeometry(r, ws, hs);

// --- hologram shader --------------------------------------------------------------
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

// --- figures ------------------------------------------------------------------------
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

interface FigureStyle {
  bulk: number; // torso width
  helmet: 'full' | 'hood' | 'heavy' | 'visor' | 'cap';
  pack: 'charges' | 'none' | 'ammo' | 'antenna' | 'radio';
  weapon: 'shotgun' | 'smg' | 'lmg' | 'pistol' | 'rifle' | 'sniper' | 'baton';
  cloth: THREE.Material;
  plate: THREE.Material;
  helmetMat: THREE.Material;
  accent: THREE.ColorRepresentation;
  shield?: boolean;
  pads?: boolean;
}

const KIT_STYLE: Record<KitId, Omit<FigureStyle, 'accent'>> = {
  breacher: { bulk: 1.18, helmet: 'full', pack: 'charges', weapon: 'shotgun', cloth: M.fabric, plate: M.armor, helmetMat: M.armorDark, pads: true },
  shade: { bulk: 0.9, helmet: 'hood', pack: 'none', weapon: 'smg', cloth: M.fabric, plate: M.armorDark, helmetMat: M.fabric2 },
  gunner: { bulk: 1.25, helmet: 'heavy', pack: 'ammo', weapon: 'lmg', cloth: M.fabric2, plate: M.armor, helmetMat: M.armor, pads: true },
  tech: { bulk: 1.0, helmet: 'visor', pack: 'antenna', weapon: 'pistol', cloth: M.fabric, plate: M.armorDark, helmetMat: M.armorDark },
};

const ENEMY_STYLE: Partial<Record<EnemyType, Omit<FigureStyle, 'accent'>>> = {
  guard: { bulk: 1.0, helmet: 'cap', pack: 'radio', weapon: 'rifle', cloth: M.enemyCloth, plate: M.enemyArmor, helmetMat: M.enemyHelmet },
  rusher: { bulk: 1.3, helmet: 'heavy', pack: 'none', weapon: 'baton', cloth: M.enemyCloth, plate: M.enemyArmor, helmetMat: M.enemyHelmet, pads: true },
  sniper: { bulk: 0.95, helmet: 'hood', pack: 'radio', weapon: 'sniper', cloth: M.enemyCloth, plate: M.enemyArmor, helmetMat: M.enemyCloth },
  shield: { bulk: 1.15, helmet: 'full', pack: 'none', weapon: 'pistol', cloth: M.enemyCloth, plate: M.enemyArmor, helmetMat: M.enemyHelmet, shield: true, pads: true },
};

const SCALE = 1.3; // a touch larger than life so silhouettes read from the top-down camera

function buildFigure(s: FigureStyle): Figure {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.scale.setScalar(SCALE);
  const accent = glow(s.accent, 3.2);
  const accentSoft = glow(s.accent, 1.4);
  const meshes: THREE.Mesh[] = [];
  const add = (parent: THREE.Object3D, m: THREE.Mesh) => {
    parent.add(m);
    meshes.push(m);
    return m;
  };
  const extra: Record<string, THREE.Object3D> = {};

  // legs: hip pivot → thigh → knee pivot → shin + boot
  const legs: THREE.Group[] = [];
  const knees: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0, 0.92, side * 0.11);
    body.add(hip);
    add(hip, mesh(cap(0.085, 0.3), s.cloth, 0, -0.22, 0));
    add(hip, mesh(box(0.12, 0.1, 0.13), M.strap, 0.02, -0.2, side * 0.05)); // thigh pouch
    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);
    add(knee, mesh(cap(0.075, 0.3), s.cloth, 0, -0.2, 0));
    add(knee, mesh(box(0.08, 0.1, 0.1), s.plate, 0.07, -0.02, 0)); // knee pad
    add(knee, mesh(box(0.24, 0.1, 0.12), M.boot, 0.05, -0.42, 0));
    legs.push(hip);
    knees.push(knee);
  }
  // torso
  const torso = new THREE.Group();
  torso.position.set(0, 0.95, 0);
  body.add(torso);
  add(torso, mesh(box(0.26, 0.2, 0.36 * s.bulk), s.cloth, 0, 0.08, 0)); // pelvis
  add(torso, mesh(cap(0.17, 0.3), s.cloth, 0, 0.42, 0)).scale.set(0.95, 1, 1.25 * s.bulk);
  // plate carrier with pouches
  add(torso, mesh(box(0.3, 0.42, 0.44 * s.bulk), s.plate, 0, 0.44, 0));
  for (let i = -1; i <= 1; i++) add(torso, mesh(box(0.07, 0.11, 0.1), M.strap, 0.17, 0.32, i * 0.12 * s.bulk));
  add(torso, mesh(box(0.02, 0.05, 0.16), accent, 0.161, 0.56, 0)); // chest time-code light
  // pack
  if (s.pack === 'charges') {
    add(torso, mesh(box(0.2, 0.4, 0.34), M.armorDark, -0.24, 0.45, 0));
    for (let i = -1; i <= 1; i += 2) add(torso, mesh(cyl(0.05, 0.05, 0.22, 8), M.enemyArmor, -0.3, 0.35, i * 0.1, Math.PI / 2));
    add(torso, mesh(box(0.03, 0.04, 0.04), accent, -0.35, 0.58, 0.12));
  } else if (s.pack === 'ammo') {
    add(torso, mesh(box(0.18, 0.34, 0.3), M.armorDark, -0.22, 0.45, 0));
    add(torso, mesh(new THREE.TorusGeometry(0.16, 0.03, 6, 16, Math.PI), M.gunLight, 0.05, 0.4, -0.1, 0, Math.PI / 2, 0.6)); // ammo belt
  } else if (s.pack === 'antenna') {
    add(torso, mesh(box(0.16, 0.32, 0.28), M.armorDark, -0.22, 0.45, 0));
    add(torso, mesh(cyl(0.008, 0.008, 0.55, 4), M.steel, -0.26, 0.85, 0.1));
    add(torso, mesh(sph(0.025, 8, 6), accent, -0.26, 1.13, 0.1));
    add(torso, mesh(box(0.02, 0.12, 0.2), accentSoft, -0.31, 0.5, 0)); // status panel
  } else if (s.pack === 'radio') {
    add(torso, mesh(box(0.14, 0.24, 0.22), M.armorDark, -0.2, 0.45, 0));
    add(torso, mesh(cyl(0.006, 0.006, 0.4, 4), M.steel, -0.22, 0.72, -0.08));
  }
  if (s.pads) {
    for (const side of [-1, 1]) add(torso, mesh(sph(0.11, 10, 8), s.plate, 0, 0.62, side * 0.27 * s.bulk)).scale.set(1, 0.7, 1);
  }
  // head
  const head = new THREE.Group();
  head.position.set(0, 0.78, 0);
  torso.add(head);
  add(head, mesh(sph(0.11), M.fabric2, 0, 0, 0)); // balaclava
  switch (s.helmet) {
    case 'full':
      add(head, mesh(sph(0.135, 16, 10), s.helmetMat, -0.01, 0.03, 0)).scale.set(1.05, 0.95, 1);
      add(head, mesh(box(0.05, 0.08, 0.2), accent, 0.11, 0.0, 0)); // visor slit
      break;
    case 'heavy':
      add(head, mesh(sph(0.15, 16, 10), s.helmetMat, -0.01, 0.03, 0)).scale.set(1.1, 0.95, 1.08);
      add(head, mesh(box(0.06, 0.1, 0.24), M.darkSteel, 0.12, -0.02, 0));
      add(head, mesh(box(0.02, 0.03, 0.18), accent, 0.152, 0.0, 0));
      break;
    case 'hood':
      add(head, mesh(new THREE.ConeGeometry(0.16, 0.34, 12), s.helmetMat, -0.03, 0.07, 0, 0, 0, Math.PI * 0.08));
      add(head, mesh(box(0.03, 0.03, 0.14), accent, 0.11, 0.0, 0)); // goggles
      break;
    case 'visor':
      add(head, mesh(sph(0.13, 16, 10), s.helmetMat, -0.01, 0.03, 0));
      add(head, mesh(new THREE.SphereGeometry(0.135, 16, 8, -Math.PI / 2.4, Math.PI / 1.2, Math.PI / 3, Math.PI / 4), accent, 0, 0.0, 0));
      break;
    case 'cap':
      add(head, mesh(sph(0.125, 14, 8), s.helmetMat, -0.005, 0.04, 0)).scale.set(1, 0.85, 1);
      add(head, mesh(box(0.12, 0.015, 0.2), s.helmetMat, 0.1, 0.03, 0));
      add(head, mesh(box(0.02, 0.025, 0.08), accent, 0.11, -0.03, 0));
      break;
  }
  // arms in an aiming pose
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(0.02, 0.6, side * 0.2 * s.bulk);
    torso.add(sh);
    const upper = add(sh, mesh(cap(0.065, 0.22), s.cloth, 0.12, -0.08, 0, 0, 0, -Math.PI / 2.6));
    upper.position.z = side * -0.02;
    add(sh, mesh(cap(0.055, 0.2), s.cloth, 0.3, -0.13, side * -0.08, 0, side * 0.5, -Math.PI / 2.1));
    add(sh, mesh(sph(0.05, 8, 6), M.glove, 0.42, -0.14, side * -0.14));
    arms.push(sh);
  }
  // weapon (held in front)
  const wpn = new THREE.Group();
  wpn.position.set(0.38, 0.47, 0);
  torso.add(wpn);
  extra.weapon = wpn;
  switch (s.weapon) {
    case 'shotgun':
      add(wpn, mesh(box(0.55, 0.07, 0.06), M.gun, 0.12, 0, 0));
      add(wpn, mesh(cyl(0.025, 0.025, 0.4, 8), M.gunLight, 0.3, -0.05, 0, 0, 0, Math.PI / 2));
      add(wpn, mesh(box(0.18, 0.1, 0.05), M.strap, -0.18, -0.02, 0));
      break;
    case 'smg':
      add(wpn, mesh(box(0.32, 0.08, 0.05), M.gun, 0.05, 0, 0));
      add(wpn, mesh(cyl(0.03, 0.03, 0.22, 10), M.gunLight, 0.32, 0.01, 0, 0, 0, Math.PI / 2)); // suppressor
      add(wpn, mesh(box(0.04, 0.14, 0.035), M.gun, 0.0, -0.09, 0));
      break;
    case 'lmg':
      add(wpn, mesh(box(0.62, 0.1, 0.08), M.gun, 0.15, 0, 0));
      add(wpn, mesh(cyl(0.11, 0.11, 0.07, 14), M.gunLight, 0.05, -0.08, 0, Math.PI / 2));
      add(wpn, mesh(cyl(0.02, 0.02, 0.3, 8), M.gun, 0.55, 0.01, 0, 0, 0, Math.PI / 2));
      extra.barrel = add(wpn, mesh(cyl(0.035, 0.035, 0.08, 6), M.steel, 0.68, 0.01, 0, 0, 0, Math.PI / 2));
      break;
    case 'pistol':
      add(wpn, mesh(box(0.22, 0.07, 0.04), M.gun, 0.0, 0, 0));
      add(wpn, mesh(box(0.06, 0.03, 0.045), accent, 0.08, 0.04, 0)); // arc coil
      add(wpn, mesh(box(0.02, 0.1, 0.16), accentSoft, -0.2, -0.05, -0.12)); // wrist tablet
      break;
    case 'rifle':
      add(wpn, mesh(box(0.6, 0.08, 0.06), M.gun, 0.1, 0, 0));
      add(wpn, mesh(box(0.05, 0.14, 0.04), M.gun, 0.05, -0.1, 0));
      add(wpn, mesh(box(0.05, 0.04, 0.04), glow(0xff3b4e, 2), 0.3, 0.05, 0)); // red sight
      break;
    case 'sniper':
      add(wpn, mesh(box(0.85, 0.07, 0.06), M.gun, 0.25, 0, 0));
      add(wpn, mesh(cyl(0.03, 0.03, 0.22, 10), M.gunLight, 0.15, 0.08, 0, 0, 0, Math.PI / 2));
      add(wpn, mesh(cyl(0.015, 0.015, 0.4, 6), M.gun, 0.85, 0, 0, 0, 0, Math.PI / 2));
      break;
    case 'baton':
      add(wpn, mesh(cyl(0.025, 0.025, 0.5, 8), M.gun, 0.15, 0, 0, 0, 0, Math.PI / 2));
      add(wpn, mesh(cyl(0.03, 0.03, 0.12, 8), glow(0xff3b4e, 3), 0.42, 0, 0, 0, 0, Math.PI / 2));
      break;
  }
  if (s.shield) {
    const sh = new THREE.Group();
    sh.position.set(0.42, 0.25, 0.05);
    torso.add(sh);
    add(sh, mesh(box(0.05, 1.15, 0.7), M.riot, 0, 0, 0));
    add(sh, mesh(box(0.06, 0.06, 0.72), M.darkSteel, 0, 0.55, 0));
    add(sh, mesh(box(0.06, 0.06, 0.72), M.darkSteel, 0, -0.55, 0));
    add(sh, mesh(box(0.055, 0.05, 0.4), glow(0xff3b4e, 2), 0.01, 0.42, 0));
    extra.shield = sh;
  }
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return {
    root, body, legL: legs[0], legR: legs[1], kneeL: knees[0], kneeR: knees[1], torso, armL: arms[0], armR: arms[1],
    accent: [accent, accentSoft], phase: 0, dead: -1, flinch: 0, meshes, holo: null, origMats: new Map(), extra,
  };
}

export function operative(kit: KitId, color: THREE.ColorRepresentation): Figure {
  return buildFigure({ ...KIT_STYLE[kit], accent: color });
}

export function enemyFigure(type: EnemyType): Figure {
  const st = ENEMY_STYLE[type] ?? ENEMY_STYLE.guard!;
  return buildFigure({ ...st, accent: 0xff3b4e });
}

/** Switch a figure between solid and hologram rendering (echoes). */
export function setHologram(f: Figure, color: THREE.ColorRepresentation | null): void {
  if (color === null) {
    if (!f.holo) return;
    for (const m of f.meshes) {
      const o = f.origMats.get(m);
      if (o) m.material = o;
      m.castShadow = true;
    }
    f.holo = null;
    return;
  }
  if (!f.holo) {
    f.holo = hologramMaterial(color);
    for (const m of f.meshes) {
      f.origMats.set(m, m.material);
      m.material = f.holo;
      m.castShadow = false;
    }
  }
  (f.holo.uniforms.uColor.value as THREE.Color).set(color);
}

/**
 * Animate a figure. speed in m/s, aimAngle in radians (world), t = clock time.
 * Facing: the body's local +X points along the aim direction.
 */
export function animateFigure(f: Figure, dt: number, speed: number, moveAngle: number, aimAngle: number, t: number, opts: { dodge?: boolean; stuck?: boolean } = {}): void {
  if (f.dead >= 0) {
    f.dead += dt;
    const k = Math.min(1, f.dead / 0.45);
    const e = 1 - Math.pow(1 - k, 3);
    f.body.rotation.z = -e * (Math.PI / 2) * 0.95; // fall backwards
    f.body.position.y = e * 0.15;
    f.legL.rotation.z = f.legR.rotation.z = 0.2 * e;
    return;
  }
  f.root.rotation.y = -aimAngle;
  const s = Math.min(1, speed / 5.5);
  f.phase += dt * (4 + speed * 1.7);
  const sw = Math.sin(f.phase) * 0.75 * s;
  // legs swing relative to the movement direction
  const rel = moveAngle - aimAngle;
  const fwd = Math.cos(rel);
  const side = Math.sin(rel);
  f.legL.rotation.z = sw * fwd;
  f.legR.rotation.z = -sw * fwd;
  f.legL.rotation.x = sw * side * 0.6;
  f.legR.rotation.x = -sw * side * 0.6;
  f.kneeL.rotation.z = -Math.max(0, Math.sin(f.phase)) * 0.9 * s;
  f.kneeR.rotation.z = -Math.max(0, -Math.sin(f.phase)) * 0.9 * s;
  f.body.position.y = Math.abs(Math.cos(f.phase)) * 0.04 * s;
  f.torso.rotation.x = Math.sin(f.phase) * 0.05 * s;
  // dodge: lean hard into the roll direction
  const lean = opts.dodge ? 0.55 : 0;
  f.body.rotation.z += (lean * -fwd - f.body.rotation.z) * Math.min(1, dt * 14);
  f.body.rotation.x += (lean * side - f.body.rotation.x) * Math.min(1, dt * 14);
  // hit flinch
  if (f.flinch > 0) {
    f.flinch -= dt;
    f.torso.rotation.z = Math.sin(f.flinch * 40) * 0.12;
  } else f.torso.rotation.z = 0.04 * Math.sin(t * 1.7); // breathing
  if (f.holo) {
    f.holo.uniforms.uTime.value = t;
    f.holo.uniforms.uGlitch.value = opts.stuck ? 1 : 0.15;
    if (opts.stuck) f.root.position.x += (Math.random() - 0.5) * 0.04;
  }
}

// --- machines -----------------------------------------------------------------------
export function drone(): { root: THREE.Group; rotors: THREE.Mesh[]; light: THREE.Mesh } {
  const root = new THREE.Group();
  const bodyM = mesh(box(0.34, 0.12, 0.34), M.armorDark, 0, 0, 0);
  root.add(bodyM);
  root.add(mesh(cyl(0.09, 0.12, 0.08, 12), M.gunLight, 0, -0.08, 0));
  const light = mesh(sph(0.05, 10, 8), glow(0xff3b4e, 4), 0, -0.13, 0);
  root.add(light);
  const rotors: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const x = Math.cos(a) * 0.32;
    const z = Math.sin(a) * 0.32;
    root.add(mesh(box(0.34, 0.03, 0.04), M.darkSteel, x / 2, 0.02, z / 2, 0, -a, 0));
    root.add(mesh(cyl(0.03, 0.03, 0.06, 8), M.gun, x, 0.04, z));
    const r = mesh(box(0.3, 0.005, 0.04), new THREE.MeshStandardMaterial({ color: 0x8090a0, transparent: true, opacity: 0.5, roughness: 0.4 }), x, 0.08, z);
    r.castShadow = false;
    root.add(r);
    rotors.push(r);
  }
  return { root, rotors, light };
}

export function turretModel(): { root: THREE.Group; head: THREE.Group; led: THREE.Mesh } {
  const root = new THREE.Group();
  root.add(mesh(cyl(0.42, 0.5, 0.25, 16), M.darkSteel, 0, 0.12, 0));
  root.add(mesh(cyl(0.16, 0.2, 0.7, 12), M.steel, 0, 0.55, 0));
  const head = new THREE.Group();
  head.position.y = 1.0;
  root.add(head);
  head.add(mesh(box(0.6, 0.34, 0.5), M.armorDark, 0, 0, 0));
  head.add(mesh(box(0.4, 0.06, 0.52), M.steel, -0.05, 0.2, 0));
  for (const z of [-0.09, 0.09]) head.add(mesh(cyl(0.045, 0.045, 0.7, 10), M.gun, 0.6, -0.02, z, 0, 0, Math.PI / 2));
  const led = mesh(box(0.04, 0.06, 0.3), glow(0xff3b4e, 4), 0.31, 0.06, 0);
  head.add(led);
  return { root, head, led };
}

export function cameraModel(): { root: THREE.Group; head: THREE.Group; led: THREE.Mesh } {
  const root = new THREE.Group();
  root.add(mesh(cyl(0.04, 0.04, 2.2, 8), M.steel, 0, 1.1, 0));
  const head = new THREE.Group();
  head.position.y = 2.25;
  root.add(head);
  head.add(mesh(box(0.42, 0.18, 0.2), new THREE.MeshStandardMaterial({ color: 0xd8dde4, roughness: 0.4, metalness: 0.3 }), 0.12, 0, 0));
  head.add(mesh(box(0.46, 0.04, 0.26), M.darkSteel, 0.12, 0.11, 0));
  head.add(mesh(cyl(0.07, 0.07, 0.04, 14), M.gun, 0.34, 0, 0, 0, 0, Math.PI / 2));
  const led = mesh(sph(0.03, 8, 6), glow(0xff3b4e, 5), 0.37, 0, 0);
  head.add(led);
  return { root, head, led };
}

// --- loot & props ----------------------------------------------------------------------
export function lootModel(type: LootType): THREE.Group {
  const g = new THREE.Group();
  switch (type) {
    case 'cash': {
      const paper = new THREE.MeshStandardMaterial({ color: 0x9bb08a, roughness: 0.8 });
      const band = new THREE.MeshStandardMaterial({ color: 0xffc83d, roughness: 0.5, emissive: 0xffc83d, emissiveIntensity: 0.6 });
      for (let i = 0; i < 3; i++) {
        g.add(mesh(box(0.34, 0.08, 0.17), paper, (i % 2) * 0.04, 0.05 + i * 0.085, (i - 1) * 0.02, 0, i * 0.2, 0));
        g.add(mesh(box(0.06, 0.085, 0.175), band, (i % 2) * 0.04, 0.05 + i * 0.085, (i - 1) * 0.02, 0, i * 0.2, 0));
      }
      break;
    }
    case 'chip': {
      g.add(mesh(box(0.22, 0.03, 0.14), new THREE.MeshStandardMaterial({ color: 0x0f3d2a, roughness: 0.5 }), 0, 0.1, 0));
      g.add(mesh(box(0.18, 0.032, 0.02), glow(0x4fa3ff, 3), 0, 0.1, 0.03));
      g.add(mesh(box(0.06, 0.04, 0.06), M.gun, -0.04, 0.12, -0.02));
      break;
    }
    case 'relic': {
      const gold = new THREE.MeshStandardMaterial({ color: 0xb36bff, metalness: 1, roughness: 0.25, emissive: 0x5a2a90, emissiveIntensity: 0.8 });
      g.add(mesh(cyl(0.12, 0.16, 0.1, 8), gold, 0, 0.05, 0));
      g.add(mesh(new THREE.ConeGeometry(0.1, 0.3, 8), gold, 0, 0.25, 0));
      g.add(mesh(sph(0.07, 12, 8), glow(0xb36bff, 4), 0, 0.44, 0));
      break;
    }
    case 'core': {
      const gold = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: 1, roughness: 0.22, emissive: 0x6a4a00, emissiveIntensity: 0.6 });
      g.add(mesh(cyl(0.34, 0.34, 0.38, 6), gold, 0, 0.3, 0));
      g.add(mesh(cyl(0.2, 0.2, 0.4, 6), glow(0xffc83d, 5), 0, 0.3, 0));
      const ring = mesh(new THREE.TorusGeometry(0.45, 0.02, 6, 32), glow(0xffc83d, 3), 0, 0.3, 0, Math.PI / 2);
      ring.name = 'ring';
      g.add(ring);
      break;
    }
  }
  return g;
}

export function pedestal(): THREE.Mesh {
  return mesh(cyl(0.5, 0.6, 0.12, 6), M.darkSteel, 0, 0.06, 0);
}

export function terminalModel(): { root: THREE.Group; screen: THREE.MeshStandardMaterial } {
  const root = new THREE.Group();
  root.add(mesh(box(0.8, 0.75, 0.55), new THREE.MeshStandardMaterial({ color: 0x2b313c, roughness: 0.6, metalness: 0.3 }), 0, 0.375, 0));
  root.add(mesh(box(0.05, 0.4, 0.55), M.darkSteel, -0.25, 0.95, 0));
  const screen = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x4fa3ff, emissiveIntensity: 2.2 });
  root.add(mesh(box(0.012, 0.32, 0.48), screen, -0.22, 0.97, 0));
  root.add(mesh(box(0.3, 0.02, 0.4), M.gunLight, 0.1, 0.76, 0)); // keyboard
  return { root, screen };
}

export function barrelModel(): THREE.Group {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0x8a1c16, roughness: 0.45, metalness: 0.6 });
  g.add(mesh(cyl(0.3, 0.3, 0.9, 18), red, 0, 0.45, 0));
  for (const y of [0.2, 0.7]) g.add(mesh(cyl(0.31, 0.31, 0.04, 18), M.darkSteel, 0, y, 0));
  g.add(mesh(cyl(0.31, 0.31, 0.12, 18), new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.5 }), 0, 0.45, 0));
  g.add(mesh(cyl(0.05, 0.05, 0.03, 8), M.steel, 0.12, 0.91, 0.05));
  return g;
}

export function chargeModel(): { root: THREE.Group; led: THREE.MeshStandardMaterial } {
  const root = new THREE.Group();
  root.add(mesh(box(0.26, 0.12, 0.18), new THREE.MeshStandardMaterial({ color: 0x3a3f2c, roughness: 0.8 }), 0, 0.06, 0));
  root.add(mesh(box(0.1, 0.03, 0.06), M.gun, 0.03, 0.135, 0));
  const led = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff3b4e, emissiveIntensity: 5 });
  root.add(mesh(sph(0.025, 8, 6), led, 0.08, 0.15, 0.05));
  return { root, led };
}

export function streetLamp(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(cyl(0.06, 0.09, 5.2, 10), M.darkSteel, 0, 2.6, 0));
  g.add(mesh(box(1.0, 0.07, 0.07), M.darkSteel, 0.5, 5.15, 0));
  g.add(mesh(box(0.45, 0.12, 0.25), M.darkSteel, 0.95, 5.08, 0));
  g.add(mesh(box(0.4, 0.03, 0.2), glow(0xffa64a, 6), 0.95, 5.01, 0));
  return g;
}

export function fluorescent(len = 1.6): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(box(len, 0.05, 0.16), M.darkSteel, 0, 0.03, 0));
  g.add(mesh(box(len * 0.95, 0.03, 0.08), glow(0xcfe6ff, 4), 0, -0.01, 0));
  return g;
}

export function crate(w = 1, h = 1, d = 1, m?: THREE.Material): THREE.Mesh {
  return mesh(box(w, h, d), m ?? M.armor, 0, h / 2, 0);
}

export function helicopter(): { root: THREE.Group; rotor: THREE.Group; tailRotor: THREE.Mesh; spot: THREE.Mesh } {
  const root = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color: 0x1c232e, roughness: 0.35, metalness: 0.6 });
  root.add(mesh(cap(0.75, 1.8), hull, 0, 1.3, 0, 0, 0, Math.PI / 2)).scale.set(1, 1, 0.85);
  root.add(mesh(sph(0.72, 16, 10), new THREE.MeshStandardMaterial({ color: 0x0c1a26, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.8 }), 1.15, 1.4, 0)).scale.set(1, 0.8, 0.85);
  root.add(mesh(box(3.2, 0.25, 0.25), hull, -2.6, 1.55, 0));
  root.add(mesh(box(0.5, 0.8, 0.06), hull, -4.1, 1.85, 0));
  const tailRotor = mesh(box(0.06, 0.9, 0.06), M.gunLight, -4.1, 1.9, 0.12);
  root.add(tailRotor);
  for (const z of [-0.7, 0.7]) {
    root.add(mesh(box(2.4, 0.06, 0.08), M.darkSteel, 0, 0.12, z));
    root.add(mesh(box(0.06, 0.5, 0.06), M.darkSteel, 0.6, 0.38, z));
    root.add(mesh(box(0.06, 0.5, 0.06), M.darkSteel, -0.6, 0.38, z));
  }
  root.add(mesh(cyl(0.12, 0.12, 0.35, 10), M.darkSteel, 0, 2.2, 0));
  const rotor = new THREE.Group();
  rotor.position.y = 2.4;
  root.add(rotor);
  for (let i = 0; i < 4; i++) rotor.add(mesh(box(5.2, 0.03, 0.22), new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.5, transparent: true, opacity: 0.85 }), 0, 0, 0, 0, (i * Math.PI) / 2, 0));
  const spot = mesh(sph(0.06, 8, 6), glow(0x3dff8a, 6), 1.7, 1.0, 0);
  root.add(spot);
  root.add(mesh(sph(0.05, 8, 6), glow(0xff3b4e, 6), -4.1, 2.3, 0));
  return { root, rotor, tailRotor, spot };
}

export { M as MATERIALS };

// Procedurally modeled 3D assets: operatives and enemies (gfx/soldier.ts, with
// weapons from gfx/weapons.ts), drones, turrets, cameras, loot, terminals, barrels,
// lamps and the extraction helicopter. Figures are rigged with simple pivots and
// animated procedurally (walk cycle, dodge lean, hit flinch, death fall); echoes swap
// to a hologram shader.
import * as THREE from 'three';
import type { EnemyType, LootType } from '../../core/level';
import type { KitId } from '../../core/types';
import { glow, hologramMaterial, type Figure } from './common';
import { ENEMY_LOOK, KIT_LOOK, buildSoldier } from './soldier';

export { glow, hologramMaterial, type Figure };

// materials for machines and props
const M = {
  fabric: new THREE.MeshStandardMaterial({ color: 0x2a3342, roughness: 0.85 }),
  armor: new THREE.MeshStandardMaterial({ color: 0x55627a, roughness: 0.5, metalness: 0.3 }),
  armorDark: new THREE.MeshStandardMaterial({ color: 0x343c4c, roughness: 0.45, metalness: 0.35 }),
  gun: new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.38, metalness: 0.85 }),
  gunLight: new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.45, metalness: 0.8 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x5a6270, roughness: 0.35, metalness: 0.9 }),
  darkSteel: new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.4, metalness: 0.85 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.95 }),
};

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

export function operative(kit: KitId, color: THREE.ColorRepresentation): Figure {
  return buildSoldier({ ...KIT_LOOK[kit], accent: color });
}

/** An enemy soldier; `seed` picks its generated face (e.g. the enemy's id). */
export function enemyFigure(type: EnemyType, seed = type.length * 37 + type.charCodeAt(0)): Figure {
  return buildSoldier({ ...(ENEMY_LOOK[type] ?? ENEMY_LOOK.guard), accent: 0xff3b4e, faceSeed: 1000 + seed * 7 });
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
/** Reset a figure from its death pose to standing. */
/** Raise the weapon toward high ready (k = 0: on target, 1: muzzle up), e.g. when facing a wall. */
export function setTuck(f: Figure, k: number): void {
  const rig = f.extra.rig;
  if (rig) rig.rotation.z = k * 1.15;
}

export function reviveFigure(f: Figure): void {
  f.dead = -1;
  f.flinch = 0;
  f.body.rotation.set(0, 0, 0);
  f.body.position.set(0, 0, 0);
}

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
  // combat stance when standing (feet apart, lead foot forward, soft knees), blended out while running
  const st = 1 - s;
  f.legL.rotation.z = sw * fwd + 0.2 * st;
  f.legR.rotation.z = -sw * fwd - 0.12 * st;
  f.legL.rotation.x = sw * side * 0.6 + 0.07 * st;
  f.legR.rotation.x = -sw * side * 0.6 - 0.07 * st;
  f.kneeL.rotation.z = -Math.max(0, Math.sin(f.phase)) * 0.9 * s - 0.22 * st;
  f.kneeR.rotation.z = -Math.max(0, -Math.sin(f.phase)) * 0.9 * s - 0.12 * st;
  f.body.position.y = Math.abs(Math.cos(f.phase)) * 0.04 * s - 0.035 * st;
  f.torso.rotation.x = Math.sin(f.phase) * 0.05 * s;
  // dodge: lean hard into the roll direction
  const lean = opts.dodge ? 0.55 : 0;
  f.body.rotation.z += (lean * -fwd - f.body.rotation.z) * Math.min(1, dt * 14);
  f.body.rotation.x += (lean * side - f.body.rotation.x) * Math.min(1, dt * 14);
  // hit flinch
  if (f.flinch > 0) {
    f.flinch -= dt;
    f.torso.rotation.z = -0.1 + Math.sin(f.flinch * 40) * 0.12;
  } else f.torso.rotation.z = -0.1 - 0.06 * s + 0.02 * Math.sin(t * 1.7); // lean into the weapon, breathing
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

// white powder-coated batten housing, lifted by the hall's bounce light
let battenMat: THREE.MeshStandardMaterial | null = null;

/**
 * A hanging fluorescent batten. Seen from the top-down camera only its top shows, so a dark
 * housing read as a black bar floating over the floor: the housing is pale, the opal diffuser
 * stands a little proud of it on every side (a glowing outline from above) and two thin wires
 * show that it hangs. It casts no shadow: indoors there is no moonlight to cast one.
 */
export function fluorescent(len = 1.6): THREE.Group {
  const g = new THREE.Group();
  battenMat ??= new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 0.45, metalness: 0.15, emissive: 0xcfd8e4, emissiveIntensity: 0.3 });
  g.add(mesh(box(len, 0.05, 0.12), battenMat, 0, 0.035, 0));
  g.add(mesh(box(len + 0.04, 0.03, 0.17), glow(0xcfe6ff, 4), 0, -0.005, 0));
  for (const s of [-1, 1]) g.add(mesh(cyl(0.006, 0.006, 1.4, 4), M.darkSteel, s * len * 0.38, 0.76, 0));
  g.traverse((o) => (o.castShadow = false));
  return g;
}

export function crate(w = 1, h = 1, d = 1, m?: THREE.Material): THREE.Mesh {
  return mesh(box(w, h, d), m ?? M.armor, 0, h / 2, 0);
}

export function helicopter(): { root: THREE.Group; rotor: THREE.Group; tailRotor: THREE.Mesh; spot: THREE.Mesh } {
  const root = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color: 0x1c232e, roughness: 0.35, metalness: 0.6 });
  const fuselage = mesh(cap(0.75, 1.8), hull, 0, 1.3, 0, 0, 0, Math.PI / 2);
  fuselage.scale.set(1, 1, 0.85);
  root.add(fuselage);
  const canopy = mesh(sph(0.72, 16, 10), new THREE.MeshStandardMaterial({ color: 0x0c1a26, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.8 }), 1.15, 1.4, 0);
  canopy.scale.set(1, 0.8, 0.85);
  root.add(canopy);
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

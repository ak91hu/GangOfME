// Procedural firearms built from real component shapes (receivers, rails, handguards,
// barrels, muzzle devices, magazines, grips, stocks, optics). Dimensions are in metres.
// Local space: +X toward the muzzle, +Y up, +Z to the right; the firing hand's grip is
// at the origin. Each builder returns the support-hand position and the muzzle point.
import * as THREE from 'three';
import { M, extrude, glow, limb, mesh, rbox, tubeX } from './common';

export type WeaponKind = 'carbine' | 'smg' | 'shotgun' | 'lmg' | 'pistol' | 'arcPistol' | 'sniper' | 'baton' | 'rifle';

export interface Weapon {
  group: THREE.Group;
  fore: THREE.Vector3 | null; // support hand (null = one-handed)
  muzzle: THREE.Vector3;
  /** Where the firing hand sits on the grip (relative to the origin). */
  grip: THREE.Vector3;
}

/** Picatinny rail: a base strip with cross slots. */
function rail(g: THREE.Group, x0: number, x1: number, y: number, w = 0.022): void {
  g.add(mesh(rbox(x1 - x0, 0.008, w, 0.002), M.gunMetal, (x0 + x1) / 2, y, 0));
  for (let x = x0 + 0.006; x < x1 - 0.004; x += 0.01) g.add(mesh(new THREE.BoxGeometry(0.005, 0.006, w + 0.002), M.gunMetal, x, y + 0.006, 0));
}

/** Pistol grip with a forward rake and finger grooves. */
function pistolGrip(g: THREE.Group, mat: THREE.Material, x = 0, y = 0, scale = 1): void {
  const s = scale;
  g.add(mesh(extrude([[0.02 * s, 0], [-0.02 * s, 0], [-0.045 * s, -0.1 * s], [-0.028 * s, -0.112 * s], [0.002 * s, -0.106 * s], [0.004 * s, -0.07 * s], [0.012 * s, -0.05 * s], [0.008 * s, -0.03 * s]], 0.03 * s, 0.004), mat, x, y, 0));
}

/** Trigger guard loop. */
function triggerGuard(g: THREE.Group, x: number, y: number): void {
  g.add(mesh(rbox(0.06, 0.006, 0.012, 0.002), M.gunMetal, x + 0.03, y - 0.03, 0));
  g.add(mesh(rbox(0.006, 0.03, 0.012, 0.002), M.gunMetal, x + 0.058, y - 0.015, 0));
  g.add(mesh(new THREE.BoxGeometry(0.004, 0.018, 0.005), M.gunSteel, x + 0.025, y - 0.012, 0));
}

/** Curved box magazine profile (AR / AK style); `ribs` adds polymer grip ribs low on the body. */
function curvedMag(g: THREE.Group, mat: THREE.Material, x: number, y: number, len = 0.18, w = 0.026, curve = 0.03, ribs = false): void {
  g.add(mesh(extrude([[0, 0], [0.062, 0], [0.062 + curve, -len], [curve + 0.006, -len - 0.012]], w, 0.003), mat, x, y, 0));
  g.add(mesh(rbox(0.074, 0.014, w + 0.006, 0.004), M.polymer, x + 0.034 + curve, y - len - 0.005, 0)); // flared base plate
  if (ribs) {
    // grip ribs square to the curved body, standing proud of both sides
    const a = Math.atan2(curve, len);
    for (const f of [0.5, 0.6, 0.7, 0.8]) g.add(mesh(new THREE.BoxGeometry(0.05, 0.005, w + 0.004), mat, x + 0.031 + curve * f + 0.003, y - len * f, 0, 0, 0, a));
    g.add(mesh(new THREE.BoxGeometry(0.006, len * 0.5, w + 0.002), M.polymer, x + 0.004 + curve * 0.25, y - len * 0.25, 0, 0, 0, a)); // rear spine
  }
}

/** Red-dot / holographic sight on a riser. */
function redDot(g: THREE.Group, x: number, y: number): void {
  g.add(mesh(rbox(0.05, 0.018, 0.026, 0.003), M.gunMetal, x, y + 0.009, 0));
  g.add(mesh(tubeX(0.019, 0.055, 16), M.gunMetal, x, y + 0.04, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.002, 16).rotateZ(Math.PI / 2), M.glass, x + 0.028, y + 0.04, 0));
  g.add(mesh(new THREE.SphereGeometry(0.0025, 6, 4), glow(0xff2a3a, 6), x + 0.02, y + 0.04, 0));
  g.add(mesh(rbox(0.012, 0.014, 0.01, 0.002), M.gunMetal, x - 0.005, y + 0.04, 0.022)); // brightness knob
}

/** Long-range scope with bells, turrets and lens glint. */
function scope(g: THREE.Group, x: number, y: number, len = 0.32): void {
  g.add(mesh(tubeX(0.016, len, 16), M.gunMetal, x, y, 0));
  g.add(mesh(tubeX(0.028, 0.07, 18, 0.016), M.gunMetal, x + len / 2 + 0.02, y, 0)); // objective bell
  g.add(mesh(tubeX(0.02, 0.06, 18, 0.016), M.gunMetal, x - len / 2 - 0.015, y, 0)); // eyepiece
  g.add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.002, 18).rotateZ(Math.PI / 2), M.glass, x + len / 2 + 0.056, y, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 12), M.gunMetal, x, y + 0.028, 0)); // elevation turret
  g.add(mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 12).rotateX(Math.PI / 2), M.gunMetal, x, y, 0.028)); // windage
  for (const dx of [-0.08, 0.08]) g.add(mesh(rbox(0.022, 0.03, 0.03, 0.004), M.gunMetal, x + dx, y - 0.025, 0)); // rings
}

/** M4-style carbine (operatives' default and guards' rifle). */
function carbine(furniture: THREE.Material, short = false): Weapon {
  const g = new THREE.Group();
  const bl = short ? 0.1 : 0.16;
  // lower + upper receiver
  g.add(mesh(rbox(0.19, 0.055, 0.032, 0.006), M.gunMetal, 0.06, 0.03, 0));
  g.add(mesh(rbox(0.21, 0.05, 0.034, 0.006), M.gunMetal, 0.075, 0.075, 0));
  g.add(mesh(rbox(0.03, 0.022, 0.012, 0.003), M.gunMetal, 0.12, 0.07, 0.022)); // ejection port cover
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 10).rotateX(Math.PI / 2), M.gunMetal, 0.17, 0.08, 0.02)); // forward assist
  rail(g, -0.02, 0.17, 0.103);
  // free-float handguard with M-LOK slots
  g.add(mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.27, 8).rotateZ(-Math.PI / 2), furniture, 0.31, 0.073, 0));
  for (let i = 0; i < 4; i++) for (const z of [-0.0235, 0.0235]) g.add(mesh(new THREE.BoxGeometry(0.035, 0.008, 0.002), M.polymer, 0.22 + i * 0.06, 0.073, z));
  rail(g, 0.18, 0.44, 0.1, 0.02);
  // barrel, gas block, muzzle brake
  g.add(mesh(tubeX(0.0085, bl + 0.06), M.gunSteel, 0.445 + (bl + 0.06) / 2 - 0.03, 0.073, 0));
  g.add(mesh(tubeX(0.013, 0.05, 6), M.gunMetal, 0.475 + bl, 0.073, 0));
  for (let i = 0; i < 3; i++) g.add(mesh(new THREE.BoxGeometry(0.006, 0.003, 0.028), M.rubber, 0.46 + bl + i * 0.012, 0.087, 0));
  // magazine, grip, trigger guard
  curvedMag(g, M.mag, 0.075, 0.005, 0.16, 0.024, 0.025, true);
  g.add(mesh(rbox(0.075, 0.03, 0.03, 0.004), M.gunMetal, 0.11, 0.005, 0)); // magwell
  pistolGrip(g, furniture, 0.0, 0.01);
  triggerGuard(g, 0.02, 0.02);
  // buffer tube + collapsible stock
  g.add(mesh(tubeX(0.015, 0.16), M.gunMetal, -0.1, 0.075, 0));
  g.add(mesh(extrude([[-0.06, 0.1], [0.0, 0.1], [0.0, 0.055], [-0.06, 0.01], [-0.11, -0.005], [-0.12, 0.1]], 0.04, 0.005), furniture, -0.1, 0.0, 0));
  g.add(mesh(rbox(0.012, 0.11, 0.042, 0.004), M.rubber, -0.226, 0.045, 0)); // butt pad
  // charging handle, optic, back-up sight, vertical grip, weapon light
  g.add(mesh(rbox(0.02, 0.01, 0.05, 0.002), M.gunMetal, -0.01, 0.1, 0));
  redDot(g, 0.06, 0.11);
  g.add(mesh(rbox(0.02, 0.03, 0.015, 0.003), M.gunMetal, 0.42, 0.12, 0)); // front BUIS
  g.add(mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.07, 10), furniture, 0.33, 0.02, 0)); // vertical grip
  g.add(mesh(tubeX(0.012, 0.07, 12), M.gunMetal, 0.36, 0.073, -0.034)); // weapon light
  g.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.002, 12).rotateZ(Math.PI / 2), glow(0xdfefff, 2), 0.396, 0.073, -0.034));
  // fine detail: IR laser module on the top rail with its two apertures
  // and a slack two-point sling on the outer side between the front and rear swivels
  g.add(mesh(rbox(0.05, 0.022, 0.03, 0.004), furniture, 0.355, 0.12, 0));
  for (const z of [-0.007, 0.007]) g.add(mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.004, 8).rotateZ(Math.PI / 2), M.gunSteel, 0.381, 0.12, z));
  const sl = [new THREE.Vector3(0.43, 0.055, 0.028), new THREE.Vector3(0.27, -0.03, 0.032), new THREE.Vector3(0.02, -0.065, 0.034), new THREE.Vector3(-0.17, 0.035, 0.026)];
  for (let i = 0; i < 3; i++) g.add(limb(sl[i], sl[i + 1], 0.005, 0.005, M.rubber));
  for (const p of [sl[0], sl[3]]) g.add(mesh(new THREE.TorusGeometry(0.008, 0.002, 4, 10), M.gunSteel, p.x, p.y, p.z)); // swivels
  return { group: g, fore: new THREE.Vector3(0.33, 0.0, 0), muzzle: new THREE.Vector3(0.5 + bl, 0.073, 0), grip: new THREE.Vector3(0, -0.035, 0) };
}

/** Integrally suppressed SMG (MP5SD-like) with a folding stock. */
function smg(): Weapon {
  const g = new THREE.Group();
  g.add(mesh(tubeX(0.026, 0.26, 14), M.gunMetal, 0.08, 0.07, 0)); // receiver tube
  g.add(mesh(rbox(0.2, 0.035, 0.03, 0.005), M.gunMetal, 0.06, 0.035, 0)); // lower
  g.add(mesh(tubeX(0.028, 0.22, 16), M.gunMetal, 0.32, 0.07, 0)); // suppressor
  for (let i = 0; i < 3; i++) g.add(mesh(tubeX(0.029, 0.004, 16), M.gunSteel, 0.24 + i * 0.07, 0.07, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 10).rotateX(Math.PI / 2), M.gunMetal, 0.17, 0.095, 0.012)); // cocking tube
  g.add(mesh(rbox(0.11, 0.04, 0.04, 0.008), M.polymer, 0.19, 0.04, 0)); // handguard
  curvedMag(g, M.gunMetal, 0.08, 0.02, 0.13, 0.022, 0.04);
  pistolGrip(g, M.polymer, 0.0, 0.025);
  triggerGuard(g, 0.02, 0.035);
  // folded stock struts along the left side
  for (const y of [0.05, 0.085]) g.add(mesh(rbox(0.22, 0.008, 0.008, 0.002), M.gunMetal, 0.02, y, -0.035));
  g.add(mesh(rbox(0.01, 0.05, 0.03, 0.003), M.rubber, -0.09, 0.068, -0.035));
  rail(g, 0.0, 0.14, 0.1, 0.018);
  redDot(g, 0.05, 0.105);
  return { group: g, fore: new THREE.Vector3(0.19, 0.02, 0), muzzle: new THREE.Vector3(0.43, 0.07, 0), grip: new THREE.Vector3(0, -0.025, 0) };
}

/** Pump-action breaching shotgun with a side saddle of shells. */
function shotgun(): Weapon {
  const g = new THREE.Group();
  g.add(mesh(rbox(0.21, 0.065, 0.036, 0.007), M.gunMetal, 0.06, 0.06, 0)); // receiver
  g.add(mesh(tubeX(0.012, 0.44), M.gunMetal, 0.39, 0.085, 0)); // barrel
  g.add(mesh(tubeX(0.014, 0.36), M.gunMetal, 0.35, 0.052, 0)); // magazine tube
  g.add(mesh(tubeX(0.02, 0.05, 8), M.gunSteel, 0.62, 0.085, 0)); // breaching muzzle with teeth
  for (let i = 0; i < 4; i++) g.add(mesh(new THREE.BoxGeometry(0.012, 0.008, 0.008), M.gunSteel, 0.65, 0.085 + Math.sin((i * Math.PI) / 2) * 0.02, Math.cos((i * Math.PI) / 2) * 0.02));
  // ribbed pump forend
  g.add(mesh(tubeX(0.024, 0.16, 12), M.polymer, 0.3, 0.055, 0));
  for (let i = 0; i < 6; i++) g.add(mesh(tubeX(0.026, 0.008, 12), M.polymer, 0.24 + i * 0.025, 0.055, 0));
  // stock with a pistol grip
  pistolGrip(g, M.polymer, 0.0, 0.03);
  triggerGuard(g, 0.02, 0.04);
  g.add(mesh(extrude([[-0.03, 0.09], [0.0, 0.09], [0.0, 0.04], [-0.07, 0.02], [-0.26, 0.0], [-0.27, 0.075], [-0.2, 0.09]], 0.038, 0.006), M.polymer, 0, 0, 0));
  g.add(mesh(rbox(0.014, 0.1, 0.042, 0.004), M.rubber, -0.27, 0.042, 0));
  // side saddle with shells
  g.add(mesh(rbox(0.09, 0.045, 0.01, 0.003), M.polymer, 0.04, 0.065, -0.024));
  for (let i = 0; i < 5; i++) {
    g.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.045, 10), M.shellRed, 0.005 + i * 0.018, 0.065, -0.034));
    g.add(mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.008, 10), M.brass, 0.005 + i * 0.018, 0.042, -0.034));
  }
  g.add(mesh(rbox(0.025, 0.012, 0.03, 0.003), M.gunMetal, 0.08, 0.098, 0)); // ghost ring sight
  g.add(mesh(rbox(0.008, 0.014, 0.006, 0.002), M.gunMetal, 0.58, 0.103, 0));
  return { group: g, fore: new THREE.Vector3(0.3, 0.025, 0), muzzle: new THREE.Vector3(0.66, 0.085, 0), grip: new THREE.Vector3(0, -0.02, 0) };
}

/** Belt-fed light machine gun with a box magazine, perforated shroud and folded bipod. */
function lmg(): Weapon {
  const g = new THREE.Group();
  g.add(mesh(rbox(0.3, 0.08, 0.05, 0.008), M.gunMetal, 0.08, 0.07, 0)); // receiver
  g.add(mesh(rbox(0.16, 0.025, 0.054, 0.005), M.gunMetal, 0.1, 0.122, 0)); // feed cover
  g.add(mesh(tubeX(0.032, 0.26, 12), M.gunMetal, 0.36, 0.075, 0)); // heat shroud
  for (let i = 0; i < 5; i++) for (const z of [-0.031, 0.031]) g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 8).rotateX(Math.PI / 2), M.rubber, 0.27 + i * 0.045, 0.075, z));
  g.add(mesh(tubeX(0.012, 0.22), M.gunSteel, 0.58, 0.075, 0)); // barrel
  g.add(mesh(tubeX(0.018, 0.05, 6), M.gunMetal, 0.71, 0.075, 0)); // flash hider
  // carry handle
  g.add(mesh(rbox(0.12, 0.012, 0.016, 0.004), M.polymer, 0.33, 0.15, 0));
  for (const x of [0.28, 0.38]) g.add(mesh(rbox(0.012, 0.04, 0.012, 0.003), M.gunMetal, x, 0.127, 0));
  // box magazine + belt into the feed tray
  g.add(mesh(rbox(0.12, 0.13, 0.09, 0.008), M.mag, 0.12, -0.04, -0.045));
  g.add(mesh(rbox(0.124, 0.012, 0.094, 0.004), M.polymer, 0.12, -0.1, -0.045)); // box base
  g.add(mesh(rbox(0.03, 0.02, 0.01, 0.003), M.polymer, 0.12, -0.02, -0.093)); // latch
  for (let i = 0; i < 6; i++) g.add(mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.03, 6), M.brass, 0.08 + i * 0.012, 0.035 + Math.sin(i * 0.5) * 0.004, -0.04));
  // folded bipod
  for (const z of [-0.012, 0.012]) g.add(mesh(tubeX(0.006, 0.2), M.gunMetal, 0.46, 0.035, z));
  pistolGrip(g, M.polymer, 0.0, 0.03, 1.1);
  triggerGuard(g, 0.02, 0.04);
  // skeleton stock
  g.add(mesh(extrude([[-0.02, 0.1], [0.0, 0.1], [0.0, 0.04], [-0.2, 0.03], [-0.25, -0.02], [-0.27, -0.02], [-0.27, 0.1]], 0.04, 0.006), M.polymer, -0.07, 0, 0));
  g.add(mesh(rbox(0.014, 0.13, 0.044, 0.004), M.rubber, -0.34, 0.04, 0));
  rail(g, -0.04, 0.2, 0.136, 0.02);
  redDot(g, 0.02, 0.14);
  return { group: g, fore: new THREE.Vector3(0.33, 0.135, -0.005), muzzle: new THREE.Vector3(0.74, 0.075, 0), grip: new THREE.Vector3(0, -0.02, 0) };
}

/** Polymer-frame pistol; the Tech's variant carries arc coils and a capacitor. */
function pistol(arc: boolean): Weapon {
  const g = new THREE.Group();
  g.add(mesh(rbox(0.19, 0.032, 0.026, 0.005), M.gunMetal, 0.055, 0.075, 0)); // slide
  for (let i = 0; i < 6; i++) g.add(mesh(new THREE.BoxGeometry(0.002, 0.024, 0.027), M.rubber, -0.025 + i * 0.006, 0.077, 0)); // serrations
  g.add(mesh(rbox(0.16, 0.025, 0.024, 0.004), M.polymer, 0.045, 0.048, 0)); // frame
  g.add(mesh(extrude([[0.012, 0.04], [-0.03, 0.04], [-0.048, -0.06], [-0.01, -0.065], [0.008, -0.01]], 0.028, 0.004), M.polymer, 0, 0, 0));
  triggerGuard(g, 0.0, 0.045);
  g.add(mesh(rbox(0.008, 0.008, 0.006, 0.002), M.gunMetal, 0.14, 0.095, 0)); // front sight
  if (arc) {
    for (let i = 0; i < 3; i++) g.add(mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 16).rotateY(Math.PI / 2), glow(0x4fd0ff, 4), 0.11 + i * 0.03, 0.075, 0));
    g.add(mesh(tubeX(0.008, 0.11), M.gunSteel, 0.17, 0.075, 0));
    g.add(mesh(rbox(0.05, 0.02, 0.03, 0.004), glow(0x4fd0ff, 2), 0.03, 0.035, 0.02));
  }
  return { group: g, fore: new THREE.Vector3(-0.01, -0.04, -0.02), muzzle: new THREE.Vector3(arc ? 0.23 : 0.15, 0.075, 0), grip: new THREE.Vector3(-0.015, -0.01, 0) };
}

/** Bolt-action precision rifle in a chassis, with a scope and a folded bipod. */
function sniper(): Weapon {
  const g = new THREE.Group();
  g.add(mesh(rbox(0.26, 0.06, 0.036, 0.006), M.gunMetal, 0.07, 0.06, 0)); // action
  g.add(mesh(rbox(0.3, 0.045, 0.05, 0.008), M.fde, 0.12, 0.025, 0)); // chassis
  g.add(mesh(tubeX(0.016, 0.62, 10, 0.011), M.gunMetal, 0.51, 0.065, 0)); // tapered barrel
  for (let i = 0; i < 6; i++) g.add(mesh(new THREE.BoxGeometry(0.06, 0.002, 0.034), M.rubber, 0.3 + i * 0.07, 0.065, 0)); // flutes (dark lines)
  g.add(mesh(rbox(0.06, 0.03, 0.04, 0.005), M.gunMetal, 0.84, 0.065, 0)); // muzzle brake
  for (const z of [-0.021, 0.021]) for (let i = 0; i < 3; i++) g.add(mesh(new THREE.BoxGeometry(0.008, 0.016, 0.002), M.rubber, 0.825 + i * 0.015, 0.065, z));
  g.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6).rotateX(Math.PI / 2), M.gunSteel, 0.02, 0.07, 0.035)); // bolt handle
  g.add(mesh(new THREE.SphereGeometry(0.01, 10, 8), M.gunSteel, 0.02, 0.07, 0.062));
  g.add(mesh(rbox(0.06, 0.08, 0.026, 0.004), M.mag, 0.12, -0.02, 0)); // magazine
  pistolGrip(g, M.fde, 0.0, 0.01);
  triggerGuard(g, 0.02, 0.02);
  g.add(mesh(extrude([[-0.02, 0.085], [0.0, 0.085], [0.0, 0.03], [-0.25, 0.02], [-0.3, -0.03], [-0.32, -0.03], [-0.32, 0.12], [-0.12, 0.11]], 0.042, 0.006), M.fde, -0.02, 0, 0));
  g.add(mesh(rbox(0.014, 0.15, 0.046, 0.004), M.rubber, -0.345, 0.045, 0));
  for (const z of [-0.012, 0.012]) g.add(mesh(tubeX(0.006, 0.22), M.gunMetal, 0.36, 0.0, z)); // folded bipod
  scope(g, 0.08, 0.14, 0.3);
  return { group: g, fore: new THREE.Vector3(0.28, 0.01, 0), muzzle: new THREE.Vector3(0.88, 0.065, 0), grip: new THREE.Vector3(0, -0.035, 0) };
}

/** Telescopic stun baton with a rubber grip and electrodes. */
function baton(): Weapon {
  const g = new THREE.Group();
  g.add(mesh(tubeX(0.016, 0.14, 12), M.rubber, 0.0, 0, 0));
  for (let i = 0; i < 5; i++) g.add(mesh(tubeX(0.017, 0.006, 12), M.polymer, -0.05 + i * 0.025, 0, 0));
  g.add(mesh(tubeX(0.011, 0.22, 10), M.gunSteel, 0.18, 0, 0));
  g.add(mesh(tubeX(0.008, 0.16, 10), M.gunSteel, 0.36, 0, 0));
  g.add(mesh(new THREE.SphereGeometry(0.014, 10, 8), M.gunSteel, 0.44, 0, 0));
  for (const z of [-0.008, 0.008]) g.add(mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.02, 4).rotateZ(Math.PI / 2), glow(0x8fd8ff, 6), 0.455, 0, z));
  return { group: g, fore: null, muzzle: new THREE.Vector3(0.46, 0, 0), grip: new THREE.Vector3(0, 0, 0) };
}

export function buildWeapon(kind: WeaponKind, furniture: THREE.Material = M.polymer): Weapon {
  switch (kind) {
    case 'carbine':
      return carbine(furniture, true);
    case 'rifle':
      return carbine(M.polymer, false);
    case 'smg':
      return smg();
    case 'shotgun':
      return shotgun();
    case 'lmg':
      return lmg();
    case 'pistol':
      return pistol(false);
    case 'arcPistol':
      return pistol(true);
    case 'sniper':
      return sniper();
    case 'baton':
      return baton();
  }
}

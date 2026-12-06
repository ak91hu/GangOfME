// Procedural soldiers: anatomically proportioned bodies in ripstop uniforms, plate
// carriers with magazine / admin / radio pouches, FAST-style helmets with rails,
// headsets and NVG mounts (or hoods, caps, boonie hats, heavy faceplates), gloves,
// knee pads and boots with soles. Both arms are solved with two-bone IK onto the
// weapon's grip and support hand, so every figure actually holds its gun.
import * as THREE from 'three';
import { M, cloth, gear, ik, limb, mergeStatic, mesh, rbox, sph, v3, type Figure } from './common';
import * as TX from './textures';
import { buildWeapon, type WeaponKind } from './weapons';

export interface SoldierStyle {
  uniform: number; // jacket / sleeves
  pants: number;
  plate: number; // plate carrier and pouches
  helmet: 'fast' | 'hood' | 'heavy' | 'visor' | 'cap' | 'boonie';
  helmetColor: number;
  pack: 'charges' | 'none' | 'ammo' | 'antenna' | 'radio' | 'hydration';
  weapon: WeaponKind;
  furniture?: 'fde' | 'black';
  hold: 'shoulder' | 'hip' | 'pistol' | 'onehand' | 'shield';
  bulk: number;
  heavy?: boolean; // shoulder / neck / groin armor
  ghillie?: boolean;
  enemy?: boolean;
  accent: THREE.ColorRepresentation;
}

const SCALE = 1.22; // larger than life so silhouettes read from the top-down camera

/** Fresh emissive material per figure (its color is animated per unit). */
function accentMat(color: THREE.ColorRepresentation, intensity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(color), emissiveIntensity: intensity, roughness: 0.4 });
}

export function buildSoldier(s: SoldierStyle): Figure {
  const rim = s.enemy ? 0xa05060 : 0x5f7fb0;
  const U = cloth(s.uniform, rim);
  const P = cloth(s.pants, rim);
  const G = gear(s.plate, 0.75, 0.05, rim);
  const H = gear(s.helmetColor, 0.55, 0.15, rim);
  const accent = accentMat(s.accent, 3.2);
  const accentSoft = accentMat(s.accent, 1.4);
  const glowLens = new THREE.MeshStandardMaterial({ color: 0x401008, emissive: 0xff5a22, emissiveIntensity: 1.4, roughness: 0.1, metalness: 0.4 });
  const b = s.bulk;

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(SCALE);
  root.add(body);
  const extra: Record<string, THREE.Object3D> = {};

  // --- legs: hip pivot → thigh → knee pivot → shin → boot ------------------------------------
  const legs: THREE.Group[] = [];
  const knees: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0, 0.93, side * 0.1 * b);
    body.add(hip);
    hip.add(limb(v3(0, 0.02, 0), v3(0.03, -0.43, 0), 0.112, 0.078, P, 14));
    hip.add(mesh(sph(0.112, 14, 10), P, 0, 0.02, 0)); // hip joint
    hip.add(mesh(rbox(0.05, 0.11, 0.035, 0.012), P, 0.0, -0.2, side * 0.075)); // cargo pocket
    hip.add(mesh(rbox(0.054, 0.012, 0.04, 0.004), M.webbing, 0.0, -0.14, side * 0.078)); // pocket flap
    if (side === 1 && s.hold !== 'pistol' && !s.enemy) {
      // drop-leg holster with a sidearm
      hip.add(mesh(rbox(0.06, 0.15, 0.04, 0.012), G, 0.0, -0.12, 0.1));
      hip.add(mesh(rbox(0.035, 0.05, 0.03, 0.006), M.polymer, -0.012, -0.02, 0.1));
      hip.add(mesh(rbox(0.012, 0.09, 0.08, 0.003), M.webbing, 0.0, -0.06, 0.07));
    }
    const knee = new THREE.Group();
    knee.position.set(0.03, -0.44, 0);
    hip.add(knee);
    knee.add(mesh(rbox(0.05, 0.11, 0.1, 0.022), G, 0.06, 0.0, 0)); // knee pad
    knee.add(mesh(rbox(0.012, 0.02, 0.105, 0.004), M.webbing, 0.05, -0.04, 0));
    knee.add(mesh(sph(0.078, 12, 8), P, 0, 0, 0));
    knee.add(limb(v3(0, 0, 0), v3(-0.02, -0.36, 0), 0.076, 0.058, P, 14));
    knee.add(mesh(new THREE.CylinderGeometry(0.054, 0.058, 0.15, 12), M.boot, -0.02, -0.37, 0)); // boot shaft
    knee.add(mesh(rbox(0.25, 0.085, 0.1, 0.03), M.boot, 0.045, -0.44, 0)); // foot
    knee.add(mesh(rbox(0.26, 0.025, 0.106, 0.008), M.sole, 0.045, -0.487, 0)); // sole
    knee.add(mesh(rbox(0.09, 0.012, 0.03, 0.003), M.webbing, 0.06, -0.39, 0)); // laces
    legs.push(hip);
    knees.push(knee);
  }

  // --- torso ---------------------------------------------------------------------------------
  const torso = new THREE.Group();
  torso.position.set(0, 0.95, 0);
  body.add(torso);
  torso.add(mesh(rbox(0.23, 0.19, 0.36 * b, 0.07), P, 0, 0.02, 0)); // hips
  torso.add(mesh(rbox(0.215, 0.05, 0.335 * b, 0.015), M.webbing, 0, 0.1, 0)); // belt
  torso.add(mesh(rbox(0.012, 0.035, 0.05, 0.004), M.steel, 0.11, 0.1, 0)); // buckle
  for (const z of [-0.12, 0.12]) torso.add(mesh(rbox(0.05, 0.07, 0.05, 0.01), G, 0.06, 0.06, z * b)); // belt pouches
  const ab = limb(v3(0, 0.08, 0), v3(0, 0.33, 0), 0.15, 0.17, U, 16);
  ab.scale.set(0.8, 1, 1.2 * b);
  torso.add(ab);
  torso.add(mesh(rbox(0.26, 0.32, 0.44 * b, 0.1), U, 0, 0.46, 0)); // chest
  // plate carrier
  torso.add(mesh(rbox(0.075, 0.34, 0.34 * b, 0.03), G, 0.14, 0.46, 0));
  torso.add(mesh(rbox(0.075, 0.34, 0.34 * b, 0.03), G, -0.14, 0.47, 0));
  torso.add(mesh(new THREE.TorusGeometry(0.09, 0.03, 8, 18).rotateX(Math.PI / 2), G, 0.01, 0.63, 0)); // padded collar
  for (const z of [-1, 1]) {
    torso.add(mesh(rbox(0.23, 0.14, 0.04, 0.015), G, 0, 0.38, z * 0.19 * b)); // cummerbund
    torso.add(mesh(rbox(0.29, 0.03, 0.075, 0.01), G, 0, 0.615, z * 0.11 * b)); // shoulder straps
  }
  for (const y of [0.36, 0.42, 0.48]) torso.add(mesh(rbox(0.006, 0.012, 0.29 * b, 0.002), M.webbing, 0.157, y, 0)); // MOLLE rows
  // front: triple magazine pouch with mags, admin pouch, PTT radio
  for (let i = -1; i <= 1; i++) {
    torso.add(mesh(rbox(0.05, 0.11, 0.07, 0.012), G, 0.18, 0.385, i * 0.078 * b));
    torso.add(mesh(rbox(0.028, 0.035, 0.055, 0.004), M.polymer, 0.18, 0.455, i * 0.078 * b));
    torso.add(mesh(rbox(0.052, 0.012, 0.072, 0.004), G, 0.183, 0.44, i * 0.078 * b)); // bungee retainers
  }
  torso.add(mesh(rbox(0.035, 0.085, 0.15, 0.01), G, 0.168, 0.545, 0));
  torso.add(mesh(rbox(0.036, 0.1, 0.06, 0.008), M.polymer, 0.07, 0.56, -0.17 * b));
  torso.add(limb(v3(0.07, 0.6, -0.17 * b), v3(0.06, 0.72, -0.17 * b), 0.006, 0.004, M.rubber));
  torso.add(mesh(rbox(0.04, 0.02, 0.055, 0.006), accent, 0.0, 0.645, -0.16 * b)); // IR strobe / time-code light
  torso.add(mesh(rbox(0.006, 0.025, 0.07, 0.003), accentSoft, 0.163, 0.6, 0.06)); // chest ID strip
  torso.add(mesh(rbox(0.05, 0.1, 0.14, 0.012), G, -0.17, 0.36, 0)); // IFAK on the back
  if (s.heavy) {
    for (const z of [-1, 1]) torso.add(mesh(rbox(0.16, 0.05, 0.13, 0.025), G, 0.0, 0.64, z * 0.24 * b, z * 0.35, 0, 0)); // shoulder armor
    torso.add(mesh(new THREE.TorusGeometry(0.085, 0.03, 8, 20).rotateX(Math.PI / 2), G, 0.0, 0.65, 0)); // neck collar
    torso.add(mesh(rbox(0.05, 0.13, 0.16, 0.015), G, 0.13, 0.04, 0)); // groin plate
  }
  // packs
  switch (s.pack) {
    case 'charges':
      torso.add(mesh(rbox(0.11, 0.34, 0.27, 0.03), G, -0.21, 0.47, 0));
      for (const z of [-0.07, 0.0, 0.07]) {
        torso.add(mesh(rbox(0.04, 0.2, 0.055, 0.01), gear(0x4a5236, 0.8, 0, rim), -0.285, 0.47, z));
        torso.add(limb(v3(-0.3, 0.57, z), v3(-0.3, 0.6, z + 0.03), 0.004, 0.004, M.shellRed)); // det cord
      }
      torso.add(mesh(sph(0.012, 8, 6), accent, -0.3, 0.62, 0.08));
      break;
    case 'ammo':
      torso.add(mesh(rbox(0.13, 0.32, 0.3, 0.025), gear(0x2f3530, 0.6, 0.2, rim), -0.22, 0.46, 0));
      torso.add(mesh(new THREE.TorusGeometry(0.16, 0.022, 8, 18, Math.PI * 0.9), M.polymer, -0.05, 0.34, 0.22, 0, Math.PI / 2, 0.5)); // feed chute
      break;
    case 'antenna':
      torso.add(mesh(rbox(0.11, 0.3, 0.26, 0.03), G, -0.21, 0.47, 0));
      torso.add(mesh(rbox(0.012, 0.12, 0.18, 0.004), accentSoft, -0.268, 0.5, 0)); // status panel
      for (const z of [-0.08, 0.08]) torso.add(limb(v3(-0.24, 0.6, z), v3(-0.26, 1.05, z * 1.2), 0.006, 0.003, M.rubber));
      torso.add(mesh(sph(0.012, 8, 6), accent, -0.26, 1.06, 0.096));
      break;
    case 'radio':
      torso.add(mesh(rbox(0.07, 0.2, 0.16, 0.015), M.polymer, -0.19, 0.48, 0.05));
      torso.add(limb(v3(-0.2, 0.58, 0.1), v3(-0.22, 0.95, 0.12), 0.005, 0.003, M.rubber));
      break;
    case 'hydration':
      torso.add(mesh(rbox(0.06, 0.28, 0.2, 0.03), G, -0.19, 0.48, 0));
      torso.add(limb(v3(-0.16, 0.62, -0.08), v3(0.05, 0.62, -0.15), 0.008, 0.008, M.rubber));
      break;
  }
  if (s.ghillie) {
    // burlap fringe over the shoulders and back
    const fr = [cloth(0x4a4a2c, rim), cloth(0x5c4a30, rim), cloth(0x3a4228, rim)];
    let k = 1;
    const rnd = () => ((k = (k * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 0.12 + rnd() * 0.12;
      const y = 0.5 + rnd() * 0.28;
      torso.add(mesh(new THREE.BoxGeometry(0.012, 0.12 + rnd() * 0.12, 0.03), fr[i % 3], Math.cos(a) * r - 0.04, y, Math.sin(a) * r * b, rnd() - 0.5, 0, rnd() - 0.5));
    }
  }

  // --- neck and head --------------------------------------------------------------------------
  // bare face (with goggles or a visor) unless the kit wears a hood or a heavy faceplate
  const bareFace = s.helmet === 'fast' || s.helmet === 'visor' || s.helmet === 'cap' || s.helmet === 'boonie';
  torso.add(limb(v3(0, 0.6, 0), v3(0.01, 0.73, 0), 0.056, 0.05, bareFace ? M.skin : cloth(0x16181c, rim)));
  const head = new THREE.Group();
  head.position.set(0.015, 0.8, 0);
  torso.add(head);
  const face = bareFace ? M.skin : cloth(0x16181c, rim); // balaclava under hoods and faceplates
  const skull = mesh(sph(0.095, 18, 14), face, 0, 0, 0);
  skull.scale.set(1.05, 1.15, 0.92);
  head.add(skull);
  head.add(mesh(rbox(0.03, 0.05, 0.04, 0.012), face, 0.095, -0.01, 0)); // nose / mask bridge
  const fast = (shell: THREE.Material) => {
    const hs = mesh(new THREE.SphereGeometry(0.124, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), shell, -0.006, 0.01, 0);
    hs.scale.set(1.08, 1.02, 1.0);
    head.add(hs);
    head.add(mesh(new THREE.CylinderGeometry(0.134, 0.134, 0.012, 24, 1, true), shell, -0.006, 0.012, 0)); // rim
    for (const z of [-1, 1]) {
      head.add(mesh(rbox(0.12, 0.018, 0.012, 0.004), M.polymer, -0.01, 0.025, z * 0.127)); // ARC rails
      head.add(mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.042, 16).rotateX(Math.PI / 2), M.polymer, -0.005, -0.03, z * 0.11)); // ear cups
    }
    head.add(mesh(rbox(0.02, 0.04, 0.05, 0.006), M.gunMetal, 0.122, 0.055, 0)); // NVG shroud
    head.add(mesh(rbox(0.07, 0.006, 0.06, 0.002), M.webbing, -0.02, 0.135, 0)); // velcro
    head.add(mesh(rbox(0.02, 0.02, 0.03, 0.004), accent, -0.13, 0.06, 0)); // rear strobe
    head.add(limb(v3(0.03, -0.03, 0.11), v3(0.07, -0.1, 0.0), 0.004, 0.004, M.webbing)); // chin strap
    head.add(limb(v3(0.03, -0.03, -0.11), v3(0.07, -0.1, 0.0), 0.004, 0.004, M.webbing));
  };
  const eyepro = () => {
    head.add(mesh(rbox(0.03, 0.034, 0.15, 0.01), M.glass, 0.085, 0.015, 0));
    head.add(mesh(rbox(0.006, 0.01, 0.14, 0.003), accentSoft, 0.1, 0.03, 0));
  };
  // ballistic goggles with tinted orange lenses and a strap around the helmet
  const goggles = () => {
    head.add(mesh(rbox(0.05, 0.054, 0.18, 0.016), M.polymer, 0.083, 0.026, 0));
    for (const z of [-0.044, 0.044]) head.add(mesh(rbox(0.014, 0.04, 0.066, 0.012), glowLens, 0.108, 0.027, z));
    head.add(mesh(new THREE.CylinderGeometry(0.129, 0.129, 0.022, 24, 1, true), M.webbing, -0.008, 0.03, 0));
    head.add(mesh(rbox(0.012, 0.02, 0.03, 0.004), M.skin, 0.1, -0.06, 0)); // chin
  };
  switch (s.helmet) {
    case 'fast':
      fast(H);
      goggles();
      break;
    case 'visor':
      fast(H);
      head.add(mesh(new THREE.SphereGeometry(0.128, 20, 10, -Math.PI / 2.8, Math.PI / 1.4, Math.PI * 0.36, Math.PI * 0.26), new THREE.MeshStandardMaterial({ color: 0x0a1018, emissive: new THREE.Color(s.accent), emissiveIntensity: 0.9, roughness: 0.05, metalness: 0.5, transparent: true, opacity: 0.85 }), 0.0, 0.0, 0));
      head.add(limb(v3(-0.05, 0.08, 0.12), v3(-0.12, 0.3, 0.12), 0.004, 0.003, M.rubber)); // helmet antenna
      break;
    case 'heavy': {
      const hs = mesh(new THREE.SphereGeometry(0.14, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), H, -0.01, 0.0, 0);
      hs.scale.set(1.08, 1.05, 1.02);
      head.add(hs);
      head.add(mesh(rbox(0.04, 0.12, 0.2, 0.02), M.glass, 0.115, -0.015, 0)); // ballistic faceplate
      head.add(mesh(rbox(0.045, 0.02, 0.21, 0.006), M.gunMetal, 0.118, 0.05, 0));
      head.add(mesh(rbox(0.008, 0.012, 0.16, 0.003), accent, 0.137, 0.02, 0)); // visor HUD line
      head.add(mesh(rbox(0.06, 0.08, 0.24, 0.02), H, -0.1, -0.08, 0)); // neck guard
      break;
    }
    case 'hood': {
      const hood = mesh(new THREE.SphereGeometry(0.135, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), cloth(s.helmetColor, rim), -0.02, 0.0, 0);
      hood.scale.set(1.15, 1.08, 1.0);
      head.add(hood);
      head.add(mesh(rbox(0.05, 0.07, 0.14, 0.02), cloth(0x0e0f11, rim), 0.08, -0.045, 0)); // face mask
      for (const z of [-0.035, 0.035]) {
        head.add(mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.05, 12).rotateZ(-Math.PI / 2), M.gunMetal, 0.11, 0.025, z)); // night-vision tubes
        head.add(mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.003, 12).rotateZ(Math.PI / 2), accent, 0.137, 0.025, z));
      }
      break;
    }
    case 'cap':
      head.add(mesh(new THREE.SphereGeometry(0.104, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), H, -0.005, 0.03, 0));
      head.add(mesh(rbox(0.1, 0.008, 0.15, 0.004), H, 0.09, 0.035, 0)); // brim
      head.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 14).rotateX(Math.PI / 2), M.polymer, 0, -0.01, 0.1)); // radio earpiece
      head.add(limb(v3(0.0, -0.01, 0.1), v3(0.07, -0.05, 0.06), 0.004, 0.003, M.rubber)); // boom mic
      break;
    case 'boonie': {
      head.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.012, 20), cloth(s.helmetColor, rim), 0, 0.05, 0));
      head.add(mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.09, 18), cloth(s.helmetColor, rim), 0, 0.1, 0));
      eyepro();
      break;
    }
  }

  // --- weapon and arms (two-bone IK onto grip and support hand) ----------------------------------
  const wp = buildWeapon(s.weapon, s.furniture === 'fde' ? M.fde : M.polymer);
  const wg = wp.group;
  wg.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(wg);
  switch (s.hold) {
    case 'shoulder':
      // stock butt in the shoulder pocket
      wg.position.set(0.1 - bb.min.x, 0.52, 0.1);
      wg.rotation.y = 0.1;
      break;
    case 'hip':
      wg.position.set(0.2 - bb.min.x * 0.45, 0.36, 0.13);
      wg.rotation.y = 0.06;
      break;
    case 'pistol':
      wg.position.set(0.44, 0.55, 0.02);
      break;
    case 'onehand':
      wg.position.set(0.3, 0.33, 0.21);
      wg.rotation.z = 0.95;
      break;
    case 'shield':
      wg.position.set(0.47, 0.62, 0.12);
      break;
  }
  torso.add(wg);
  extra.weapon = wg;
  wg.updateMatrix();
  const toTorso = (p: THREE.Vector3) => p.clone().applyMatrix4(wg.matrix);
  const handR = toTorso(wp.grip);
  let handL: THREE.Vector3;
  if (s.hold === 'shield') {
    // riot shield on the left forearm
    const sh = new THREE.Group();
    sh.position.set(0.44, 0.32, -0.04);
    torso.add(sh);
    const shell = mesh(rbox(0.025, 0.95, 0.56, 0.03), M.riot, 0, 0, 0);
    shell.castShadow = false;
    sh.add(shell);
    for (const y of [-0.475, 0.475]) sh.add(mesh(rbox(0.035, 0.03, 0.57, 0.01), M.rubber, 0, y, 0));
    for (const z of [-0.28, 0.28]) sh.add(mesh(rbox(0.035, 0.96, 0.03, 0.01), M.rubber, 0, 0, z));
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.1), new THREE.MeshBasicMaterial({ map: TX.textDecal('SECURITY', { color: 'rgba(240,244,250,0.95)', w: 512, h: 128, worn: false }), transparent: true, depthWrite: false }));
    label.rotation.y = Math.PI / 2;
    label.position.set(0.014, 0.15, 0);
    sh.add(label);
    sh.add(mesh(rbox(0.04, 0.1, 0.06, 0.01), accent, 0.014, 0.4, 0)); // red marker light
    extra.shield = sh;
    handL = v3(0.4, 0.33, -0.05);
  } else if (wp.fore) handL = toTorso(wp.fore);
  else handL = v3(0.08, 0.15, -0.26 * b); // free hand hangs by the side
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    torso.add(arm);
    const S = v3(0.0, 0.6, side * 0.215 * b);
    const Hn = side === 1 ? handR : handL;
    const pole = side === 1 ? v3(-0.35, -0.7, 0.7) : v3(-0.1, -0.85, -0.6);
    const E = ik(S, Hn, 0.3, 0.29, pole);
    arm.add(mesh(sph(0.076, 14, 10), U, S.x, S.y, S.z)); // deltoid
    arm.add(limb(S, E, 0.068, 0.054, U, 14));
    arm.add(mesh(sph(0.055, 12, 8), U, E.x, E.y, E.z));
    arm.add(limb(E, Hn, 0.054, 0.042, U, 14));
    // cuff + glove oriented along the forearm
    const dir = new THREE.Vector3().subVectors(Hn, E).normalize();
    const cuff = limb(E.clone().lerp(Hn, 0.8), Hn, 0.047, 0.045, M.webbing);
    arm.add(cuff);
    const glove = mesh(rbox(0.062, 0.1, 0.088, 0.022), M.glove, Hn.x, Hn.y, Hn.z);
    glove.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    glove.position.addScaledVector(dir, 0.03);
    arm.add(glove);
    if (s.heavy || !s.enemy) {
      const pad = mesh(sph(0.088, 14, 10), G, S.x, S.y + 0.03, S.z + side * 0.012);
      pad.scale.set(1.2, 0.78, 1.15);
      arm.add(pad);
    }
    arms.push(arm);
  }

  // merge static parts per group and material: one draw call per material per bone
  mergeStatic(body);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = !((o as THREE.Mesh).material as THREE.Material).transparent;
      o.receiveShadow = true;
      meshes.push(o as THREE.Mesh);
    }
  });
  return {
    root, body, legL: legs[0], legR: legs[1], kneeL: knees[0], kneeR: knees[1], torso, armL: arms[0], armR: arms[1],
    accent: [accent, accentSoft], phase: 0, dead: -1, flinch: 0, meshes, holo: null, origMats: new Map(), extra,
  };
}

/** Kit looks: color schemes, headgear, packs and weapons per operative class. */
export const KIT_LOOK: Record<string, Omit<SoldierStyle, 'accent'>> = {
  breacher: { uniform: 0x6e6a48, pants: 0x625e40, plate: 0xb09872, helmet: 'fast', helmetColor: 0xb09872, pack: 'charges', weapon: 'shotgun', hold: 'shoulder', bulk: 1.14, heavy: true },
  shade: { uniform: 0x464c56, pants: 0x3e434c, plate: 0x585e68, helmet: 'hood', helmetColor: 0x3a3f48, pack: 'hydration', weapon: 'smg', hold: 'shoulder', bulk: 0.96 },
  gunner: { uniform: 0x8a7c58, pants: 0x7a6e4e, plate: 0x667044, helmet: 'heavy', helmetColor: 0x667044, pack: 'ammo', weapon: 'lmg', hold: 'hip', bulk: 1.2, heavy: true, furniture: 'black' },
  tech: { uniform: 0x5e6a78, pants: 0x4e5866, plate: 0xa88e64, helmet: 'visor', helmetColor: 0xa88e64, pack: 'antenna', weapon: 'arcPistol', hold: 'pistol', bulk: 1.02, furniture: 'fde' },
};

export const ENEMY_LOOK: Record<string, Omit<SoldierStyle, 'accent'>> = {
  guard: { uniform: 0x2c3a58, pants: 0x262f44, plate: 0x50586a, helmet: 'cap', helmetColor: 0x1e2638, pack: 'radio', weapon: 'rifle', hold: 'shoulder', bulk: 1.02, enemy: true },
  rusher: { uniform: 0x2a2c32, pants: 0x24262b, plate: 0x6a2028, helmet: 'heavy', helmetColor: 0x2e3036, pack: 'none', weapon: 'baton', hold: 'onehand', bulk: 1.28, heavy: true, enemy: true },
  sniper: { uniform: 0x4e5438, pants: 0x464a32, plate: 0x5a5a3e, helmet: 'boonie', helmetColor: 0x5a5a3c, pack: 'radio', weapon: 'sniper', hold: 'shoulder', bulk: 0.98, ghillie: true, enemy: true, furniture: 'fde' },
  shield: { uniform: 0x22252c, pants: 0x1e2126, plate: 0x3a3e46, helmet: 'heavy', helmetColor: 0x2a2d34, pack: 'none', weapon: 'pistol', hold: 'shield', bulk: 1.16, heavy: true, enemy: true },
};

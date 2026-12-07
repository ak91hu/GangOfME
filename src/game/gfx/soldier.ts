// Procedural soldiers modelled on modern special-operations kit: camouflaged combat
// shirts and trousers with integrated knee pads, plate carriers with laser-cut MOLLE,
// a triple magazine pouch, admin pouch, radio with whip antenna, tourniquet and PTT,
// a padded battle belt, FAST helmets with rails, shock cords, hearing protection, a
// boom mic and a flipped-up binocular NVG (or hoods, caps, boonie hats, faceplates),
// sunglasses, beards, gloves and lugged assault boots. Both arms are solved with
// two-bone IK onto the weapon's grip and support hand, so every figure holds its gun.
import * as THREE from 'three';
import { M, addRim, camoCloth, cap, cloth, gear, ik, limb, mergeStatic, mesh, organic, rbox, sph, tubeX, v3, type Figure } from './common';
import * as TX from './textures';
import { facePatch, faceMaterial, skinMaterial } from './face';
import { buildWeapon, type WeaponKind } from './weapons';

export interface SoldierStyle {
  uniform: number; // sleeves (when no camouflage is set)
  pants: number;
  plate: number; // plate carrier and pouches
  helmet: 'fast' | 'hood' | 'heavy' | 'visor' | 'cap' | 'boonie' | 'none' | 'shell';
  armor?: 'shell'; // white hard-shell armor over a black undersuit (security troopers)
  helmetColor: number;
  helmetCamo?: string; // camouflage helmet cover
  pack: 'charges' | 'none' | 'ammo' | 'antenna' | 'radio' | 'hydration';
  weapon: WeaponKind;
  furniture?: 'fde' | 'black';
  hold: 'shoulder' | 'hip' | 'pistol' | 'onehand' | 'shield';
  bulk: number;
  heavy?: boolean; // shoulder / neck / groin armor
  ghillie?: boolean;
  enemy?: boolean;
  camo?: string; // camouflage pattern of shirt sleeves and trousers (see TX.CAMO)
  plateCamo?: string; // camouflage of the plate carrier and pouches
  shirt?: number; // combat shirt torso under the carrier
  rolled?: boolean; // sleeves rolled up below the elbow (bare forearms, wrist watch)
  boots?: number; // boot upper color (default black)
  gloves?: number;
  beard?: boolean;
  shirtCamo?: boolean; // the combat shirt torso uses the camouflage too
  untucked?: boolean; // field shirt worn over the belt, with chest pockets and an open collar
  fingerless?: boolean; // fingerless gloves
  kneePad?: number; // hard knee-pad shell color (default: the gear color)
  tallBoots?: boolean; // high-laced combat boots
  mask?: number; // face mask / balaclava over the lower face
  faceSeed?: number; // generated face (operatives share one: the crew is one person)
  accent: THREE.ColorRepresentation;
}

/** Seed of the operatives' shared face. */
export const OPERATIVE_FACE = 7;

const SCALE = 1.22; // larger than life so silhouettes read from the top-down camera
const UPV = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(1, 0, 0); // figures face local +X

/**
 * A gloved hand at the wrist point w, fingers pointing along `dir`. `across` is the
 * direction the knuckle row runs (up a pistol grip, along a handguard); the fingers curl
 * toward the palm, which faces the body's centre line.
 */
function hand(g: THREE.Object3D, w: THREE.Vector3, dir: THREE.Vector3, across: THREE.Vector3, side: number, mat: THREE.Material, fingerMat: THREE.Material): void {
  const Y = dir.clone().normalize();
  const Z = across.clone().addScaledVector(Y, -across.dot(Y)).normalize();
  let P = new THREE.Vector3().crossVectors(Y, Z); // palm normal
  if (P.z * side > 0) P.negate(); // the palm faces inward, toward the weapon
  if (side === -1 && P.y > 0.3) P.negate(); // the support hand cups the handguard from below
  const basis = new THREE.Matrix4().makeBasis(P, Y, new THREE.Vector3().crossVectors(P, Y));
  // palm and back of the hand
  const palm = mesh(rbox(0.05, 0.085, 0.085, 0.022), mat, 0, 0, 0);
  palm.quaternion.setFromRotationMatrix(basis);
  palm.position.copy(w).addScaledVector(Y, 0.04);
  g.add(palm);
  // knuckles
  const kn = w.clone().addScaledVector(Y, 0.082);
  const fq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(P.clone().negate(), Y, new THREE.Vector3().crossVectors(P.clone().negate(), Y)));
  for (let i = 0; i < 4; i++) {
    const zoff = (i - 1.5) * 0.021;
    const len = [0.92, 1.0, 0.96, 0.8][i];
    const R = 0.022 * len;
    const f = mesh(new THREE.TorusGeometry(R, 0.0105, 6, 8, Math.PI * 1.05), fingerMat, 0, 0, 0);
    f.quaternion.copy(fq);
    // torus centre: one curl radius toward the palm from the knuckle
    f.position.copy(kn).addScaledVector(Z, zoff).addScaledVector(P, R);
    g.add(f);
  }
  // thumb from the base of the palm, wrapping around the far side
  const tb = w.clone().addScaledVector(Y, 0.03).addScaledVector(Z, 0.04).addScaledVector(P, 0.012);
  const tt = tb.clone().addScaledVector(Y, 0.06).addScaledVector(P, 0.03).addScaledVector(Z, -0.01);
  g.add(limb(tb, tt, 0.014, 0.011, fingerMat, 8));
  g.add(mesh(sph(0.011, 8, 6), fingerMat, tt.x, tt.y, tt.z));
  // cuff
  const cuff = mesh(new THREE.CylinderGeometry(0.046, 0.044, 0.035, 14), mat, 0, 0, 0);
  cuff.quaternion.setFromUnitVectors(UPV, Y);
  cuff.position.copy(w).addScaledVector(Y, -0.005);
  g.add(cuff);
}

/** Fresh emissive material per figure (its color is animated per unit). */
function accentMat(color: THREE.ColorRepresentation, intensity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: new THREE.Color(color),
    emissiveIntensity: intensity,
    roughness: 0.4,
  });
}

/** A part laid along the segment a→b (local Y follows the segment), at fraction t, shifted by off. */
function along(g: THREE.BufferGeometry, mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, t: number, off = v3(0, 0, 0)): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const m = mesh(g, mat);
  m.position.copy(a).addScaledVector(d, t).add(off);
  m.quaternion.setFromUnitVectors(UPV, d.normalize());
  return m;
}

/** Thin ring (strap, band, cuff) around an upright cylinder of radius r. */
const band = (r: number, h: number, seg = 14) => new THREE.CylinderGeometry(r, r, h, seg, 1, true);

const shellCache = new Map<number, THREE.MeshPhysicalMaterial>();
/** Battle-worn glossy white hard shell (clear-coated, scuffed and scorched). */
function shellArmor(rim: number): THREE.MeshPhysicalMaterial {
  let m = shellCache.get(rim);
  if (!m) {
    const map = TX.armorWear().clone();
    map.repeat.set(1.5, 1.5);
    map.needsUpdate = true;
    m = addRim(new THREE.MeshPhysicalMaterial({ color: 0xd9dce0, map, roughness: 0.32, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.22 }), rim, 2.2);
    shellCache.set(rim, m);
  }
  return m;
}

const flagCache = new Map<number, THREE.MeshStandardMaterial>();
/** Subdued flag / unit patch on a velcro panel (a tiny canvas texture). */
function patchMat(tone: number): THREE.MeshStandardMaterial {
  let m = flagCache.get(tone);
  if (!m) {
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 32;
    const g = c.getContext('2d')!;
    const base = new THREE.Color(tone);
    const dark = base.clone().multiplyScalar(0.55);
    g.fillStyle = '#' + base.getHexString();
    g.fillRect(0, 0, 48, 32);
    g.fillStyle = '#' + dark.getHexString();
    for (let i = 0; i < 7; i += 2) g.fillRect(0, i * 4.6, 48, 4.6); // stripes
    g.fillRect(0, 0, 20, 16); // canton
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
    flagCache.set(tone, m);
  }
  return m;
}

export function buildSoldier(s: SoldierStyle): Figure {
  const rim = s.enemy ? 0xa05060 : 0x5f7fb0;
  const shell = s.armor === 'shell';
  const AR = shellArmor(rim); // glossy white hard shell (only used by shell-armored figures)
  const suit = cloth(0x4a505a, rim); // slate-grey flexible undersuit between the plates
  const livery = gear(0xb0222e, 0.5, 0.05, rim); // corporate red stripes
  const U = shell ? suit : s.camo ? camoCloth(s.camo, rim) : cloth(s.uniform, rim); // sleeves
  const P = shell ? suit : s.camo ? camoCloth(s.camo, rim) : cloth(s.pants, rim); // trousers
  const SH = shell ? suit : s.shirtCamo && s.camo ? camoCloth(s.camo, rim) : cloth(s.shirt ?? s.uniform, rim); // shirt torso
  const G = s.plateCamo ? camoCloth(s.plateCamo, rim) : cloth(s.plate, rim); // carrier soft goods (cordura)
  const GH = shell ? AR : gear(s.plate, 0.7, 0.05, rim); // hard pads and caps in the gear color
  const KP = shell ? AR : s.kneePad !== undefined ? gear(s.kneePad, 0.5, 0.05, rim) : GH;
  const H = shell ? AR : s.helmetCamo ? camoCloth(s.helmetCamo, rim) : gear(s.helmetColor, 0.65, 0.1, rim);
  const W = M.webbing;
  const BT = shell ? gear(0x2a2d33, 0.85, 0.02, rim) : s.boots !== undefined ? gear(s.boots, 0.85, 0.02, rim) : M.boot;
  const GL = shell ? suit : s.gloves !== undefined ? cloth(s.gloves, rim) : M.glove;
  const accent = accentMat(s.accent, 3.2);
  const accentSoft = accentMat(s.accent, 1.4);
  const lens = new THREE.MeshStandardMaterial({
    color: 0x0c0c0e,
    emissive: 0x5a2a0a,
    emissiveIntensity: 0.5,
    roughness: 0.05,
    metalness: 0.9,
  });
  const hair = cloth(0x2e2318, rim);
  const faceSeed = s.faceSeed ?? (s.enemy ? 101 : OPERATIVE_FACE);
  const SK = skinMaterial(faceSeed);
  const b = s.bulk;
  const visorDark = new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.08, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 });
  const faceShield = new THREE.MeshPhysicalMaterial({ color: 0xffb060, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.32, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide });
  const visorGlass = new THREE.MeshStandardMaterial({ color: 0x0a1420, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55 });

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
    // thigh in loose trousers: full at the seat, quadriceps forward, tapering into the knee
    hip.add(organic(v3(0, 0.06, 0), v3(0.03, -0.45, 0), FWD, { r: [[0, 0.118], [0.2, 0.122], [0.55, 0.106], [0.85, 0.086], [1, 0.08]], ex: 1.02, ez: 0.94, bulge: [[0, -0.01], [0.4, 0.008], [1, 0]], folds: 0.05, foldAt: [[0, 0.5], [0.5, 0.15], [0.8, 0.7], [1, 1]], seed: side + 3 }, P));
    hip.add(mesh(sph(0.112, 16, 10), P, -0.005, 0.04, 0)); // seat
    if (shell) {
      // thigh shell: a moulded plate wrapping the front and outside of the thigh
      hip.add(organic(v3(0.004, -0.05, 0), v3(0.026, -0.35, 0), FWD, { r: [[0, 0.134], [0.5, 0.124], [1, 0.104]], ex: 1.06, ez: 1.02, rings: 8, seg: 20 }, AR));
    } else {
      // thigh cargo pocket with flap, side seam
      hip.add(mesh(rbox(0.085, 0.13, 0.045, 0.014), P, 0.0, -0.21, side * 0.088));
      hip.add(mesh(rbox(0.09, 0.03, 0.05, 0.008), P, 0.0, -0.135, side * 0.092));
      hip.add(mesh(rbox(0.012, 0.006, 0.02, 0.002), W, 0.0, -0.15, side * 0.118)); // flap tab
    }
    if (side === 1 && s.hold !== 'pistol' && !s.enemy) {
      // drop-leg holster with a sidearm and two leg straps
      hip.add(mesh(rbox(0.075, 0.17, 0.045, 0.014), G, 0.005, -0.13, 0.115));
      hip.add(mesh(rbox(0.04, 0.06, 0.034, 0.008), M.polymer, -0.01, -0.025, 0.118)); // pistol grip
      hip.add(mesh(rbox(0.014, 0.1, 0.07, 0.003), W, 0.0, 0.02, 0.09)); // hanger
      for (const y of [-0.09, -0.19]) hip.add(mesh(band(0.1, 0.022), W, 0.01, y, 0));
    } else if (side === -1 && !s.enemy) {
      // dangling dump pouch strap / tourniquet on the off-side thigh
      hip.add(mesh(rbox(0.05, 0.1, 0.03, 0.01), G, -0.04, -0.06, -0.1));
    }
    const knee = new THREE.Group();
    knee.position.set(0.03, -0.44, 0);
    hip.add(knee);
    // articulated knee pad (integrated in the trousers): shaped cap and pad pocket
    const pad = mesh(sph(0.07, 14, 10), KP, 0.055, 0.0, 0);
    pad.scale.set(0.38, 1.2, 1.05);
    knee.add(pad);
    knee.add(mesh(rbox(0.03, 0.15, 0.12, 0.02), P, 0.05, 0.02, 0)); // pad pocket
    knee.add(mesh(sph(0.08, 12, 8), P, 0, 0, 0));
    if (shell) knee.add(mesh(rbox(0.012, 0.16, 0.026, 0.004), livery, 0.075, -0.17, 0)); // shin stripe
    if (shell) knee.add(organic(v3(-0.004, -0.06, 0), v3(-0.018, -0.3, 0), FWD, { r: [[0, 0.094], [0.3, 0.096], [1, 0.082]], ex: 1.05, ez: 1.0, bulge: [[0, -0.004], [0.4, -0.01], [1, 0]], rings: 8, seg: 20 }, AR)); // shin greave
    // shin: calf muscle behind, trousers bunching and bloused over the boot top
    knee.add(organic(v3(0, 0.01, 0), v3(-0.02, s.tallBoots ? -0.24 : -0.36, 0), FWD, { r: [[0, 0.08], [0.3, 0.083], [0.7, 0.07], [0.92, 0.072], [1, 0.066]], ex: 0.98, ez: 0.92, bulge: [[0, 0], [0.3, -0.014], [0.7, -0.004], [1, 0]], folds: 0.07, foldAt: [[0, 0.8], [0.3, 0.2], [0.75, 0.6], [1, 1.3]], seed: side * 7 + 1 }, P));
    if (s.tallBoots) {
      // high-laced combat boot: trousers bloused over a tall shaft with lacing up the front
      knee.add(mesh(band(0.068, 0.045), P, -0.012, -0.21, 0));
      knee.add(mesh(new THREE.CylinderGeometry(0.06, 0.064, 0.22, 14), BT, -0.016, -0.33, 0));
      knee.add(mesh(band(0.062, 0.016), M.sole, -0.012, -0.225, 0)); // padded top
      for (let i = 0; i < 6; i++) knee.add(mesh(rbox(0.01, 0.006, 0.06, 0.002), W, 0.045, -0.25 - i * 0.03, 0)); // laces up the shaft
    } else {
      // low-cut assault boot with a padded collar
      knee.add(mesh(new THREE.CylinderGeometry(0.06, 0.063, 0.1, 14), BT, -0.02, -0.385, 0));
      knee.add(mesh(band(0.064, 0.022), M.sole, -0.02, -0.34, 0));
    }
    // tongue, lacing, toe cap, heel and lugged sole
    // the boot: a shaped last from the heel to a rounded toe box, high over the instep
    knee.add(organic(v3(-0.075, -0.445, 0), v3(0.19, -0.455, 0), v3(0, 1, 0), { r: [[0, 0.04], [0.12, 0.052], [0.4, 0.058], [0.72, 0.054], [0.92, 0.042], [1, 0.012]], ex: 0.85, ez: 1.0, bulge: [[0, 0.005], [0.35, 0.022], [0.7, 0.006], [1, -0.008]], rings: 14, seg: 16 }, BT));
    knee.add(mesh(rbox(0.13, 0.03, 0.09, 0.012), M.sole, 0.11, -0.408, 0, 0, 0, -0.25)); // tongue
    for (let i = 0; i < 4; i++) knee.add(mesh(rbox(0.012, 0.008, 0.07, 0.003), W, 0.06 + i * 0.03, -0.37 - i * 0.012, 0, 0, 0, -0.25)); // laces
    knee.add(mesh(rbox(0.28, 0.03, 0.112, 0.012), M.sole, 0.055, -0.49, 0)); // sole
    knee.add(mesh(rbox(0.08, 0.035, 0.1, 0.01), M.sole, -0.05, -0.475, 0)); // heel
    knee.add(mesh(rbox(0.02, 0.03, 0.03, 0.006), M.sole, -0.085, -0.34, 0)); // pull tab
    legs.push(hip);
    knees.push(knee);
  }

  // --- torso ---------------------------------------------------------------------------------
  const torso = new THREE.Group();
  torso.position.set(0, 0.95, 0);
  body.add(torso);
  // pelvis with the seat pushed back, then a V-shaped trunk: waist, ribcage, broad chest,
  // and the trapezius sloping from the neck to the shoulders
  torso.add(organic(v3(0, -0.1, 0), v3(0, 0.14, 0), FWD, { r: [[0, 0.15], [0.35, 0.185], [0.8, 0.178], [1, 0.165]], ex: 0.66, ez: b, bulge: [[0, -0.01], [0.4, -0.018], [1, 0]], seed: 11 }, P));
  torso.add(organic(v3(0, 0.1, 0), v3(0, 0.71, 0), FWD, { r: [[0, 0.165], [0.25, 0.168], [0.55, 0.2], [0.78, 0.212], [0.9, 0.17], [1, 0.07]], ex: 0.64, ez: b, bulge: [[0, 0], [0.6, 0.012], [1, -0.01]], folds: 0.025, foldAt: [[0, 1], [0.4, 0.4], [1, 0]], seed: 5 }, SH));
  if (s.untucked) {
    // field shirt worn over the belt: a loose hem over the hips, button placket
    // the hem hangs just off the hips, creased where it bunches over the belt line
    torso.add(organic(v3(0, 0.02, 0), v3(0, 0.22, 0), FWD, { r: [[0, 0.196], [0.5, 0.19], [1, 0.176]], ex: 0.7, ez: b, bulge: [[0, -0.012], [1, 0]], folds: 0.06, foldAt: [[0, 1], [1, 0.3]], seed: 9, rings: 8 }, SH));
    torso.add(mesh(rbox(0.006, 0.2, 0.025, 0.003), SH, 0.132, 0.13, 0));
    for (let i = 0; i < 3; i++) torso.add(mesh(sph(0.006, 6, 4), M.polymer, 0.136, 0.06 + i * 0.07, 0));
  }
  if (shell) {
    // chest and back shell over the undersuit, a segmented abdomen and a utility belt
    torso.add(organic(v3(0, 0.33, 0), v3(0, 0.7, 0), FWD, { r: [[0, 0.198], [0.35, 0.226], [0.72, 0.232], [0.9, 0.196], [1, 0.13]], ex: 0.72, ez: b * 1.02, bulge: [[0, 0.012], [0.6, 0.022], [1, 0]], rings: 12, seg: 24 }, AR));
    // one-piece abdominal plate continuing the chest shell, corporate livery stripes
    torso.add(organic(v3(0, 0.14, 0), v3(0, 0.36, 0), FWD, { r: [[0, 0.17], [1, 0.19]], ex: 0.66, ez: b * 1.0, bulge: [[0, 0.004], [0.5, 0.014], [1, 0.006]], rings: 8, seg: 22 }, AR));
    for (const z of [-1, 1]) torso.add(mesh(rbox(0.014, 0.2, 0.04, 0.005), livery, 0.158, 0.56, z * 0.075 * b, z * 0.55, 0, 0)); // chest chevron
    torso.add(organic(v3(-0.01, 0.68, 0), v3(-0.01, 0.76, 0), FWD, { r: [[0, 0.115], [1, 0.085]], ex: 0.95, ez: 1.05, rings: 4, seg: 20 }, M.gunMetal)); // raised gorget
    // dark tactical belt with a radio and a mag pouch
    torso.add(mesh(rbox(0.235, 0.05, 0.36 * b, 0.016), M.polymer, 0, 0.1, 0));
    torso.add(mesh(rbox(0.03, 0.04, 0.07, 0.008), M.gunMetal, 0.122, 0.1, 0)); // buckle
    torso.add(mesh(rbox(0.07, 0.09, 0.05, 0.014), M.polymer, 0.02, 0.06, -0.2 * b)); // radio pouch
    torso.add(mesh(rbox(0.06, 0.08, 0.06, 0.014), M.polymer, 0.05, 0.065, 0.2 * b)); // mag pouch
    torso.add(mesh(rbox(0.08, 0.2, 0.2 * b, 0.03), AR, -0.17, 0.5, 0)); // back power pack
    torso.add(mesh(rbox(0.012, 0.03, 0.1, 0.004), accentSoft, -0.212, 0.56, 0)); // status light
  } else {
    // battle belt: padded outer belt over the rigger's belt, cobra buckle
    if (!s.untucked) torso.add(mesh(rbox(0.245, 0.07, 0.355 * b, 0.02), G, 0, 0.1, 0));
    if (!s.untucked) {
      torso.add(mesh(rbox(0.25, 0.022, 0.36 * b, 0.006), W, 0, 0.1, 0));
      torso.add(mesh(rbox(0.012, 0.04, 0.06, 0.006), M.gunMetal, 0.128, 0.1, 0));
      for (const z of [-0.075, -0.125]) {
        torso.add(mesh(rbox(0.035, 0.085, 0.04, 0.008), G, 0.13, 0.08, z * b)); // pistol mag pouches
        torso.add(mesh(rbox(0.02, 0.02, 0.026, 0.004), M.polymer, 0.13, 0.13, z * b));
      }
      torso.add(mesh(rbox(0.06, 0.1, 0.09, 0.015), G, 0.06, 0.06, 0.17 * b)); // general purpose pouch
      torso.add(mesh(rbox(0.08, 0.12, 0.08, 0.025), G, -0.09, 0.04, -0.17 * b)); // dump pouch
      torso.add(mesh(rbox(0.05, 0.1, 0.15, 0.015), G, -0.14, 0.07, 0)); // IFAK on the back of the belt
      torso.add(mesh(rbox(0.006, 0.02, 0.03, 0.003), M.shellRed, -0.167, 0.1, 0)); // IFAK pull tab
    }
    // plate carrier: front and back plate bags with shoulder-cut tops
    for (const x of [1, -1]) {
      torso.add(mesh(rbox(0.07, 0.34, 0.33 * b, 0.028), G, x * 0.15, 0.44, 0));
      torso.add(mesh(rbox(0.065, 0.06, 0.22 * b, 0.02), G, x * 0.148, 0.62, 0));
    }
    for (const z of [-1, 1]) {
      torso.add(mesh(rbox(0.25, 0.16, 0.04, 0.015), G, 0, 0.36, z * 0.2 * b)); // cummerbund
      for (const y of [0.31, 0.355, 0.4]) torso.add(mesh(rbox(0.22, 0.008, 0.006, 0.002), W, 0, y, z * (0.2 * b + 0.021))); // laser-cut MOLLE rows
      torso.add(mesh(rbox(0.3, 0.034, 0.08, 0.012), G, 0, 0.62, z * 0.11 * b)); // padded shoulder straps
      torso.add(mesh(rbox(0.02, 0.03, 0.05, 0.006), M.polymer, 0.18, 0.6, z * 0.11 * b)); // quick-release buckles
    }
    torso.add(mesh(rbox(0.006, 0.012, 0.3 * b, 0.002), W, 0.186, 0.29, 0)); // bottom MOLLE row
    // front: triple rifle magazine pouch with mags and bungee retainers
    for (let i = -1; i <= 1; i++) {
      torso.add(mesh(rbox(0.052, 0.13, 0.074, 0.014), G, 0.21, 0.37, i * 0.08 * b));
      torso.add(mesh(rbox(0.03, 0.04, 0.058, 0.005), M.polymer, 0.205, 0.46, i * 0.08 * b)); // magazine
      torso.add(mesh(rbox(0.032, 0.006, 0.06, 0.002), M.gunMetal, 0.205, 0.482, i * 0.08 * b)); // feed lips
      torso.add(mesh(rbox(0.054, 0.012, 0.076, 0.004), W, 0.213, 0.44, i * 0.08 * b)); // bungee
      torso.add(mesh(rbox(0.012, 0.016, 0.02, 0.004), M.polymer, 0.238, 0.44, i * 0.08 * b)); // pull tab
    }
    // admin pouch above the mags with a name tape, PTT, flashlight and tourniquet
    torso.add(mesh(rbox(0.035, 0.085, 0.17, 0.012), G, 0.2, 0.54, 0));
    torso.add(mesh(rbox(0.006, 0.026, 0.11, 0.002), W, 0.219, 0.55, 0)); // name tape velcro
    torso.add(mesh(rbox(0.006, 0.025, 0.07, 0.003), accentSoft, 0.216, 0.598, 0.06)); // chest ID strip (unit color)
    torso.add(mesh(rbox(0.03, 0.05, 0.03, 0.006), M.polymer, 0.2, 0.6, -0.09 * b)); // PTT
    torso.add(mesh(tubeX(0.013, 0.08), M.gunMetal, 0.2, 0.585, 0.12 * b)); // flashlight
    torso.add(along(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 10), M.rubber, v3(0.17, 0.66, -0.11 * b), v3(0.12, 0.56, -0.12 * b), 0.5)); // tourniquet on strap
    torso.add(mesh(rbox(0.012, 0.016, 0.03, 0.003), M.shellRed, 0.18, 0.61, -0.12 * b));
    // left side: radio pouch, radio and whip antenna; right: side plate pouch and frag pouch
    torso.add(mesh(rbox(0.07, 0.14, 0.055, 0.015), G, -0.07, 0.42, -(0.2 * b + 0.045)));
    torso.add(mesh(rbox(0.05, 0.06, 0.045, 0.008), M.polymer, -0.07, 0.51, -(0.2 * b + 0.045)));
    torso.add(limb(v3(-0.07, 0.54, -(0.2 * b + 0.045)), v3(-0.1, 0.9, -(0.2 * b + 0.03)), 0.006, 0.003, M.rubber));
    torso.add(limb(v3(-0.04, 0.5, -(0.2 * b + 0.03)), v3(0.18, 0.6, -0.09 * b), 0.005, 0.005, M.rubber)); // PTT cable
    torso.add(mesh(rbox(0.11, 0.13, 0.03, 0.012), G, 0.02, 0.4, 0.2 * b + 0.035));
    torso.add(mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.085, 12), G, 0.09, 0.4, 0.2 * b + 0.055)); // frag pouch
    // back: drag handle, zip-on panel
    const drag = mesh(new THREE.TorusGeometry(0.04, 0.009, 6, 12, Math.PI), W, -0.19, 0.64, 0, 0, Math.PI / 2, 0);
    torso.add(drag);
    // padded collar under the shoulder straps, and the IR strobe / time-code light
    torso.add(mesh(new THREE.TorusGeometry(0.09, 0.026, 8, 18).rotateX(Math.PI / 2), G, 0.0, 0.645, 0));
    torso.add(mesh(rbox(0.04, 0.02, 0.055, 0.006), accent, -0.02, 0.66, -0.15 * b));
    if (s.heavy) {
      for (const z of [-1, 1]) torso.add(mesh(rbox(0.16, 0.05, 0.13, 0.025), GH, 0.0, 0.64, z * 0.24 * b, z * 0.35, 0, 0)); // shoulder armor
      torso.add(mesh(rbox(0.05, 0.13, 0.16, 0.015), G, 0.13, 0.04, 0)); // groin plate
    }
  }
  // packs
  switch (s.pack) {
    case 'charges':
      torso.add(mesh(rbox(0.11, 0.32, 0.27, 0.03), G, -0.23, 0.47, 0));
      for (const z of [-0.07, 0.0, 0.07]) {
        torso.add(mesh(rbox(0.04, 0.2, 0.055, 0.01), gear(0x4a5236, 0.8, 0, rim), -0.3, 0.47, z));
        torso.add(limb(v3(-0.315, 0.57, z), v3(-0.315, 0.6, z + 0.03), 0.004, 0.004, M.shellRed)); // det cord
      }
      torso.add(mesh(sph(0.012, 8, 6), accent, -0.315, 0.62, 0.08));
      break;
    case 'ammo':
      torso.add(mesh(rbox(0.13, 0.32, 0.3, 0.025), G, -0.24, 0.46, 0));
      torso.add(mesh(new THREE.TorusGeometry(0.16, 0.022, 8, 18, Math.PI * 0.9), M.polymer, -0.05, 0.34, 0.22, 0, Math.PI / 2, 0.5)); // feed chute
      break;
    case 'antenna':
      torso.add(mesh(rbox(0.11, 0.3, 0.26, 0.03), G, -0.23, 0.47, 0));
      torso.add(mesh(rbox(0.012, 0.12, 0.18, 0.004), accentSoft, -0.288, 0.5, 0)); // status panel
      for (const z of [-0.08, 0.08]) torso.add(limb(v3(-0.26, 0.6, z), v3(-0.28, 1.05, z * 1.2), 0.006, 0.003, M.rubber));
      torso.add(mesh(sph(0.012, 8, 6), accent, -0.28, 1.06, 0.096));
      break;
    case 'radio':
      torso.add(mesh(rbox(0.07, 0.2, 0.16, 0.015), M.polymer, -0.21, 0.48, 0.05));
      torso.add(limb(v3(-0.22, 0.58, 0.1), v3(-0.24, 0.95, 0.12), 0.005, 0.003, M.rubber));
      break;
    case 'hydration':
      torso.add(mesh(rbox(0.06, 0.28, 0.2, 0.03), G, -0.21, 0.48, 0));
      torso.add(limb(v3(-0.18, 0.62, -0.08), v3(0.05, 0.62, -0.15), 0.008, 0.008, M.rubber));
      break;
    case 'none':
      // zip-on back panel with two utility pouches
      torso.add(mesh(rbox(0.04, 0.24, 0.26 * b, 0.015), G, -0.205, 0.47, 0));
      for (const z of [-0.065, 0.065]) torso.add(mesh(rbox(0.035, 0.1, 0.1, 0.012), G, -0.24, 0.42, z * b));
      break;
  }
  if (s.ghillie) {
    // burlap fringe over the shoulders and back
    const fr = [cloth(0x4a4a2c, rim), cloth(0x5c4a30, rim), cloth(0x3a4228, rim)];
    let k = 1;
    const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 0.12 + rnd() * 0.12;
      const y = 0.5 + rnd() * 0.28;
      torso.add(mesh(new THREE.BoxGeometry(0.012, 0.12 + rnd() * 0.12, 0.03), fr[i % 3], Math.cos(a) * r - 0.04, y, Math.sin(a) * r * b, rnd() - 0.5, 0, rnd() - 0.5));
    }
  }

  // --- neck and head --------------------------------------------------------------------------
  // bare face (with eye protection) unless the kit wears a hood or a heavy faceplate
  const bareFace = s.helmet === 'fast' || s.helmet === 'visor' || s.helmet === 'cap' || s.helmet === 'boonie';
  const face = bareFace ? SK : cloth(0x16181c, rim); // balaclava under hoods and faceplates
  torso.add(organic(v3(0, 0.6, 0), v3(0.014, 0.76, 0), FWD, { r: [[0, 0.072], [0.45, 0.06], [1, 0.056]], ex: 0.95, ez: 1.05, rings: 8, seg: 16 }, face));
  torso.add(mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.05, 16, 1, true), SH, 0.005, 0.675, 0)); // shirt collar
  if (s.untucked) {
    for (const z of [-1, 1]) {
      torso.add(mesh(rbox(0.07, 0.012, 0.06, 0.004), SH, 0.05, 0.665, z * 0.06 * b, z * 0.5, 0, -0.5)); // open collar points
      torso.add(mesh(rbox(0.12, 0.012, 0.045, 0.004), SH, -0.01, 0.648, z * 0.2 * b)); // epaulettes
      torso.add(mesh(rbox(0.012, 0.03, 0.08, 0.004), U, 0.143, 0.27, z * 0.12 * b)); // lower pocket flaps
    }
  }
  const head = new THREE.Group();
  head.position.set(0.018, 0.815, 0);
  head.scale.setScalar(1.1); // closer to real proportions: about 7.5 heads tall
  torso.add(head);
  const skull = mesh(sph(0.095, 20, 16), face, 0, 0, 0);
  skull.scale.set(1.05, 1.15, 0.92);
  head.add(skull);
  // the generated face, painted on a patch just over the front of the skull
  const beard = s.enemy ? (s.beard ? 0.95 : ((faceSeed * 0.618) % 1) * 0.55) : 0.95;
  const fp = mesh(facePatch(0.0968), faceMaterial({ seed: faceSeed, beard, balaclava: bareFace ? null : 0x16181c, scars: !!s.enemy && faceSeed % 3 === 0 }), 0, 0, 0);
  fp.scale.copy(skull.scale);
  fp.name = 'keep';
  head.add(fp);
  // nose: bridge and tip
  const bridge = mesh(rbox(0.02, 0.04, 0.018, 0.008), face, 0.096, -0.004, 0, 0, 0, -0.12);
  head.add(bridge);
  const tip = mesh(sph(0.013, 12, 8), face, 0.104, -0.02, 0);
  tip.scale.set(0.85, 0.75, 1.25);
  head.add(tip);
  if (bareFace) {
    head.add(mesh(rbox(0.09, 0.06, 0.13, 0.03), SK, 0.012, -0.07, 0)); // jaw (behind the face patch)
    for (const z of [-1, 1]) {
      const ear = mesh(sph(0.024, 8, 6), SK, -0.005, -0.005, z * 0.094);
      ear.scale.set(0.8, 1.2, 0.5);
      head.add(ear);
    }
    if (s.mask !== undefined) {
      // face mask over the nose, mouth and chin
      const mk = cloth(s.mask, rim);
      head.add(mesh(rbox(0.1, 0.1, 0.17, 0.04), mk, 0.035, -0.06, 0));
      head.add(mesh(rbox(0.04, 0.045, 0.04, 0.015), mk, 0.1, -0.015, 0));
    }
  }
  const fast = (shell: THREE.Material) => {
    const hs = mesh(new THREE.SphereGeometry(0.124, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), shell, -0.006, 0.01, 0);
    hs.scale.set(1.08, 1.02, 1.0);
    head.add(hs);
    head.add(mesh(band(0.134, 0.012, 28), shell, -0.006, 0.012, 0)); // rim
    for (const z of [-1, 1]) {
      head.add(mesh(rbox(0.13, 0.02, 0.014, 0.004), M.polymer, -0.01, 0.028, z * 0.128)); // ARC rails
      // electronic hearing protection on the rail adapters
      head.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.046, 18).rotateX(Math.PI / 2), cloth(0x4a4f3a, rim), -0.005, -0.03, z * 0.112));
      head.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 14).rotateX(Math.PI / 2), M.polymer, -0.005, -0.03, z * 0.137));
      head.add(mesh(rbox(0.05, 0.03, 0.022, 0.008), cloth(0x4a4f3a, rim), -0.03, 0.025, z * 0.115));
      // side velcro panels
      head.add(mesh(rbox(0.06, 0.035, 0.006, 0.003), W, -0.035, 0.07, z * 0.122, z * 0.35, 0, 0));
      // shock cords over the shell
      const cr = Math.sqrt(0.136 * 0.136 - 0.02 * 0.02);
      head.add(mesh(new THREE.TorusGeometry(cr, 0.004, 4, 28, Math.PI), M.rubber, z * 0.045 - 0.01, 0.012, 0, 0, Math.PI / 2, 0));
    }
    head.add(mesh(rbox(0.006, 0.026, 0.038, 0.002), patchMat(0x8a8466), -0.04, 0.075, -0.124, -0.35, 0, 0)); // subdued flag patch
    head.add(along(cap(0.004, 0.06), M.rubber, v3(0.0, -0.05, -0.13), v3(0.1, -0.075, -0.03), 0.5)); // boom mic
    head.add(mesh(sph(0.01, 8, 6), M.rubber, 0.105, -0.077, -0.025));
    head.add(mesh(tubeX(0.012, 0.05), M.gunMetal, 0.03, 0.03, -0.142)); // helmet light
    head.add(mesh(rbox(0.07, 0.006, 0.06, 0.002), W, -0.02, 0.137, 0)); // top velcro
    head.add(mesh(rbox(0.045, 0.06, 0.09, 0.015), cloth(s.plate, rim), -0.14, 0.02, 0, 0, 0, 0.35)); // counterweight pouch
    head.add(mesh(rbox(0.02, 0.02, 0.03, 0.004), accent, -0.13, 0.08, 0)); // rear strobe
    // NVG shroud, mount arm and a binocular night-vision device flipped up
    head.add(mesh(rbox(0.024, 0.045, 0.055, 0.006), M.gunMetal, 0.125, 0.055, 0));
    head.add(mesh(rbox(0.03, 0.05, 0.05, 0.008), M.gunMetal, 0.14, 0.095, 0, 0, 0, -0.5));
    head.add(mesh(rbox(0.03, 0.025, 0.1, 0.008), M.gunMetal, 0.145, 0.13, 0));
    for (const z of [-0.036, 0.036]) {
      head.add(mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.075, 12), M.gunMetal, 0.13, 0.165, z, 0, 0, 0.6));
      head.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.004, 12), lens, 0.112, 0.196, z, 0, 0, 0.6));
    }
    head.add(mesh(rbox(0.012, 0.012, 0.03, 0.003), accentSoft, 0.15, 0.15, 0)); // IR illuminator
    head.add(limb(v3(0.03, -0.03, 0.11), v3(0.07, -0.1, 0.0), 0.004, 0.004, W)); // chin strap
    head.add(limb(v3(0.03, -0.03, -0.11), v3(0.07, -0.1, 0.0), 0.004, 0.004, W));
  };
  // wraparound ballistic sunglasses
  const eyepro = () => {
    head.add(mesh(rbox(0.012, 0.012, 0.17, 0.004), M.polymer, 0.095, 0.035, 0));
    for (const z of [-0.036, 0.036]) head.add(mesh(rbox(0.016, 0.036, 0.062, 0.012), lens, 0.098, 0.018, z));
    for (const z of [-1, 1]) head.add(mesh(rbox(0.1, 0.008, 0.006, 0.003), M.polymer, 0.05, 0.03, z * 0.092)); // temples
  };
  switch (s.helmet) {
    case 'fast':
      fast(H);
      eyepro();
      break;
    case 'visor':
      fast(H);
      head.add(
        mesh(
          new THREE.SphereGeometry(0.128, 20, 10, -Math.PI / 2.8, Math.PI / 1.4, Math.PI * 0.36, Math.PI * 0.26),
          new THREE.MeshStandardMaterial({
            color: 0x0a1018,
            emissive: new THREE.Color(s.accent),
            emissiveIntensity: 0.9,
            roughness: 0.05,
            metalness: 0.5,
            transparent: true,
            opacity: 0.85,
          }),
          0.0,
          0.0,
          0,
        ),
      );
      head.add(limb(v3(-0.05, 0.08, 0.12), v3(-0.12, 0.3, 0.12), 0.004, 0.003, M.rubber)); // helmet antenna
      break;
    case 'heavy': {
      const hs = mesh(new THREE.SphereGeometry(0.14, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), H, -0.01, 0.0, 0);
      hs.scale.set(1.08, 1.05, 1.02);
      head.add(hs);
      head.add(mesh(rbox(0.03, 0.12, 0.2, 0.02), visorGlass, 0.125, -0.015, 0)); // ballistic faceplate (tinted, see-through)
      head.add(mesh(rbox(0.045, 0.02, 0.21, 0.006), M.gunMetal, 0.118, 0.05, 0));
      head.add(mesh(rbox(0.008, 0.012, 0.16, 0.003), accent, 0.137, 0.02, 0)); // visor HUD line
      head.add(mesh(rbox(0.06, 0.08, 0.24, 0.02), H, -0.1, -0.08, 0)); // neck guard
      for (const z of [-1, 1]) head.add(mesh(rbox(0.1, 0.02, 0.012, 0.004), M.polymer, -0.01, 0.04, z * 0.145)); // rails
      break;
    }
    case 'hood': {
      // hood with a face opening at the front (double-sided so the inside shows)
      const hoodM = cloth(s.helmetColor, rim).clone();
      hoodM.side = THREE.DoubleSide;
      const hood = mesh(new THREE.SphereGeometry(0.135, 24, 12, Math.PI + 0.85, Math.PI * 2 - 1.7, 0, Math.PI * 0.62), hoodM, -0.02, 0.0, 0);
      hood.scale.set(1.15, 1.08, 1.0);
      head.add(hood);
      head.add(mesh(rbox(0.05, 0.07, 0.14, 0.02), cloth(0x0e0f11, rim), 0.08, -0.045, 0)); // face mask
      for (const z of [-0.035, 0.035]) {
        head.add(mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.05, 12).rotateZ(-Math.PI / 2), M.gunMetal, 0.11, 0.025, z)); // night-vision tubes
        head.add(mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.003, 12).rotateZ(Math.PI / 2), accent, 0.137, 0.025, z));
      }
      break;
    }
    case 'shell': {
      // riot-style helmet: white shell with a peaked brow, a clear amber face shield that
      // shows the face behind it, a grey chin strap and a helmet camera
      const dome = mesh(new THREE.SphereGeometry(0.13, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), H, -0.012, 0.012, 0);
      dome.scale.set(1.1, 0.98, 1.04);
      head.add(dome);
      head.add(mesh(rbox(0.07, 0.016, 0.25, 0.006), H, 0.09, 0.02, 0)); // peaked brow rim
      head.add(mesh(rbox(0.18, 0.03, 0.26, 0.012), H, -0.02, 0.012, 0)); // lower shell band
      const shield = mesh(new THREE.SphereGeometry(0.15, 28, 10, Math.PI - 1.15, 2.3, Math.PI * 0.46, Math.PI * 0.36), faceShield, -0.008, 0.012, 0);
      shield.scale.set(1.0, 1.0, 1.0);
      head.add(shield);
      head.add(mesh(rbox(0.02, 0.012, 0.2, 0.005), M.polymer, 0.135, -0.105, 0)); // shield lower lip
      for (const z of [-1, 1]) {
        head.add(mesh(rbox(0.045, 0.05, 0.02, 0.008), M.gunMetal, 0.03, 0.0, z * 0.142)); // visor pivots
        head.add(limb(v3(0.03, -0.01, z * 0.12), v3(0.03, -0.11, z * 0.06), 0.006, 0.006, M.webbing)); // chin strap
      }
      head.add(mesh(rbox(0.16, 0.014, 0.03, 0.006), livery, -0.02, 0.124, 0)); // crest stripe
      head.add(mesh(rbox(0.05, 0.03, 0.03, 0.01), M.gunMetal, -0.02, 0.05, 0.142)); // side camera
      head.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 10).rotateZ(Math.PI / 2), accent, 0.006, 0.05, 0.142));
      break;
    }
    case 'cap':
      head.add(mesh(new THREE.SphereGeometry(0.104, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), H, -0.005, 0.03, 0));
      head.add(mesh(rbox(0.1, 0.008, 0.15, 0.004), H, 0.09, 0.035, 0)); // brim
      head.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 14).rotateX(Math.PI / 2), M.polymer, 0, -0.01, 0.1)); // radio earpiece
      head.add(limb(v3(0.0, -0.01, 0.1), v3(0.07, -0.05, 0.06), 0.004, 0.003, M.rubber)); // boom mic
      break;
    case 'none': {
      // short dark hair and a lightweight headset
      const hr = mesh(new THREE.SphereGeometry(0.1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, -0.008, 0.012, 0);
      hr.scale.set(1.08, 1.15, 0.97);
      head.add(hr);
      head.add(mesh(rbox(0.05, 0.03, 0.14, 0.015), hair, -0.075, -0.03, 0)); // nape
      head.add(mesh(new THREE.TorusGeometry(0.105, 0.007, 6, 20, Math.PI), M.polymer, -0.01, 0.0, 0, 0, Math.PI / 2, 0)); // headband
      head.add(mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.02, 14).rotateX(Math.PI / 2), M.polymer, -0.005, -0.02, -0.105));
      head.add(along(cap(0.004, 0.05), M.rubber, v3(0.0, -0.035, -0.11), v3(0.095, -0.075, -0.035), 0.5)); // boom mic
      break;
    }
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
  // bladed stance: rifle shooters turn the chest so the support shoulder leads, which lets
  // that elbow bend under the handguard. The weapon (yawed back) and the head stay on target.
  const blade = s.hold === 'shoulder' ? 0.34 : s.hold === 'hip' ? 0.22 : 0;
  if (blade) {
    torso.rotation.y = -blade;
    const c = Math.cos(blade);
    const sn = Math.sin(blade);
    const x = wg.position.x;
    const z = wg.position.z;
    // pre-rotate so the weapon stays where it was in the figure's frame
    wg.position.x = x * c + z * sn;
    wg.position.z = -x * sn + z * c;
    wg.rotation.y += blade;
    head.rotation.y = blade * 0.85;
  }
  // arms and weapon hang on a rig pivoting about the shoulder line: tilting it raises the
  // muzzle (high ready) near walls while both shoulders stay put and the hands stay on the gun
  const rig = new THREE.Group();
  rig.position.set(0, 0.6, 0);
  torso.add(rig);
  const rigIn = new THREE.Group();
  rigIn.position.set(0, -0.6, 0);
  rig.add(rigIn);
  extra.rig = rig;
  rigIn.add(wg);
  extra.weapon = wg;
  const muzzle = new THREE.Object3D(); // effect anchor: muzzle flash and tracer origin
  muzzle.position.copy(wp.muzzle);
  wg.add(muzzle);
  extra.muzzle = muzzle;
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
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.1),
      new THREE.MeshBasicMaterial({
        map: TX.textDecal('SECURITY', {
          color: 'rgba(240,244,250,0.95)',
          w: 512,
          h: 128,
          worn: false,
        }),
        transparent: true,
        depthWrite: false,
      }),
    );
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
    rigIn.add(arm);
    const S = v3(0.0, 0.6, side * 0.215 * b);
    const Hn = side === 1 ? handR : handL;
    const pole = side === 1 ? v3(-0.35, -0.7, 0.7) : v3(-0.1, -0.85, -0.6);
    const E = ik(S, Hn, 0.31, 0.3, pole);
    const out = v3(0, 0, side);
    const dl = mesh(sph(0.08, 16, 10), U, S.x + 0.005, S.y + 0.005, S.z); // deltoid
    dl.scale.set(1.05, 0.9, 1.0);
    arm.add(dl);
    // upper arm: deltoid into biceps / triceps, narrowing at the elbow; the sleeve creases there
    const armOut = v3(0, 0, side);
    arm.add(organic(S, E, armOut, { r: [[0, 0.074], [0.25, 0.07], [0.55, 0.066], [0.88, 0.056], [1, 0.054]], ex: 1.05, ez: 0.95, folds: 0.06, foldAt: [[0, 0.2], [0.6, 0.3], [1, 1]], seed: side * 3 + 2 }, U));
    // shoulder pocket with a velcro patch panel
    arm.add(along(rbox(0.06, 0.1, 0.06, 0.015), U, S, E, 0.35, out.clone().multiplyScalar(0.035)));
    arm.add(along(rbox(0.045, 0.06, 0.045, 0.004), side === -1 ? patchMat(0x8a8466) : W, S, E, 0.3, out.clone().multiplyScalar(0.045)));
    arm.add(mesh(sph(0.056, 12, 8), U, E.x, E.y, E.z));
    if (s.rolled) {
      // sleeve rolled just below the elbow, bare forearm
      arm.add(along(new THREE.CylinderGeometry(0.066, 0.064, 0.07, 16), U, E, Hn, 0.1));
      arm.add(organic(E.clone().lerp(Hn, 0.12), Hn, armOut, { r: [[0, 0.05], [0.25, 0.052], [0.75, 0.04], [1, 0.036]], ex: 0.85, ez: 1.08, rings: 10, seg: 14 }, SK));
    } else {
      arm.add(organic(E, Hn, armOut, { r: [[0, 0.056], [0.25, 0.058], [0.8, 0.045], [1, 0.042]], ex: 0.88, ez: 1.05, folds: 0.05, foldAt: [[0, 1], [0.3, 0.3], [1, 0.4]], seed: side * 5 + 4 }, U));
      arm.add(limb(E.clone().lerp(Hn, 0.8), Hn, 0.048, 0.046, U)); // velcro cuff
    }
    if (!s.enemy) {
      // low-profile elbow pad
      const ep = mesh(sph(0.05, 12, 8), GH, E.x - 0.02, E.y - 0.01, E.z + side * 0.02);
      ep.scale.set(1.1, 0.8, 1.0);
      arm.add(ep);
    }
    const dir = new THREE.Vector3().subVectors(Hn, E).normalize();
    if (side === -1 && s.rolled) {
      // wrist watch
      arm.add(along(new THREE.CylinderGeometry(0.044, 0.044, 0.025, 14), M.rubber, E, Hn, 0.82));
      arm.add(mesh(rbox(0.035, 0.012, 0.035, 0.006), M.gunMetal, Hn.x - dir.x * 0.05, Hn.y - dir.y * 0.05 + 0.04, Hn.z - dir.z * 0.05));
    }
    // the hand: palm, four curled fingers closed around the grip or handguard, and a thumb
    hand(arm, Hn, dir, side === 1 ? v3(0, 1, 0) : v3(1, 0, 0), side, GL, s.fingerless ? SK : GL);
    if (shell) {
      // angular layered pauldron with a red edge
      arm.add(mesh(rbox(0.19, 0.05, 0.14, 0.018), AR, S.x, S.y + 0.06, S.z + side * 0.03, side * 0.35, 0, 0));
      arm.add(mesh(rbox(0.17, 0.04, 0.12, 0.016), AR, S.x, S.y + 0.005, S.z + side * 0.075, side * 0.75, 0, 0));
      arm.add(mesh(rbox(0.172, 0.012, 0.02, 0.004), livery, S.x, S.y - 0.02, S.z + side * 0.125, side * 0.75, 0, 0));
      arm.add(organic(S.clone().lerp(E, 0.3), S.clone().lerp(E, 0.78), armOut, { r: [[0, 0.08], [1, 0.07]], ex: 1.08, ez: 1.02, rings: 6, seg: 18 }, AR)); // upper arm plate
      arm.add(organic(E.clone().lerp(Hn, 0.18), E.clone().lerp(Hn, 0.8), armOut, { r: [[0, 0.07], [1, 0.058]], ex: 0.95, ez: 1.12, rings: 6, seg: 18 }, AR)); // bracer
    }
    if (s.heavy) {
      const pad = mesh(sph(0.08, 14, 10), GH, S.x, S.y + 0.03, S.z + side * 0.012);
      pad.scale.set(1.1, 0.62, 1.05);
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
    root,
    body,
    legL: legs[0],
    legR: legs[1],
    kneeL: knees[0],
    kneeR: knees[1],
    torso,
    armL: arms[0],
    armR: arms[1],
    accent: [accent, accentSoft],
    phase: 0,
    dead: -1,
    flinch: 0,
    meshes,
    holo: null,
    origMats: new Map(),
    extra,
  };
}

/**
 * Kit looks. The whole crew dresses as a modern military unit: tactical helmet, plate
 * carrier with pouches, elbow and knee pads, camouflaged cargo trousers, combat boots,
 * gloves and a long gun, in military greens with field wear. Kits differ by pattern,
 * gear color, pack and weapon.
 */
export const KIT_LOOK: Record<string, Omit<SoldierStyle, 'accent'>> = {
  // MultiCam, shotgun and breaching charges
  breacher: {
    uniform: 0x6e6a48,
    pants: 0x625e40,
    plate: 0x6c6a4a,
    helmet: 'fast',
    helmetColor: 0x8a8462,
    helmetCamo: 'mtp',
    pack: 'charges',
    weapon: 'shotgun',
    hold: 'shoulder',
    bulk: 1.14,
    heavy: true,
    camo: 'mtp',
    plateCamo: 'mtp',
    shirtCamo: true,
    boots: 0x7a6a52,
    gloves: 0x4a4636,
    beard: true,
  },
  // woodland pattern, suppressed carbine, hydration pack
  shade: {
    uniform: 0x4e5236,
    pants: 0x4e5236,
    plate: 0x4a5034,
    helmet: 'fast',
    helmetColor: 0x4a5034,
    helmetCamo: 'woodland',
    pack: 'hydration',
    weapon: 'carbine',
    hold: 'shoulder',
    bulk: 0.98,
    camo: 'woodland',
    shirtCamo: true,
    boots: 0x3a3428,
    gloves: 0x2c2e26,
  },
  // olive drab pattern with a ranger-green carrier and the light machine gun
  gunner: {
    uniform: 0x5c6a48,
    pants: 0x5c6a48,
    plate: 0x434a33,
    helmet: 'fast',
    helmetColor: 0x434a33,
    helmetCamo: 'olive',
    pack: 'ammo',
    weapon: 'lmg',
    hold: 'hip',
    bulk: 1.18,
    furniture: 'black',
    camo: 'olive',
    shirtCamo: true,
    boots: 0x4a3a2c,
    gloves: 0x2a2c24,
    kneePad: 0x2e3326,
    tallBoots: true,
    beard: true,
  },
  // green woodland camouflage head to toe, face mask, carbine with the arc emitter
  tech: {
    uniform: 0x56603e,
    pants: 0x56603e,
    plate: 0x4c5636,
    helmet: 'fast',
    helmetColor: 0x4f5638,
    helmetCamo: 'forest',
    pack: 'antenna',
    weapon: 'carbine',
    hold: 'shoulder',
    bulk: 1.04,
    furniture: 'fde',
    camo: 'forest',
    shirtCamo: true,
    plateCamo: 'forest',
    boots: 0x8a7a5c,
    gloves: 0x2a2c2a,
    kneePad: 0x6a6a50,
    tallBoots: true,
    mask: 0x4a5636,
  },
};

/**
 * Enemy looks: a corporate security force in battle-worn white hard-shell armor over a
 * black undersuit (an original design). Types differ by build, weapon and fittings.
 */
export const ENEMY_LOOK: Record<string, Omit<SoldierStyle, 'accent'>> = {
  guard: {
    uniform: 0x17181b,
    pants: 0x17181b,
    plate: 0xe6e8eb,
    helmet: 'shell',
    helmetColor: 0xe6e8eb,
    armor: 'shell',
    pack: 'radio',
    weapon: 'rifle',
    hold: 'shoulder',
    bulk: 1.02,
    enemy: true,
  },
  rusher: {
    uniform: 0x17181b,
    pants: 0x17181b,
    plate: 0xe6e8eb,
    helmet: 'shell',
    helmetColor: 0xe6e8eb,
    armor: 'shell',
    pack: 'none',
    weapon: 'baton',
    hold: 'onehand',
    bulk: 1.28,
    heavy: true,
    enemy: true,
  },
  sniper: {
    uniform: 0x17181b,
    pants: 0x17181b,
    plate: 0xe6e8eb,
    helmet: 'shell',
    helmetColor: 0xe6e8eb,
    armor: 'shell',
    pack: 'radio',
    weapon: 'sniper',
    hold: 'shoulder',
    bulk: 0.98,
    enemy: true,
  },
  shield: {
    uniform: 0x17181b,
    pants: 0x17181b,
    plate: 0xe6e8eb,
    helmet: 'shell',
    helmetColor: 0xe6e8eb,
    armor: 'shell',
    pack: 'none',
    weapon: 'pistol',
    hold: 'shield',
    bulk: 1.16,
    heavy: true,
    enemy: true,
  },
};

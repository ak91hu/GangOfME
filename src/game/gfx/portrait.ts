// Character portraits for the UI: the procedural 3D soldiers are rendered once, offscreen,
// in a studio light rig (cool key, colored rim) to transparent images. `full` is a
// three-quarter full-body shot for kit cards and the menu lineup; `bust` is a head-and-
// shoulders crop for the HUD roster and intel tiles. The renderer is disposed afterwards.
import * as THREE from 'three';
import type { EnemyType } from '../../core/level';
import type { KitId } from '../../core/types';
import { C } from '../palette';
import * as MD from './models';

export type PortraitKey = KitId | EnemyType;
export interface Portrait {
  full: HTMLCanvasElement;
  bust: HTMLCanvasElement;
  fullUrl: string;
  bustUrl: string;
}

const KITS: KitId[] = ['breacher', 'shade', 'gunner', 'tech'];
const ENEMIES: EnemyType[] = ['guard', 'rusher', 'sniper', 'shield', 'drone'];
const cache = new Map<PortraitKey, Portrait>();
let failed = false;

const FULL_W = 300;
const FULL_H = 420;
const BUST = 192;

function copy(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(src, 0, 0, w, h);
  return c;
}

function renderAll(): void {
  const canvas = document.createElement('canvas');
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1);
  gl.setClearColor(0x000000, 0);
  gl.toneMapping = THREE.AgXToneMapping;
  gl.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0x8aa4cc, 0x10141c, 0.8));
  const key = new THREE.DirectionalLight(0xf2f5ff, 2.8);
  key.position.set(3, 4, 5);
  scene.add(key);
  const rimA = new THREE.DirectionalLight(0x2ee6ff, 4);
  rimA.position.set(-4, 3, -4);
  scene.add(rimA);
  const rimB = new THREE.DirectionalLight(0xffb070, 2);
  rimB.position.set(4, 2, -3);
  scene.add(rimB);
  const cam = new THREE.PerspectiveCamera(22, FULL_W / FULL_H, 0.1, 50);

  const shoot = (key: PortraitKey, f: MD.Figure | null, obj: THREE.Object3D, enemy: boolean, drone = false) => {
    rimA.color.set(enemy ? 0xff3b4e : 0x2ee6ff);
    scene.add(obj);
    if (f) {
      const aim = Math.PI / 2 - 0.6; // three-quarter view, weapon toward screen right
      for (let i = 0; i < 6; i++) MD.animateFigure(f, 0.1, 0, aim, aim, 1.2 + i * 0.1);
    }
    obj.updateMatrixWorld(true);
    // full body
    gl.setSize(FULL_W, FULL_H, false);
    cam.aspect = FULL_W / FULL_H;
    cam.fov = 22;
    if (drone) {
      cam.position.set(0, 2.6, 4.2);
      cam.lookAt(0, 1.6, 0);
    } else {
      cam.position.set(0.25, 1.35, 7.0);
      cam.lookAt(0.25, 1.08, 0);
    }
    cam.updateProjectionMatrix();
    gl.render(scene, cam);
    const full = copy(canvas, FULL_W, FULL_H);
    // head and shoulders
    gl.setSize(BUST, BUST, false);
    cam.aspect = 1;
    cam.fov = 20;
    if (drone) {
      cam.position.set(0, 2.4, 2.6);
      cam.lookAt(0, 1.75, 0);
    } else {
      cam.position.set(0.35, 2.0, 2.9);
      cam.lookAt(0.12, 1.86, 0);
    }
    cam.updateProjectionMatrix();
    gl.render(scene, cam);
    const bust = copy(canvas, BUST, BUST);
    scene.remove(obj);
    cache.set(key, { full, bust, fullUrl: full.toDataURL('image/png'), bustUrl: bust.toDataURL('image/png') });
  };

  for (const k of KITS) {
    const f = MD.operative(k, C.present);
    shoot(k, f, f.root, false);
  }
  for (const e of ENEMIES) {
    if (e === 'drone') {
      const d = MD.drone();
      d.root.position.y = 1.6;
      d.root.rotation.y = -0.5;
      shoot(e, null, d.root, true, true);
    } else {
      const f = MD.enemyFigure(e);
      shoot(e, f, f.root, true);
    }
  }
  gl.dispose();
  gl.forceContextLoss();
}

/** Portrait of a kit operative or an enemy type (rendered on first use; null if WebGL fails). */
export function portrait(key: PortraitKey): Portrait | null {
  if (!cache.size && !failed) {
    try {
      renderAll();
    } catch (e) {
      console.warn('portraits unavailable', e);
      failed = true;
    }
  }
  return cache.get(key) ?? null;
}

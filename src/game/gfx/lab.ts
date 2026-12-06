// Model lab (`?lab`): a studio lineup of every operative and enemy on wet asphalt,
// for checking the procedural models up close and for the README cast image.
// `?lab=top` uses the in-game 58° camera at close zoom instead; `?lab=faces` is a head-and-
// shoulders row of the generated faces (the operatives' shared face, then enemies).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { KitId } from '../../core/types';
import { C, echoColor } from '../palette';
import * as MD from './models';
import * as TX from './textures';

export function runLab(mode: string): void {
  document.body.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
  document.body.appendChild(canvas);
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true });
  gl.setPixelRatio(Math.min(2, window.devicePixelRatio));
  gl.setSize(window.innerWidth, window.innerHeight, false);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFSoftShadowMap;
  gl.toneMapping = THREE.AgXToneMapping;
  gl.toneMappingExposure = 1.2;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05080e);
  scene.fog = new THREE.Fog(0x05080e, 9, 22);
  const cam = new THREE.PerspectiveCamera(mode === 'top' ? 30 : 28, window.innerWidth / window.innerHeight, 0.1, 100);

  // wet asphalt floor
  const a = TX.asphalt();
  for (const t of [a.map, a.roughnessMap, a.normalMap]) t.repeat.set(4, 2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), new THREE.MeshStandardMaterial({ ...a, color: 0x8a92a2, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // a painted block wall behind the lineup
  const wt = TX.interiorWall();
  const wallMat = new THREE.MeshStandardMaterial({ ...wt, roughness: 1 });
  for (const t of [wallMat.map!, wallMat.roughnessMap!, wallMat.normalMap!]) t.repeat.set(16, 1);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(16, 2.7), wallMat);
  wall.position.set(0, 1.35, -2.2);
  wall.receiveShadow = true;
  scene.add(wall);

  // lights: cool key, warm sodium fill, colored rim lights
  scene.add(new THREE.HemisphereLight(0x8aa0c0, 0x10131a, 1.1));
  const key = new THREE.DirectionalLight(0xe8eeff, 2.4);
  key.position.set(3, 8, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 6, bottom: -6 });
  key.shadow.bias = -0.0004;
  scene.add(key);
  const sodium = new THREE.PointLight(0xff9a40, 14, 14, 1.6);
  sodium.position.set(-5, 4, 2);
  scene.add(sodium);
  const rimL = new THREE.SpotLight(0x2ee6ff, 14, 20, 0.7, 0.5, 1.2);
  rimL.position.set(-6, 3, -4);
  scene.add(rimL);
  const rimR = new THREE.SpotLight(0xff4fd8, 12, 20, 0.7, 0.5, 1.2);
  rimR.position.set(6, 3, -4);
  scene.add(rimR);

  // the cast
  const figs: MD.Figure[] = [];
  const kits: KitId[] = ['shade', 'tech', 'gunner', 'breacher'];
  kits.forEach((k, i) => {
    const f = MD.operative(k, i === 3 ? C.present : echoColor(i));
    f.root.position.set(-5.1 + i * 1.2, 0, 0.2);
    scene.add(f.root);
    figs.push(f);
  });
  (['guard', 'sniper', 'shield', 'rusher'] as const).forEach((tp, i) => {
    const f = MD.enemyFigure(tp);
    f.root.position.set(0.3 + i * 1.2, 0, 0.2);
    scene.add(f.root);
    figs.push(f);
  });
  const dr = MD.drone();
  dr.root.position.set(5.2, 1.9, -0.6);
  scene.add(dr.root);
  // one echo as a hologram
  const holo = MD.operative('shade', echoColor(0));
  MD.setHologram(holo, echoColor(0));
  holo.root.position.set(-5.6, 0, -1.2);
  scene.add(holo.root);

  if (mode === 'faces') {
    // replace the lineup with a row of bare-headed faces, turned toward the camera
    for (const f of figs) scene.remove(f.root);
    scene.remove(dr.root, holo.root);
    figs.length = 0;
    const row: MD.Figure[] = [MD.operative('gunner', C.present)];
    for (let i = 0; i < 5; i++) row.push(MD.enemyFigure('guard', i * 5 + 1));
    row.forEach((f, i) => {
      f.root.position.set(-1.375 + i * 0.55, 0, 0.2);
      scene.add(f.root);
      figs.push(f);
    });
    cam.fov = 8;
    cam.position.set(0, 2.2, 6.2);
    cam.lookAt(0, 2.12, 0);
    cam.updateProjectionMatrix();
  } else if (mode === 'top') {
    cam.position.set(0, 9.5, 6);
    cam.lookAt(0, 0.6, 0);
  } else {
    cam.position.set(-0.2, 2.0, 10.6);
    cam.lookAt(0, 1.0, 0);
  }
  const composer = new EffectComposer(gl);
  composer.addPass(new RenderPass(scene, cam));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.5, 0.5, 0.85));
  composer.addPass(new OutputPass());
  composer.setSize(window.innerWidth, window.innerHeight);
  let t = 0;
  const frame = (dt: number) => {
    t += dt;
    figs.forEach((f, i) => {
      const aim = mode === 'faces' ? Math.PI / 2 - 0.25 : Math.PI / 2 - 0.85 + Math.sin(t * 0.5 + i) * 0.1;
      f.root.rotation.y = -aim;
      MD.animateFigure(f, dt, 0, 0, aim, t);
    });
    holo.root.rotation.y = -(Math.PI / 2 - 0.4);
    MD.animateFigure(holo, dt, 0, 0, Math.PI / 2 - 0.4, t);
    for (const r of dr.rotors) r.rotation.y += dt * 50;
    composer.render(dt);
  };
  (window as any).__labFrame = frame;
  let last = performance.now();
  const loop = (now: number) => {
    frame(Math.min(0.05, (now - last) / 1000));
    last = now;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

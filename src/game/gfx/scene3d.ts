// Three.js renderer: a perspective top-down view of a rainy neon-noir world.
// 1 tile = 1 m. Simulation (x, y) maps to Three (x, 0, y); the camera sits south of
// the target looking north with a 58° tilt and a 30° vertical field of view, so
// screen up is world north, as in the simulation.
// The renderer only reads the World; it never changes simulation state.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import BAL from '../../core/balance.json';
import { ONE } from '../../core/fixed';
import type { LevelDef } from '../../core/level';
import { T, blocksSight } from '../../core/map';
import type { SimEvent, Vfx } from '../../core/types';
import type { World } from '../../core/world';
import { C, GLYPH, ROMAN, echoColor, hexA, unitColor } from '../palette';
import { profile } from '../save';
import * as MD from './models';
import { ContourPass, type HazeLight } from './outline';
import { buildCover, buildWallDressing, containerDetail } from './props';
import { buildFloorDecals } from './decor';
import { buildWallTops } from './walltop';
import * as TX from './textures';

const f = (v: number) => v / ONE;
const RAD = (Math.PI * 2) / 4096;
const WALL_H = 2.7;
const HOLES = 256; // bullet holes kept on the walls (oldest are reused)
const TMP_OBJ = new THREE.Object3D();
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
const CONT_H = 2.6;

export interface Ghost {
  t: number;
  x: number;
  y: number;
  color: string;
  label: string;
}

interface TextParticle {
  x: number;
  y: number;
  h: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  text: string;
  size: number;
}

interface FxObj {
  obj: THREE.Object3D;
  life: number;
  max: number;
  update: (k: number, dt: number) => void;
}

interface UnitView {
  tuck: number; // weapon raised near walls (0..1)
  fig: MD.Figure;
  ring: THREE.Mesh;
  shield: THREE.Mesh;
  lastX: number;
  lastY: number;
  speed: number;
  moveA: number;
  holoColor: string | null;
  wasAlive: boolean;
  fade: number;
}

interface EnemyView {
  fig: MD.Figure | null;
  drone: ReturnType<typeof MD.drone> | null;
  cone: THREE.Mesh | null;
  laser: THREE.Mesh | null;
  lastX: number;
  lastY: number;
  speed: number;
  moveA: number;
  wasAlive: boolean;
  hitFlash: number;
  tuck: number; // weapon raised near walls (0..1)
}

/** Simple geometry builder with automatic winding from the requested normal. */
class Geo {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], uv: number[][]): void {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const flip = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0;
    const base = this.pos.length / 3;
    const pts = flip ? [a, d, c, b] : [a, b, c, d];
    const uvs = flip ? [uv[0], uv[3], uv[2], uv[1]] : uv;
    for (let i = 0; i < 4; i++) {
      this.pos.push(...pts[i]);
      this.nor.push(...n);
      this.uv.push(...uvs[i]);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// --- post-processing shader: vignette, grain, chromatic offset, VHS rewind, fracture, flash, alarm ---
const PostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRewind: { value: 0 },
    uFracture: { value: 0 },
    uFlash: { value: 0 },
    uAlarm: { value: 0 },
    uHurt: { value: 0 },
    uGrain: { value: 0.05 },
    uFreeze: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uRewind, uFracture, uFlash, uAlarm, uHurt, uGrain, uFreeze;
    varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      // VHS rewind: horizontal tearing and rolling bars
      if (uRewind > 0.0) {
        float line = floor(uv.y * 120.0);
        uv.x += (rnd(vec2(line, floor(uTime*30.0))) - 0.5) * 0.04 * uRewind;
        uv.y = fract(uv.y + uTime * 0.6 * uRewind);
      }
      vec2 c = uv - 0.5;
      float ca = 0.0035 * dot(c, c) * 4.0 + uRewind * 0.012 + uFracture * 0.004; // lens fringe toward the edges
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ca).b;
      // time fracture: cold desaturation
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(l) * vec3(0.75, 1.0, 1.15), uFracture * 0.65);
      // rewind: noise and scanlines
      if (uRewind > 0.0) {
        col = mix(col, vec3(l) * vec3(0.8, 0.9, 1.1), uRewind * 0.5);
        col += (rnd(uv * 900.0 + uTime) - 0.5) * 0.25 * uRewind;
        col *= 0.85 + 0.15 * sin(uv.y * 700.0);
        float bar = smoothstep(0.0, 0.02, abs(fract(uv.y * 3.0 - uTime * 2.0) - 0.5) - 0.46);
        col += bar * 0.15 * uRewind;
      }
      // film grade: teal shadows, warm highlights, gentle S-curve, slightly lifted blacks
      float lg = dot(col, vec3(0.299, 0.587, 0.114));
      col *= mix(vec3(0.9, 1.0, 1.08), vec3(1.06, 1.0, 0.92), smoothstep(0.05, 0.6, lg));
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
      col = col * 0.97 + 0.012;
      float d = length(c);
      col *= 1.0 - smoothstep(0.4, 1.0, d) * 0.45; // lens vignette
      col += vec3(1.0, 0.1, 0.15) * smoothstep(0.35, 0.8, d) * uAlarm;
      col += vec3(1.0, 0.0, 0.05) * smoothstep(0.3, 0.75, d) * uHurt;
      // 35 mm grain: clumped at two scales, new pattern each film frame (24 fps), strongest in mid-tones
      float ft = uFreeze > 0.5 ? 0.0 : floor(uTime * 24.0);
      vec2 gp = gl_FragCoord.xy;
      float gn = rnd(floor(gp / 1.5) + ft * vec2(17.13, 5.71)) + 0.6 * rnd(floor(gp / 3.0) + ft * vec2(3.7, 11.3)) - 0.8;
      float gl = dot(col, vec3(0.299, 0.587, 0.114));
      col += gn * uGrain * (0.5 + 1.6 * gl * (1.0 - gl)) * vec3(1.0, 0.97, 1.04);
      col = mix(col, vec3(1.0), uFlash);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const TMP_COL = new THREE.Color();

export class Renderer3D {
  readonly canvas: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D; // 2D overlay for world-anchored markers
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 220);
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private post!: ShaderPass;
  private scenePass!: ContourPass;
  private ftEma = 1 / 60; // smoothed frame time (s)
  private slowFor = 0; // how long frames have been too slow (s)
  private dprCap = 2;
  private ao = 0.9;
  private rimLight!: THREE.DirectionalLight;
  private hazeLights: HazeLight[] = [];
  private glassMats?: { pane: THREE.MeshStandardMaterial; frost: THREE.MeshStandardMaterial; alu: THREE.MeshStandardMaterial; gasket: THREE.MeshStandardMaterial; shard: THREE.MeshStandardMaterial };
  W = 0;
  H = 0;
  dpr = 1;
  scale = 40; // CSS pixels per metre at the camera target (for HUD sizing)
  time = 0;
  flash = 0;
  flashColor = '#ffffff';
  shakeAmp = 0;
  ghosts: Ghost[] = [];
  noRainNoise = false;
  hurt = 0;
  rewind = 0;
  private camX = 0;
  private prevCamX = 0;
  private prevCamY = 0;
  /** Offset (CSS px) the HUD plates drift by: helmet-display inertia. */
  readonly hudSway = { x: 0, y: 0 };
  private camY = 0;
  private camInit = false;
  private shake = new THREE.Vector3();
  private dist = 30;
  /** View zoom: > 1 moves the camera closer (automated demo runs and the menu backdrop). */
  zoom = 1;
  zoomTarget = 1;

  // level
  private levelId = '';
  private levelGroup = new THREE.Group();
  private dynGroup = new THREE.Group(); // walls / glass (rebuilt when the grid changes)
  private gridSig = '';
  private gates: { mesh: THREE.Object3D; idx: number; light: THREE.Mesh }[] = [];
  private lasers: { mesh: THREE.Object3D; idx: number }[] = [];
  private exitCols: { obj: THREE.Group; e: World['exits'][number]; heli: ReturnType<typeof MD.helicopter> | null; k: number }[] = [];
  private fixtures: { x: number; y: number; h: number; color: number; intensity: number; dist: number }[] = [];
  private water: THREE.Mesh | null = null;
  private beacons: { x: number; y: number }[] = [];

  // lights
  private lampPool: THREE.PointLight[] = [];
  private unitPool: THREE.PointLight[] = [];
  private fxPool: { l: THREE.PointLight; life: number; max: number; peak: number }[] = [];
  private alarmPool: THREE.SpotLight[] = [];
  private moon!: THREE.DirectionalLight;

  // entities (rebuilt for every World instance)
  private worldRef: World | null = null;
  private entGroup = new THREE.Group();
  private units = new Map<number, UnitView>();
  private enemies = new Map<number, EnemyView>();
  private turrets = new Map<number, { m: ReturnType<typeof MD.turretModel>; cone: THREE.Mesh }>();
  private cams = new Map<number, { m: ReturnType<typeof MD.cameraModel>; cone: THREE.Mesh }>();
  private loot = new Map<number, THREE.Group>();
  private terms = new Map<number, ReturnType<typeof MD.terminalModel>>();
  private barrels = new Map<number, THREE.Group>();
  private charges = new Map<number, ReturnType<typeof MD.chargeModel>>();
  private smokes: THREE.Sprite[] = [];
  private decoys = new Map<number, MD.Figure>();
  private walls = new Map<number, THREE.Mesh>();
  private fx: FxObj[] = [];
  private texts: TextParticle[] = [];

  // atmosphere
  private rain!: THREE.LineSegments;
  private rainPos!: Float32Array;
  private splashes!: THREE.InstancedMesh;
  private splashLife: Float32Array = new Float32Array(80);
  private splashXY: Float32Array = new Float32Array(160);
  private tex = {
    soft: TX.softDot(),
    smoke: TX.smokePuff(),
    star: TX.muzzleStar(),
    streak: TX.tracerStreak(),
  };
  // shared shot-effect geometry (flagged so disposeTree leaves it alone)
  private shotGeo = {
    plane: shared(new THREE.PlaneGeometry(1, 1)),
    cone: shared(new THREE.CylinderGeometry(0.075, 0.004, 1, 10, 1, true).rotateZ(Math.PI / 2).translate(0.5, 0, 0)),
    casing: shared(new THREE.CylinderGeometry(0.0055, 0.0055, 0.03, 6).rotateX(Math.PI / 2)),
    ring: shared(new THREE.RingGeometry(0.75, 1, 32)),
  };
  private brass = new THREE.MeshStandardMaterial({ color: 0xc8a050, metalness: 0.85, roughness: 0.35 });
  // bullet holes: one instanced mesh, a ring buffer of wall decals
  private holes!: THREE.InstancedMesh;
  private holeTile = new Int32Array(HOLES).fill(-1);
  private holeNext = 0;
  private lastImpact = { x: NaN, y: NaN };

  constructor(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d')!;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping; // punchier contrast and saturation than AgX
    this.gl.toneMappingExposure = 1.05;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(0x04070d);
    this.setupEnvironment();
    this.setupLights();
    this.setupAtmosphere();
    this.scene.add(this.levelGroup, this.dynGroup, this.entGroup);
    // composer targets carry a depth texture (for the contour pass) and 4× MSAA
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    rt.depthTexture = new THREE.DepthTexture(1, 1);
    this.composer = new EffectComposer(this.gl, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.scenePass = new ContourPass(this.camera, rt.depthTexture);
    this.composer.addPass(this.scenePass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.35, 0.9);
    this.composer.addPass(this.bloom);
    this.post = new ShaderPass(PostShader);
    this.composer.addPass(this.post);
    this.composer.addPass(new OutputPass());
  }

  // --- setup -------------------------------------------------------------------------
  private setupEnvironment(): void {
    // a dark neon "city" environment so wet surfaces reflect coloured light
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x05070c);
    const add = (color: number, x: number, y: number, z: number, w: number, h: number, k: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    add(0xff9a3d, 8, 6, 4, 6, 2, 2.5);
    add(0x2ee6ff, -8, 5, -2, 4, 1.2, 2.5);
    add(0xff4fd8, 2, 4, -9, 3, 1, 2.2);
    add(0x8fb3ff, 0, 12, 0, 14, 14, 0.25);
    add(0xffb020, -5, 3, 8, 3, 1, 1.6);
    const pm = new THREE.PMREMGenerator(this.gl);
    this.scene.environment = pm.fromScene(env, 0.04).texture;
    this.scene.environmentIntensity = 0.4;
    pm.dispose();
  }

  private setupLights(): void {
    this.scene.add(new THREE.HemisphereLight(0x8094b8, 0x2a2620, 0.85));
    this.moon = new THREE.DirectionalLight(0xf2f0ff, 2.4);
    this.moon.position.set(-16, 24, 12);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(3072, 3072);
    const sc = this.moon.shadow.camera;
    sc.left = -26;
    sc.right = 26;
    sc.top = 20;
    sc.bottom = -20;
    sc.near = 1;
    sc.far = 90;
    this.moon.shadow.bias = -0.0005;
    this.moon.shadow.normalBias = 0.03;
    this.scene.add(this.moon, this.moon.target);
    // overhead bay light from behind the subjects: a cool rim along heads, shoulders and weapons
    this.rimLight = new THREE.DirectionalLight(0xdce8ff, 1.3);
    this.scene.add(this.rimLight, this.rimLight.target);
    for (let i = 0; i < 8; i++) {
      const l = new THREE.PointLight(0xffa64a, 0, 14, 1.6);
      this.lampPool.push(l);
      this.scene.add(l);
    }
    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight(0x2ee6ff, 0, 6, 1.6);
      this.unitPool.push(l);
      this.scene.add(l);
    }
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffc070, 0, 10, 2);
      this.fxPool.push({ l, life: 0, max: 1, peak: 0 });
      this.scene.add(l);
    }
    for (let i = 0; i < 2; i++) {
      const s = new THREE.SpotLight(0xff2030, 0, 26, Math.PI / 7, 0.5, 1.3);
      this.alarmPool.push(s);
      this.scene.add(s, s.target);
    }
  }

  private setupAtmosphere(): void {
    const N = 1600;
    this.rainPos = new Float32Array(N * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    for (let i = 0; i < N; i++) this.resetDrop(i, true);
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x9fb4d8, transparent: true, opacity: 0.09, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
    const ringG = new THREE.RingGeometry(0.06, 0.09, 16);
    ringG.rotateX(-Math.PI / 2);
    this.splashes = new THREE.InstancedMesh(ringG, new THREE.MeshBasicMaterial({ color: 0x8a98b0, transparent: true, opacity: 0.05, depthWrite: false }), 80);
    this.splashes.frustumCulled = false;
    this.scene.add(this.splashes);
    this.holes = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshStandardMaterial({ map: TX.bulletHole(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      HOLES,
    );
    this.holes.frustumCulled = false;
    this.holes.count = 0;
    this.holes.receiveShadow = true;
    this.scene.add(this.holes);
  }

  private clearHoles(): void {
    this.holes.count = 0;
    this.holeNext = 0;
    this.holeTile.fill(-1);
  }

  private resetDrop(i: number, any: boolean): void {
    const x = this.camX + (Math.random() - 0.5) * 44;
    const z = this.camY + (Math.random() - 0.5) * 30;
    const y = any ? Math.random() * 16 : 14 + Math.random() * 4;
    const p = this.rainPos;
    p[i * 6] = x;
    p[i * 6 + 1] = y;
    p[i * 6 + 2] = z;
    p[i * 6 + 3] = x + 0.05;
    p[i * 6 + 4] = y - 0.55;
    p[i * 6 + 5] = z + 0.08;
  }

  /**
   * Adaptive quality: when frames stay slower than ~42 fps for 3 s, step down once per
   * episode: first the render resolution (2 → 1.5 → 1 device pixels per CSS pixel), then
   * ambient occlusion. Never steps back up within a session, so it cannot oscillate.
   */
  /** Off for the deterministic capture script (its frame times are synthetic). */
  adaptive = true;
  private adaptQuality(dt: number): void {
    if (dt <= 0 || !this.adaptive) return;
    this.ftEma += (dt - this.ftEma) * 0.05;
    this.slowFor = this.ftEma > 1 / 42 ? this.slowFor + dt : 0;
    if (this.slowFor < 3) return;
    this.slowFor = 0;
    this.ftEma = 1 / 60;
    // step down from the resolution in use (a 1x screen goes straight to dropping AO)
    if (this.dpr > 1) {
      this.dprCap = this.dpr > 1.5 ? 1.5 : 1;
      this.resize();
    } else if (this.ao > 0) this.ao = 0;
  }

  resize(): void {
    this.dpr = Math.min(this.dprCap, window.devicePixelRatio || 1);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.gl.setPixelRatio(this.dpr);
    this.gl.setSize(this.W, this.H, false);
    this.canvas.style.width = this.W + 'px';
    this.canvas.style.height = this.H + 'px';
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(this.W, this.H);
    this.overlay.width = Math.round(this.W * this.dpr);
    this.overlay.height = Math.round(this.H * this.dpr);
    this.overlay.style.width = this.W + 'px';
    this.overlay.style.height = this.H + 'px';
    this.camera.aspect = this.W / this.H;
    // keep roughly a 24 × 13.5 m view: widen the distance on tall screens
    const vfov = this.camera.fov * (Math.PI / 180);
    const wantW = 24;
    const wantH = 13.5;
    const hFov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const dH = wantH / (2 * Math.tan(vfov / 2)) * Math.sin(58 * Math.PI / 180);
    const dW = wantW / (2 * Math.tan(hFov / 2));
    this.dist = Math.max(dH, dW);
    this.camera.updateProjectionMatrix();
  }

  resetCamera(): void {
    this.camInit = false;
    this.texts = [];
    this.ghosts = [];
    for (const o of this.fx) o.obj.removeFromParent();
    this.fx = [];
    this.clearHoles(); // a new loop: the walls are fresh again
  }

  // --- projections ----------------------------------------------------------------------
  private v = new THREE.Vector3();
  /** World (tiles) → CSS pixels. h = height above the floor in metres. */
  project(x: number, y: number, h = 0): { x: number; y: number; z: number } {
    this.v.set(x, h, y).project(this.camera);
    return { x: (this.v.x * 0.5 + 0.5) * this.W, y: (-this.v.y * 0.5 + 0.5) * this.H, z: this.v.z };
  }
  sx(x: number): number {
    return this.project(x, this.camY, 0).x;
  }
  sy(y: number): number {
    return this.project(this.camX, y, 0).y;
  }
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.0);
  /** CSS pixels → world tiles on the aim plane (1 m above the floor). */
  toWorld(px: number, py: number): { x: number; y: number } {
    const ndc = new THREE.Vector2((px / this.W) * 2 - 1, -(py / this.H) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, hit)) return { x: this.camX, y: this.camY };
    return { x: hit.x, y: hit.z };
  }

  // --- level construction ------------------------------------------------------------------
  private buildLevel(w: World): void {
    this.levelId = w.level.id;
    this.clearHoles();
    for (const c of [...this.levelGroup.children]) {
      this.levelGroup.remove(c);
      disposeTree(c);
    }
    this.gates = [];
    this.lasers = [];
    this.exitCols = [];
    this.fixtures = [];
    this.beacons = [];
    const g = w.grid;
    const at = (x: number, y: number) => g.get(x, y);
    const L = this.levelGroup;

    // --- floors
    const conc = TX.concrete();
    const asph = TX.asphalt();
    const tread = TX.treadPlate();
    const grate = TX.grating();
    const mats = {
      floor: new THREE.MeshStandardMaterial({ ...conc, color: 0x8b93a3, roughness: 1, metalness: 0.0, envMapIntensity: 0.8 }),
      out: new THREE.MeshStandardMaterial({ ...asph, color: 0x7c8494, roughness: 1, metalness: 0.0, envMapIntensity: 1.3 }),
      vault: new THREE.MeshStandardMaterial({ ...tread, color: 0x8d96a6, roughness: 1, metalness: 0.75, envMapIntensity: 1 }),
      catwalk: new THREE.MeshStandardMaterial({ ...grate, color: 0xb4bcc8, roughness: 1, metalness: 0.55 }),
    };
    const floorG = { floor: new Geo(), out: new Geo(), vault: new Geo(), catwalk: new Geo() };
    const quay = new Geo();
    const edge = new Geo(); // yellow safety edge where a walkway meets water or the map border
    const S = { floor: 4, out: 6, vault: 2, catwalk: 2 };
    let wx0 = 1e9, wy0 = 1e9, wx1 = -1, wy1 = -1;
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const t = at(x, y);
        let k: keyof typeof floorG | null = null;
        if (t === T.WATER) {
          wx0 = Math.min(wx0, x); wy0 = Math.min(wy0, y); wx1 = Math.max(wx1, x); wy1 = Math.max(wy1, y);
          // quay walls toward the water
          const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
          for (const [dx, dy] of dirs) {
            const n = at(x + dx, y + dy);
            if (n === T.WATER || x + dx < 0 || y + dy < 0 || x + dx >= g.w || y + dy >= g.h) continue;
            const ex = dx === 1 ? x + 1 : x;
            const ey = dy === 1 ? y + 1 : y;
            if (dy !== 0) quay.quad([x, 0, ey], [x + 1, 0, ey], [x + 1, -0.45, ey], [x, -0.45, ey], [0, 0, -dy], [[0, 1], [1, 1], [1, 0.8], [0, 0.8]]);
            else quay.quad([ex, 0, y], [ex, 0, y + 1], [ex, -0.45, y + 1], [ex, -0.45, y], [-dx, 0, 0], [[0, 1], [1, 1], [1, 0.8], [0, 0.8]]);
          }
          continue;
        }
        if (t === T.OUT || t === T.PAD) k = 'out';
        else if (t === T.VAULT) k = 'vault';
        else if (t === T.CATWALK) {
          k = 'catwalk';
          for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const n = at(x + dx, y + dy);
            if (n !== T.WATER && n !== T.WALL) continue;
            const e0 = 0.08;
            const ax = dx === 1 ? x + 1 - e0 : x;
            const ay = dy === 1 ? y + 1 - e0 : y;
            const bx = dx === 0 ? x + 1 : ax + e0;
            const by = dy === 0 ? y + 1 : ay + e0;
            edge.quad([ax, 0.012, ay], [ax, 0.012, by], [bx, 0.012, by], [bx, 0.012, ay], [0, 1, 0], [[0, 0], [0, 1], [1, 1], [1, 0]]);
          }
        } else k = 'floor';
        const s = S[k];
        floorG[k].quad([x, 0, y], [x, 0, y + 1], [x + 1, 0, y + 1], [x + 1, 0, y], [0, 1, 0], [[x / s, -y / s], [x / s, -(y + 1) / s], [(x + 1) / s, -(y + 1) / s], [(x + 1) / s, -y / s]]);
      }
    }
    for (const k of Object.keys(floorG) as (keyof typeof floorG)[]) {
      if (!floorG[k].idx.length) continue;
      const m = new THREE.Mesh(floorG[k].build(), mats[k]);
      m.receiveShadow = true;
      L.add(m);
    }
    if (edge.idx.length) {
      const em = new THREE.Mesh(edge.build(), new THREE.MeshStandardMaterial({ color: 0xd8a420, roughness: 0.6, emissive: 0x2a1c00 }));
      em.receiveShadow = true;
      L.add(em);
    }
    if (quay.idx.length) {
      const qm = new THREE.Mesh(quay.build(), new THREE.MeshStandardMaterial({ ...TX.concrete(), color: 0x5a6272 }));
      qm.receiveShadow = true;
      L.add(qm);
    }
    // water
    this.water = null;
    if (wx1 >= 0) {
      const wn = TX.asphalt().normalMap.clone();
      wn.repeat.set(3, 3);
      const wm = new THREE.MeshStandardMaterial({ color: 0x020812, roughness: 0.06, metalness: 0.4, normalMap: wn, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 2 });
      const water = new THREE.Mesh(new THREE.PlaneGeometry(wx1 - wx0 + 1, wy1 - wy0 + 1), wm);
      water.rotation.x = -Math.PI / 2;
      water.position.set((wx0 + wx1 + 1) / 2, -0.38, (wy0 + wy1 + 1) / 2);
      water.receiveShadow = true;
      L.add(water);
      this.water = water;
    }

    // --- low cover, containers
    L.add(buildCover(g));
    this.buildContainers(w, L);

    // --- gates and lasers
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const t = at(x, y);
        if (t !== T.GATE && t !== T.LASER) continue;
        const horiz = isSolidish(at(x - 1, y)) || isSolidish(at(x + 1, y)) || at(x - 1, y) === t || at(x + 1, y) === t;
        const grp = new THREE.Group();
        grp.position.set(x + 0.5, 0, y + 0.5);
        if (!horiz) grp.rotation.y = Math.PI / 2;
        L.add(grp);
        if (t === T.GATE) {
          const shutter = new THREE.Mesh(new THREE.BoxGeometry(1, 2.5, 0.14), new THREE.MeshStandardMaterial({ ...TX.corrugated(), color: 0x50565f, metalness: 0.7, roughness: 1 }));
          shutter.castShadow = true;
          shutter.position.y = WALL_H - 0.15 - 1.25;
          grp.add(shutter);
          const lintel = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 0.4), MD.MATERIALS.darkSteel);
          lintel.position.y = WALL_H - 0.15;
          grp.add(lintel);
          const lightM = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.42), MD.glow(0xff3b4e, 0.2));
          lightM.position.y = WALL_H - 0.33;
          grp.add(lightM);
          this.gates.push({ mesh: shutter, idx: y * g.w + x, light: lightM });
          this.beacons.push({ x: x + 0.5, y: y + 0.5 });
        } else {
          const posts = new THREE.Group();
          for (const s of [-0.48, 0.48]) {
            const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.6, 0.18), MD.MATERIALS.darkSteel);
            p.position.set(s, 0.8, 0);
            posts.add(p);
          }
          grp.add(posts);
          const beams = new THREE.Group();
          for (let i = 0; i < 5; i++) {
            const b = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.02, 0.02), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a3a).multiplyScalar(4) }));
            b.position.y = 0.25 + i * 0.3;
            beams.add(b);
          }
          grp.add(beams);
          this.lasers.push({ mesh: beams, idx: y * g.w + x });
        }
      }
    }
    // pressure plates
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        if (at(x, y) !== T.PLATE) continue;
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.9), new THREE.MeshStandardMaterial({ color: 0x30343c, metalness: 0.8, roughness: 0.3, emissive: 0xffd23f, emissiveIntensity: 0.6 }));
        p.position.set(x + 0.5, 0.025, y + 0.5);
        p.name = 'plate';
        L.add(p);
      }
    }

    // --- exits: light columns, helipad, helicopter
    for (const e of w.exits) {
      const grp = new THREE.Group();
      const cx = (e.x0 + e.x1 + 1) / 2;
      const cy = (e.y0 + e.y1 + 1) / 2;
      const ww = e.x1 - e.x0 + 1;
      const hh = e.y1 - e.y0 + 1;
      grp.position.set(cx, 0, cy);
      const colTex = columnTexture();
      const colM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3dff8a).multiplyScalar(1.6), map: colTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const col = new THREE.Mesh(new THREE.BoxGeometry(ww - 0.2, 3.2, hh - 0.2, 1, 1, 1), colM);
      (col.geometry as THREE.BoxGeometry).deleteAttribute('normal');
      col.position.y = 1.6;
      col.name = 'column';
      grp.add(col);
      const frame = new THREE.Mesh(new THREE.RingGeometry(0, 1, 4, 1), new THREE.MeshBasicMaterial({ color: 0x3dff8a, transparent: true, opacity: 0.15, depthWrite: false }));
      frame.rotation.x = -Math.PI / 2;
      frame.rotation.z = Math.PI / 4;
      frame.scale.set(ww * 0.7, hh * 0.7, 1);
      frame.position.y = 0.02;
      grp.add(frame);
      let heli: ReturnType<typeof MD.helicopter> | null = null;
      if (e.kind === 'heli') {
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), new THREE.MeshBasicMaterial({ map: TX.textDecal('H', { color: 'rgba(230,236,245,0.75)', w: 256, h: 256, font: '700 200px "Chakra Petch"' }), transparent: true, depthWrite: false }));
        pad.rotation.x = -Math.PI / 2;
        pad.position.y = 0.015;
        grp.add(pad);
        const ring = new THREE.Mesh(new THREE.RingGeometry(2.05, 2.2, 48), new THREE.MeshBasicMaterial({ color: 0xe8eef9, transparent: true, opacity: 0.55 }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.016;
        grp.add(ring);
        heli = MD.helicopter();
        heli.root.position.set(0, 14, 0);
        heli.root.rotation.y = Math.PI / 2;
        heli.root.visible = false;
        grp.add(heli.root);
      }
      L.add(grp);
      this.exitCols.push({ obj: grp, e, heli, k: 0 });
    }

    // --- lamps: street lamps along the outside of buildings, fluorescent tubes inside
    for (let y = 2; y < g.h - 2; y += 7) {
      for (let x = 2; x < g.w - 2; x += 8) {
        let best: [number, number, number, number] | null = null;
        for (let dy = -3; dy <= 3 && !best; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const tx = x + dx;
            const ty = y + dy;
            if (at(tx, ty) !== T.OUT) continue;
            for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              if (at(tx + ax, ty + ay) === T.WALL) {
                best = [tx, ty, -ax, -ay];
                break;
              }
            }
            if (best) break;
          }
        }
        if (!best) continue;
        const [tx, ty, ox, oy] = best;
        const lamp = MD.streetLamp();
        // pole set into the wall face so it never stands in the walkable lane
        const px = tx + 0.5 + -ox * 0.56;
        const py = ty + 0.5 + -oy * 0.56;
        lamp.position.set(px, 0, py);
        lamp.rotation.y = -Math.atan2(oy, ox);
        L.add(lamp);
        this.fixtures.push({ x: px + ox * 0.95, y: py + oy * 0.95, h: 4.9, color: 0xff9a40, intensity: 28, dist: 13 });
      }
    }
    for (let y = 1; y < g.h - 1; y += 6) {
      for (let x = 1; x < g.w - 1; x += 6) {
        let ok = true;
        for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1; dx++) if (![T.FLOOR, T.VAULT].includes(at(x + dx, y + dy) as never)) ok = false;
        if (!ok) continue;
        const tube = MD.fluorescent(1.6);
        tube.position.set(x + 0.5, 2.55, y + 0.5);
        L.add(tube);
        const vault = at(x, y) === T.VAULT;
        this.fixtures.push({ x: x + 0.5, y: y + 0.5, h: 2.4, color: vault ? 0xffd890 : 0xcfe2ff, intensity: vault ? 22 : 18, dist: 9 });
      }
    }

    // --- decals: level name on the yard, no-entry stencil, parking lines, hazard stripes at gates
    const decal = (tex: THREE.Texture, x: number, y: number, w: number, h: number, rot = 0, opacity = 1) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = rot;
      m.position.set(x, 0.012, y);
      m.receiveShadow = true;
      L.add(m);
    };
    const name = levelStencil(w.level);
    const spot = findOpen(g, w.level.spawns[0]?.x ?? 5, w.level.spawns[0]?.y ?? 5, T.OUT, 7, 3);
    if (spot) decal(TX.textDecal(name), spot.x, spot.y, 7.5, 1.9, 0, 0.9);
    const vaultSpot = findTile(g, T.VAULT);
    if (vaultSpot) decal(TX.textDecal(profile.settings.lang === 'en' ? 'NO ENTRY' : 'BELÉPNI TILOS', { color: 'rgba(230,236,245,0.55)', font: 'italic 700 150px "Chakra Petch"' }), vaultSpot.x + 3, vaultSpot.y + 1.5, 4, 1, 0, 0.8);
    for (const gt of this.gates) {
      const gx = gt.idx % g.w;
      const gy = Math.floor(gt.idx / g.w);
      decal(TX.hazardStripes(), gx + 0.5, gy + 0.5, 1, 0.25, at(gx - 1, gy) === T.WALL || at(gx + 1, gy) === T.WALL ? 0 : Math.PI / 2, 0.8);
    }
    // parking bays on large outdoor areas
    for (let y = 3; y < g.h - 3; y += 9) {
      for (let x = 3; x < g.w - 6; x += 13) {
        if (!isOpenArea(g, x, y, 5, 3, T.OUT)) continue;
        for (let i = 0; i <= 3; i++) {
          const line = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 2.4), new THREE.MeshStandardMaterial({ color: 0xc9c2a2, roughness: 0.7, transparent: true, opacity: 0.55, depthWrite: false }));
          line.rotation.x = -Math.PI / 2;
          line.position.set(x + i * 1.6, 0.011, y + 1.4);
          L.add(line);
        }
      }
    }

    // flat floor decals (stains, cracks, drains, lane paint): merged, never taller than a few mm
    L.add(buildFloorDecals(g));
    // cable trays and ventilation ducts along the partition wall tops (walls never change)
    L.add(buildWallTops(g, WALL_H));

    // (no free-standing decoration on walkable tiles: anything a unit could walk through reads as a bug)
    this.gridSig = '';
  }

  /** Emit a box for a grid tile: sides toward non-matching neighbours plus a top. */
  private boxTile(side: Geo, top: Geo, x: number, y: number, h: number, same: (t: number) => boolean, inset = 0): void {
    const x0 = x + inset;
    const x1 = x + 1 - inset;
    const y0 = y + inset;
    const y1 = y + 1 - inset;
    const g = this.worldRef!.grid;
    top.quad([x0, h, y0], [x0, h, y1], [x1, h, y1], [x1, h, y0], [0, 1, 0], [[x0 / 2, y0 / 2], [x0 / 2, y1 / 2], [x1 / 2, y1 / 2], [x1 / 2, y0 / 2]]);
    const v1 = h / WALL_H;
    if (!same(g.get(x, y - 1)) || inset) side.quad([x0, 0, y0], [x1, 0, y0], [x1, h, y0], [x0, h, y0], [0, 0, -1], [[x, 0], [x + 1, 0], [x + 1, v1], [x, v1]]);
    if (!same(g.get(x, y + 1)) || inset) side.quad([x0, 0, y1], [x1, 0, y1], [x1, h, y1], [x0, h, y1], [0, 0, 1], [[x, 0], [x + 1, 0], [x + 1, v1], [x, v1]]);
    if (!same(g.get(x - 1, y)) || inset) side.quad([x0, 0, y0], [x0, 0, y1], [x0, h, y1], [x0, h, y0], [-1, 0, 0], [[y, 0], [y + 1, 0], [y + 1, v1], [y, v1]]);
    if (!same(g.get(x + 1, y)) || inset) side.quad([x1, 0, y0], [x1, 0, y1], [x1, h, y1], [x1, h, y0], [1, 0, 0], [[y, 0], [y + 1, 0], [y + 1, v1], [y, v1]]);
  }

  /** A full-height wall tile: faces toward outdoor tiles get the exterior siding. */
  private wallTile(inner: Geo, outer: Geo, top: Geo, cope: Geo, x: number, y: number): void {
    const g = this.worldRef!.grid;
    const h = WALL_H;
    const solid = (t: number) => t === T.WALL || t === T.WEAK;
    const out = (t: number) => t === T.OUT || t === T.PAD || t === T.WATER || t === T.CONT;
    const x0 = x, x1 = x + 1, y0 = y, y1 = y + 1;
    top.quad([x0, h, y0], [x0, h, y1], [x1, h, y1], [x1, h, y0], [0, 1, 0], [[x0 / 4, y0 / 4], [x0 / 4, y1 / 4], [x1 / 4, y1 / 4], [x1 / 4, y0 / 4]]);
    const faces: [number, number, number[], number[], number[], number[], number[], number][] = [
      [0, -1, [x0, 0, y0], [x1, 0, y0], [x1, h, y0], [x0, h, y0], [0, 0, -1], x],
      [0, 1, [x0, 0, y1], [x1, 0, y1], [x1, h, y1], [x0, h, y1], [0, 0, 1], x],
      [-1, 0, [x0, 0, y0], [x0, 0, y1], [x0, h, y1], [x0, h, y0], [-1, 0, 0], y],
      [1, 0, [x1, 0, y0], [x1, 0, y1], [x1, h, y1], [x1, h, y0], [1, 0, 0], y],
    ];
    for (const [dx, dy, a, b, c, d, n, u] of faces) {
      const nt = g.get(x + dx, y + dy);
      if (solid(nt)) continue;
      (out(nt) ? outer : inner).quad(a, b, c, d, n, [[u, 0], [u + 1, 0], [u + 1, 1], [u, 1]]);
      this.copingEdge(cope, x, y, dx, dy, h);
    }
  }

  /**
   * Sheet-metal coping along one exposed edge of a wall top: a raised lip (top, a drip face
   * standing a little proud of the wall face, and the inner face). It draws a crisp bright
   * outline around every wall top, so walls read as raised mass from the tilted camera.
   */
  private copingEdge(cope: Geo, x: number, y: number, dx: number, dy: number, h: number): void {
    const w = 0.075; // lip width on the wall top
    const o = 0.012; // drip face offset in front of the wall face
    const e = 0.035; // lip height above the top
    const d = 0.05; // drip face reaches below the top
    const uvq = [[0, 0], [1, 0], [1, 1], [0, 1]];
    if (dy !== 0) {
      const z = dy < 0 ? y : y + 1; // edge line
      const zi = z - dy * w; // inner line on the top
      const zo = z + dy * o; // drip face line
      const x0 = x, x1 = x + 1;
      cope.quad([x0, h + e, zo], [x1, h + e, zo], [x1, h + e, zi], [x0, h + e, zi], [0, 1, 0], uvq);
      cope.quad([x0, h - d, zo], [x1, h - d, zo], [x1, h + e, zo], [x0, h + e, zo], [0, 0, dy], uvq);
      cope.quad([x0, h, zi], [x1, h, zi], [x1, h + e, zi], [x0, h + e, zi], [0, 0, -dy], uvq);
    } else {
      const xe = dx < 0 ? x : x + 1;
      const xi = xe - dx * w;
      const xo = xe + dx * o;
      const z0 = y, z1 = y + 1;
      cope.quad([xo, h + e, z0], [xo, h + e, z1], [xi, h + e, z1], [xi, h + e, z0], [0, 1, 0], uvq);
      cope.quad([xo, h - d, z0], [xo, h - d, z1], [xo, h + e, z1], [xo, h + e, z0], [dx, 0, 0], uvq);
      cope.quad([xi, h, z0], [xi, h, z1], [xi, h + e, z1], [xi, h + e, z0], [-dx, 0, 0], uvq);
    }
  }

  private buildContainers(w: World, L: THREE.Group): void {
    const g = w.grid;
    const seen = new Uint8Array(g.w * g.h);
    const colors = [0x8a2f24, 0x24486e, 0x5a6a2a, 0x1f6a64, 0xb0601e, 0x6a6f78];
    const corr = TX.corrugated();
    const body = (c: number) => new THREE.MeshStandardMaterial({ ...corr, color: c, roughness: 1, metalness: 0.55 });
    // roofs sit above the lamps' reach like the wall tops: a dusty, sun-bleached panel with a
    // bounce-light lift (through the corrugated albedo) keeps them from reading as pits
    const roof = (c: number) => {
      const tint = new THREE.Color(c).lerp(new THREE.Color(0xb8b4aa), 0.3);
      return new THREE.MeshStandardMaterial({ ...corr, color: tint, roughness: 0.9, metalness: 0.3, emissive: tint, emissiveIntensity: 0.55, emissiveMap: corr.map });
    };
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const i = y * g.w + x;
        if (seen[i] || g.t[i] !== T.CONT) continue;
        // flood fill one container block
        let x0 = x, x1 = x, y0 = y, y1 = y;
        const st = [i];
        seen[i] = 1;
        while (st.length) {
          const c = st.pop()!;
          const cx = c % g.w;
          const cy = Math.floor(c / g.w);
          x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx;
            const ny = cy + dy;
            const n = ny * g.w + nx;
            if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h || seen[n] || g.t[n] !== T.CONT) continue;
            seen[n] = 1;
            st.push(n);
          }
        }
        const ww = x1 - x0 + 1;
        const hh = y1 - y0 + 1;
        const col = colors[Math.floor(hash2(x0, y0) * colors.length)];
        // long blocks are split into individual 2.4 m wide containers
        const along = ww >= hh ? 'x' : 'z';
        const n = Math.max(1, Math.round((along === 'x' ? hh : ww) / 2.4));
        for (let k = 0; k < n; k++) {
          const sw = along === 'x' ? ww : ww / n;
          const sh = along === 'x' ? hh / n : hh;
          const c = colors[(colors.indexOf(col) + k) % colors.length];
          const side = body(c);
          const top = roof(c);
          // box faces: +x, -x, +y (the roof), -y, +z, -z
          const m = new THREE.Mesh(new THREE.BoxGeometry(sw - 0.06, CONT_H, sh - 0.06), [side, side, top, side, side, side]);
          const cx = along === 'x' ? x0 + ww / 2 : x0 + sw * (k + 0.5);
          const cz = along === 'x' ? y0 + sh * (k + 0.5) : y0 + hh / 2;
          m.position.set(cx, CONT_H / 2, cz);
          m.castShadow = m.receiveShadow = true;
          L.add(m);
          containerDetail(L, cx, cz, along === 'x' ? sw - 0.06 : sh - 0.06, along === 'x' ? sh - 0.06 : sw - 0.06, CONT_H, along === 'x', hash2(x0 + k, y0 * 3 + k), side, top);
        }
      }
    }
  }

  /** Walls, weak walls and glass depend on the dynamic grid (breaches, shattered glass). */
  private buildDynamic(w: World): void {
    for (const c of [...this.dynGroup.children]) {
      this.dynGroup.remove(c);
      disposeTree(c, true);
    }
    const g = w.grid;
    const at = (x: number, y: number) => g.get(x, y);
    const wallS = new Geo();
    const wallO = new Geo();
    const wallT = new Geo();
    const weakS = new Geo();
    const weakT = new Geo();
    const cope = new Geo();
    const solid = (t: number) => t === T.WALL || t === T.WEAK;
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const t = at(x, y);
        if (t === T.WALL) this.wallTile(wallS, wallO, wallT, cope, x, y);
        else if (t === T.WEAK) this.boxTile(weakS, weakT, x, y, WALL_H, solid);
      }
    }
    const sideM = new THREE.MeshStandardMaterial({ ...TX.interiorWall(), color: 0xffffff, roughness: 1 });
    const outM = new THREE.MeshStandardMaterial({ ...TX.exteriorWall(), color: 0xffffff, roughness: 1, metalness: 0.35 });
    const topC = TX.concrete();
    // wall tops sit above the lamps' reach, so the floor around a lamp out-shines them and the
    // walls read as holes: a lighter cap with a self-lit lift keeps every wall top a clear step
    // brighter than the floor. The lift runs through the concrete albedo (about 0.08 linear),
    // so it behaves like bounce light off the unseen ceiling, scaled by the cap's own texture;
    // that is why the intensity is high
    const topM = new THREE.MeshStandardMaterial({ ...topC, color: 0xb2bac6, roughness: 1, metalness: 0.05, emissive: 0x9aa4b4, emissiveIntensity: 2, emissiveMap: topC.map });
    const copeM = new THREE.MeshStandardMaterial({ color: 0xc3c9d2, roughness: 0.38, metalness: 0.75, envMapIntensity: 1.2, emissive: 0x9aa4b4, emissiveIntensity: 0.12 });
    const weakM = new THREE.MeshStandardMaterial({ ...TX.weakWall(), roughness: 1 });
    for (const [geo, mat] of [[wallS, sideM], [wallO, outM], [wallT, topM], [cope, copeM], [weakS, weakM], [weakT, topM]] as const) {
      if (!geo.idx.length) continue;
      const m = new THREE.Mesh(geo.build(), mat);
      m.castShadow = m.receiveShadow = true;
      this.dynGroup.add(m);
    }
    // pipes, fixtures and signage along the wall faces
    this.dynGroup.add(buildWallDressing(g));
    // glass partitions: anodised aluminium frame (sill channel, head rail, a mullion at every
    // pane joint) around a tinted pane with a frosted safety band. The mullions tie the head
    // rail to the floor line, so from the tilted camera the wall reads as a vertical surface
    // instead of a dark stripe floating 1.4 m in front of where the glass really stands.
    const glassMats = (this.glassMats ??= {
      pane: new THREE.MeshStandardMaterial({ color: 0xa8cde0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.3, envMapIntensity: 2.2, depthWrite: false }),
      frost: new THREE.MeshStandardMaterial({ color: 0xe6edf3, roughness: 0.75, metalness: 0, transparent: true, opacity: 0.5, depthWrite: false }),
      alu: new THREE.MeshStandardMaterial({ color: 0xaab1bb, roughness: 0.32, metalness: 0.9, envMapIntensity: 1.1 }),
      gasket: new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.8, metalness: 0 }),
      shard: new THREE.MeshStandardMaterial({ color: 0xbfe9ff, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.6, envMapIntensity: 2, side: THREE.DoubleSide }),
    });
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    // a box `len` long along the run (x for a horizontal run, z for a vertical one)
    const piece = (mat: THREE.Material, len: number, h: number, depth: number, cx: number, cy: number, cz: number, alongX: boolean) => {
      const geo = alongX ? new THREE.BoxGeometry(len, h, depth) : new THREE.BoxGeometry(depth, h, len);
      geo.translate(cx, cy, cz);
      const list = parts.get(mat) ?? [];
      list.push(geo);
      parts.set(mat, list);
    };
    const glassy = (t: number) => t === T.GLASS || t === T.GLASS_BROKEN;
    const HEAD = 2.32;
    const rubbleM = new THREE.MeshStandardMaterial({ ...TX.concrete(), color: 0x8a8f99 });
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const t = at(x, y);
        if (glassy(t)) {
          const alongX = glassy(at(x - 1, y)) || glassy(at(x + 1, y)) || solid(at(x - 1, y)) || solid(at(x + 1, y));
          const cx = x + 0.5;
          const cz = y + 0.5;
          // sill channel with a dark gasket line: stays when the pane is shot out (it is flat)
          piece(glassMats.alu, 1, 0.1, 0.11, cx, 0.05, cz, alongX);
          piece(glassMats.gasket, 1, 0.012, 0.04, cx, 0.104, cz, alongX);
          const startOfRun = alongX ? !glassy(at(x - 1, y)) : !glassy(at(x, y - 1));
          if (t === T.GLASS) {
            piece(glassMats.pane, 1, HEAD - 0.1, 0.024, cx, 0.1 + (HEAD - 0.1) / 2, cz, alongX);
            // frosted manifestation band at eye height, and a thin pin-stripe above it
            piece(glassMats.frost, 0.95, 0.11, 0.03, cx, 1.06, cz, alongX);
            piece(glassMats.frost, 0.95, 0.025, 0.03, cx, 1.22, cz, alongX);
            piece(glassMats.alu, 1, 0.07, 0.1, cx, HEAD + 0.035, cz, alongX); // head rail
            // mullions at the pane joints (the run's first tile also gets its leading post)
            const posts = startOfRun ? [-0.5, 0.5] : [0.5];
            for (const u of posts) {
              piece(glassMats.alu, 0.05, HEAD, 0.09, cx + (alongX ? u : 0), HEAD / 2, cz + (alongX ? 0 : u), alongX);
            }
          } else {
            // shot-out pane: only the frame foot and the posts' stubs remain, plus shards;
            // jagged remnants stand no higher than a shin guard, so the gap reads as walkable
            for (const u of startOfRun ? [-0.5, 0.5] : [0.5]) {
              piece(glassMats.alu, 0.05, 0.16, 0.09, cx + (alongX ? u : 0), 0.08, cz + (alongX ? 0 : u), alongX);
            }
            for (let i = 0; i < 4; i++) {
              const hgt = 0.05 + hash2(x * 7 + i, y * 3) * 0.1;
              const sh = new THREE.Shape();
              const w0 = 0.08 + hash2(x + i, y * 5) * 0.12;
              sh.moveTo(-w0 / 2, 0);
              sh.lineTo(w0 / 2, 0);
              sh.lineTo((hash2(i, x + y) - 0.5) * w0, hgt);
              const geo = new THREE.ShapeGeometry(sh);
              if (!alongX) geo.rotateY(Math.PI / 2);
              const u = -0.4 + i * 0.27 + hash2(x, y + i) * 0.06;
              geo.translate(cx + (alongX ? u : 0), 0.1, cz + (alongX ? 0 : u));
              const list = parts.get(glassMats.shard) ?? [];
              list.push(geo);
              parts.set(glassMats.shard, list);
            }
            for (let i = 0; i < 9; i++) {
              const geo = new THREE.PlaneGeometry(0.12 + hash2(x + i, y) * 0.15, 0.08 + hash2(x, y + i) * 0.1);
              geo.rotateX(-Math.PI / 2);
              geo.rotateY(hash2(i, x) * 6);
              geo.translate(x + hash2(x * 3 + i, y) * 1.4 - 0.2, 0.01, y + hash2(x, y * 3 + i) * 1.4 - 0.2);
              const list = parts.get(glassMats.shard) ?? [];
              list.push(geo);
              parts.set(glassMats.shard, list);
            }
          }
        } else if (t === T.RUBBLE) {
          for (let i = 0; i < 7; i++) {
            const sz = 0.15 + hash2(x * 5 + i, y) * 0.3;
            const r = new THREE.Mesh(new THREE.DodecahedronGeometry(sz, 0), rubbleM);
            r.position.set(x + 0.15 + hash2(x, y * 5 + i) * 0.7, sz * 0.5, y + 0.15 + hash2(x * 7 + i, y * 2) * 0.7);
            r.rotation.set(i, i * 2, i * 3);
            r.castShadow = r.receiveShadow = true;
            this.dynGroup.add(r);
          }
        }
      }
    }
    for (const [mat, list] of parts) {
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = mat === glassMats.alu;
      m.receiveShadow = !(mat as THREE.MeshStandardMaterial).transparent;
      this.dynGroup.add(m);
      for (const geo of list) geo.dispose();
    }
  }

  // --- entities ----------------------------------------------------------------------------------
  private buildEntities(w: World): void {
    for (const c of [...this.entGroup.children]) {
      this.entGroup.remove(c);
    }
    this.units.clear();
    this.enemies.clear();
    this.turrets.clear();
    this.cams.clear();
    this.loot.clear();
    this.terms.clear();
    this.barrels.clear();
    this.charges.clear();
    this.decoys.clear();
    this.walls.clear();
    this.smokes = [];
    const E = this.entGroup;
    for (const u of w.units) this.addUnit(u, w);
    for (const e of w.enemies) this.addEnemy(e);
    for (const t of w.turrets) {
      const m = MD.turretModel();
      m.root.position.set(f(t.x), 0, f(t.y));
      E.add(m.root);
      const cone = new THREE.Mesh(new THREE.BufferGeometry(), coneMaterial());
      E.add(cone);
      this.turrets.set(t.id, { m, cone });
    }
    for (const c of w.cameras) {
      const m = MD.cameraModel();
      m.root.position.set(f(c.x), 0, f(c.y));
      E.add(m.root);
      const cone = new THREE.Mesh(new THREE.BufferGeometry(), coneMaterial());
      E.add(cone);
      this.cams.set(c.id, { m, cone });
    }
    for (const t of w.terminals) {
      const m = MD.terminalModel();
      m.root.position.set(f(t.x), 0, f(t.y) - 0.1);
      m.root.rotation.y = Math.PI / 2;
      E.add(m.root);
      this.terms.set(t.id, m);
    }
    for (const l of w.loot) {
      if (l.state === 'terminal') continue;
      const m = MD.lootModel(l.type);
      if (l.type === 'core') {
        const ped = MD.pedestal();
        ped.position.set(f(l.x), 0, f(l.y));
        E.add(ped);
      }
      E.add(m);
      this.loot.set(l.id, m);
    }
    for (const b of w.barrels) {
      const m = MD.barrelModel();
      m.position.set(f(b.x), 0, f(b.y));
      E.add(m);
      this.barrels.set(b.id, m);
    }
  }

  private addUnit(u: World['units'][number], w: World): UnitView {
    const col = unitColor(u.loop, u.id === w.presentId);
    const fig = MD.operative(u.kit, col);
    this.entGroup.add(fig.root);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.49, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(0.7), transparent: true, opacity: 0.45, depthTest: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 10;
    this.entGroup.add(ring);
    const shield = new THREE.Mesh(new THREE.SphereGeometry(0.95, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), MD.hologramMaterial(col));
    shield.visible = false;
    this.entGroup.add(shield);
    const view: UnitView = { fig, ring, shield, lastX: f(u.x), lastY: f(u.y), speed: 0, moveA: 0, holoColor: null, wasAlive: true, fade: 1, tuck: 0 };
    this.units.set(u.id, view);
    return view;
  }

  private addEnemy(e: World['enemies'][number]): EnemyView {
    const v: EnemyView = { fig: null, drone: null, cone: null, laser: null, lastX: f(e.x), lastY: f(e.y), speed: 0, moveA: 0, wasAlive: true, hitFlash: 0, tuck: 0 };
    if (e.type === 'drone') {
      v.drone = MD.drone();
      this.entGroup.add(v.drone.root);
    } else {
      v.fig = MD.enemyFigure(e.type, e.id);
      this.entGroup.add(v.fig.root);
    }
    if (e.type !== 'rusher') {
      v.cone = new THREE.Mesh(new THREE.BufferGeometry(), coneMaterial());
      v.cone.renderOrder = 2;
      this.entGroup.add(v.cone);
    }
    if (e.type === 'sniper') {
      v.laser = new THREE.Mesh(new THREE.BoxGeometry(1, 0.025, 0.025), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a3a).multiplyScalar(5), transparent: true, opacity: 0.9 }));
      v.laser.visible = false;
      this.entGroup.add(v.laser);
    }
    this.enemies.set(e.id, v);
    return v;
  }

  // --- per-frame sync -------------------------------------------------------------------------------
  draw(w: World, dt: number, opt: { aimX: number; aimY: number; lead: boolean; prevEvents?: SimEvent[]; showCones: boolean; reduceMotion: boolean; focus?: { x: number; y: number } | null }): void {
    this.time += dt;
    this.adaptQuality(dt);
    // a new world (new loop, new level, or the menu backdrop) always gets fresh entity views:
    // reusing views across worlds would map a new unit onto a stale figure (e.g. one left in
    // its death pose)
    const newWorld = this.worldRef !== w;
    if (newWorld) this.worldRef = w;
    if (this.levelId !== w.level.id) this.buildLevel(w);
    if (newWorld) this.buildEntities(w);
    let sig = '';
    for (let i = 0; i < w.grid.t.length; i++) {
      const v = w.grid.t[i];
      if (v === T.RUBBLE || v === T.GLASS_BROKEN) sig += i + ',';
    }
    if (sig !== this.gridSig || !this.dynGroup.children.length) {
      this.gridSig = sig;
      this.buildDynamic(w);
    }

    // camera follow: 0.25 s damping with a 15% lead toward the aim
    const p = w.present;
    let tx = opt.focus ? opt.focus.x : f(p.x);
    let ty = opt.focus ? opt.focus.y : f(p.y);
    if (opt.lead && !opt.reduceMotion) {
      tx += (opt.aimX - tx) * 0.15;
      ty += (opt.aimY - ty) * 0.15;
    }
    if (!this.camInit) {
      this.camX = tx;
      this.camY = ty;
      this.camInit = true;
      this.zoom = this.zoomTarget;
      for (let i = 0; i < this.rainPos.length / 6; i++) this.resetDrop(i, true);
    } else {
      const k = 1 - Math.exp(-dt / 0.25);
      this.camX += (tx - this.camX) * k;
      this.camY += (ty - this.camY) * k;
    }
    const sk = profile.settings.shake / 100;
    if (this.shakeAmp > 0.01 && sk > 0 && !opt.reduceMotion) {
      this.shake.set((Math.random() - 0.5) * this.shakeAmp * sk * 0.04, 0, (Math.random() - 0.5) * this.shakeAmp * sk * 0.04);
      this.shakeAmp *= Math.exp(-dt * 14);
    } else {
      this.shake.set(0, 0, 0);
      this.shakeAmp = 0;
    }
    const tilt = 58 * (Math.PI / 180);
    this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-dt / 0.6));
    const dist = this.dist / this.zoom;
    this.camera.position.set(this.camX + this.shake.x, Math.sin(tilt) * dist, this.camY + Math.cos(tilt) * dist + this.shake.z);
    this.camera.lookAt(this.camX + this.shake.x, 0, this.camY + this.shake.z);
    this.camera.updateMatrixWorld();
    const a = this.project(this.camX, this.camY, 0);
    const b = this.project(this.camX + 1, this.camY, 0);
    this.scale = Math.max(8, b.x - a.x);
    // HUD inertia: the plates lag a few pixels behind fast camera moves and shake, like a
    // display riding on the helmet, then settle back
    const vx = dt > 0 ? (this.camX - this.prevCamX) / dt : 0;
    const vy = dt > 0 ? (this.camY - this.prevCamY) / dt : 0;
    this.prevCamX = this.camX;
    this.prevCamY = this.camY;
    const sx = opt.reduceMotion ? 0 : Math.max(-3, Math.min(3, -vx * this.scale * 0.006 - this.shake.x * this.scale * 0.4));
    const sy = opt.reduceMotion ? 0 : Math.max(-3, Math.min(3, -vy * this.scale * 0.006 - this.shake.z * this.scale * 0.4));
    const ks = 1 - Math.exp(-dt * 10);
    this.hudSway.x += (sx - this.hudSway.x) * ks;
    this.hudSway.y += (sy - this.hudSway.y) * ks;
    // shadow camera follows the view
    this.moon.position.set(this.camX - 16, 24, this.camY + 12); // key light from the front-left: lit, camera-facing sides
    this.moon.target.position.set(this.camX, 0, this.camY);
    this.moon.target.updateMatrixWorld();
    // low and behind: grazes the backs of figures; a steeper angle would mirror into the camera off flat tops
    this.rimLight.position.set(this.camX + 6, 9, this.camY - 26);
    this.rimLight.target.position.set(this.camX, 0, this.camY);
    this.rimLight.target.updateMatrixWorld();

    this.syncLights(w, dt);
    this.syncStatics(w, dt);
    this.syncUnits(w, dt);
    this.syncEnemies(w, dt, opt.showCones);
    this.syncObjects(w, dt);
    this.updateFx(dt);
    this.pruneHoles(w);
    this.updateAtmosphere(dt, opt.reduceMotion || this.noRainNoise);

    // post
    const pu = this.post.uniforms;
    pu.uTime.value = this.time;
    pu.uRewind.value = this.rewind;
    pu.uFracture.value += ((w.fracture > 0 ? 1 : 0) - pu.uFracture.value) * Math.min(1, dt * 8);
    // soft, short flash (photosensitivity): never more than 35% white
    pu.uFlash.value = Math.min(0.35, this.flash * 0.4) * (profile.settings.reduceFlash ? 0.35 : 1);
    this.flash = Math.max(0, this.flash - dt * 4);
    pu.uAlarm.value = w.alarmTick >= 0 ? (0.035 + 0.03 * Math.sin(this.time * 6)) * (profile.settings.reduceFlash ? 0.4 : 1) : 0;
    pu.uHurt.value = this.hurt;
    this.hurt = Math.max(0, this.hurt - dt * 2);
    pu.uGrain.value = profile.settings.reduceFlash ? 0.025 : 0.04; // 35 mm film grain
    pu.uFreeze.value = opt.reduceMotion ? 1 : 0;
    // smoke lit by the lamps and the gunfire lights
    let n = 0;
    const hl = this.hazeLights;
    const push = (l: THREE.PointLight, scale: number) => {
      if (l.intensity <= 0.01) return;
      const h = (hl[n] ??= { x: 0, y: 0, z: 0, k: 0, color: new THREE.Color() });
      h.x = l.position.x;
      h.y = Math.min(l.position.y, 2.2);
      h.z = l.position.z;
      // explosions (900) and the self-save flash (200) would white out the whole smoke layer:
      // the haze only takes up to lamp strength from any one light
      h.k = Math.min(l.intensity / 10, 3) * scale;
      h.color.copy(l.color);
      n++;
    };
    for (const l of this.lampPool) push(l, 1);
    for (const p of this.fxPool) push(p.l, 0.6);
    hl.length = n;
    this.scenePass.setFrame(this.time, this.scale * this.dpr, w.mods.has('fog') ? 0.4 : 0.2, this.ao, hl);
    this.composer.render(dt);

    // 2D overlay: markers, numbers, ghosts
    this.drawOverlay(w, dt);
  }

  private syncLights(w: World, dt: number): void {
    // the nearest fixtures get the lamp lights
    const cx = this.camX;
    const cy = this.camY;
    const near = this.fixtures.map((fx) => ({ fx, d: (fx.x - cx) ** 2 + (fx.y - cy) ** 2 })).sort((p, q) => p.d - q.d);
    const alarm = w.alarmTick >= 0;
    this.lampPool.forEach((l, i) => {
      const n = near[i];
      if (!n || n.d > 30 * 30) {
        l.intensity = 0;
        return;
      }
      l.position.set(n.fx.x, n.fx.h, n.fx.y);
      l.color.setHex(n.fx.color);
      // alarm: indoor tubes flicker
      const flick = alarm && n.fx.h < 3 && Math.random() < 0.06 ? 0.2 : 1;
      l.intensity = n.fx.intensity * flick;
      l.distance = n.fx.dist;
    });
    // unit glow lights
    let k = 0;
    for (const u of w.units) {
      const l = this.unitPool[k];
      if (!l) break;
      if (!u.alive || u.extracted) continue;
      l.position.set(f(u.x), 2.6, f(u.y) + 0.9); // above and in front (toward the camera)
      // near-white fill so the uniform reads in its true colours; only a hint of the unit's tint
      l.color.set(0xfff6ea).lerp(TMP_COL.set(unitColor(u.loop, u.id === w.presentId)), 0.18);
      l.intensity = u.id === w.presentId ? 2.5 : 1.5;
      k++;
    }
    for (; k < this.unitPool.length; k++) this.unitPool[k].intensity = 0;
    for (const p of this.fxPool) {
      if (p.life > 0) {
        p.life -= dt;
        p.l.intensity = p.peak * Math.max(0, p.life / p.max);
      } else p.l.intensity = 0;
    }
    // alarm beacons: rotating red spots near the camera
    const beacons = this.beacons.map((b) => ({ b, d: (b.x - cx) ** 2 + (b.y - cy) ** 2 })).sort((p, q) => p.d - q.d);
    this.alarmPool.forEach((s, i) => {
      const bb = beacons[i];
      if (!alarm || !bb || bb.d > 35 * 35) {
        s.intensity = 0;
        return;
      }
      s.position.set(bb.b.x, WALL_H + 0.3, bb.b.y);
      const ang = this.time * 4 + i * Math.PI;
      s.target.position.set(bb.b.x + Math.cos(ang) * 6, 0, bb.b.y + Math.sin(ang) * 6);
      s.target.updateMatrixWorld();
      s.intensity = profile.settings.reduceFlash ? 15 : 45;
    });
    for (const gt of this.gates) {
      const m = gt.light.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = alarm ? (Math.sin(this.time * 10) > 0 ? 5 : 0.5) : 0.2;
    }
  }

  private syncStatics(w: World, dt: number): void {
    for (const gt of this.gates) {
      const closed = w.gateClosed(gt.idx);
      const target = closed ? 1 : 0.06;
      gt.mesh.scale.y += (target - gt.mesh.scale.y) * Math.min(1, dt * 6);
      gt.mesh.position.y = WALL_H - 0.15 - (2.5 * gt.mesh.scale.y) / 2; // open: rolled up inside the lintel
    }
    for (const l of this.lasers) l.mesh.visible = !w.laserOpen && Math.sin(this.time * 60 + l.idx) > -0.6;
    for (const c of this.levelGroup.children) {
      if (c.name === 'plate') ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).emissive.setHex(w.laserOpen ? 0x3dff8a : 0xffd23f);
    }
    for (const ex of this.exitCols) {
      const open = w.exitOpen(ex.e);
      const col = ex.obj.getObjectByName('column')!;
      ex.k += ((open ? 1 : 0) - ex.k) * Math.min(1, dt * 3);
      col.visible = ex.k > 0.02;
      col.scale.y = Math.max(0.01, ex.k);
      col.position.y = 1.6 * ex.k;
      ((col as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.2 * Math.sin(this.time * 3);
      if (ex.heli) {
        // the helicopter descends while the window is open
        const h = ex.heli;
        const e = ex.e;
        const t = w.tick;
        const arrive = e.open ? Math.min(1, Math.max(0, (t - e.open[0] + 240) / 240)) : 0;
        const leave = e.open ? Math.min(1, Math.max(0, (t - e.open[1]) / 240)) : 0;
        const y = 14 * (1 - arrive) + 14 * leave;
        h.root.visible = arrive > 0 && leave < 1;
        h.root.position.y = Math.max(0.05, y);
        h.rotor.rotation.y += dt * 28;
        h.tailRotor.rotation.z += dt * 40;
      }
    }
    if (this.water) {
      const m = this.water.material as THREE.MeshStandardMaterial;
      if (m.normalMap) m.normalMap.offset.set(this.time * 0.01, this.time * 0.006);
    }
  }

  private syncUnits(w: World, dt: number): void {
    for (const u of w.units) {
      const v = this.units.get(u.id) ?? this.addUnit(u, w);
      const x = f(u.x);
      const y = f(u.y);
      const isP = u.id === w.presentId;
      const col = unitColor(u.loop, isP);
      const dx = x - v.lastX;
      const dy = y - v.lastY;
      const sp = dt > 0 ? Math.hypot(dx, dy) / dt : 0;
      v.speed += (Math.min(9, sp) - v.speed) * Math.min(1, dt * 10);
      if (sp > 0.3) v.moveA = Math.atan2(dy, dx);
      v.lastX = x;
      v.lastY = y;
      v.fig.root.position.set(x, 0, y);
      // echoes (and sentinels) are holograms; the present is solid
      const holo = isP ? null : col;
      if (holo !== v.holoColor) {
        MD.setHologram(v.fig, holo);
        v.holoColor = holo;
      }
      for (const a of v.fig.accent) a.emissive.set(col);
      if (!u.alive && v.wasAlive) {
        v.fig.dead = 0;
        v.wasAlive = false;
      } else if (u.alive && !v.wasAlive) {
        // revived (a loop restart reusing the world): stand the figure back up
        MD.reviveFigure(v.fig);
        v.wasAlive = true;
      }
      if (u.extracted) {
        v.fade = Math.max(0, v.fade - dt * 2);
        v.fig.root.scale.setScalar(Math.max(0.001, v.fade));
        v.fig.root.position.y = (1 - v.fade) * 2;
      }
      v.fig.root.visible = v.fade > 0.01 && !(u.veil > 0 && !isP);
      MD.animateFigure(v.fig, dt, v.speed, v.moveA, u.face * RAD, this.time, { dodge: u.dodgeTicks > 0, stuck: u.stuck });
      v.tuck += (tuckFor(w, x, y, u.face * RAD) - v.tuck) * Math.min(1, dt * 10);
      MD.setTuck(v.fig, v.tuck);
      if (u.veil > 0 && isP) setOpacity(v.fig, 0.35);
      else if (!v.holoColor) setOpacity(v.fig, 1);
      // ground ring (visible through walls)
      v.ring.visible = u.alive && !u.extracted;
      v.ring.position.set(x, 0.03, y);
      const rm = v.ring.material as THREE.MeshBasicMaterial;
      // a quiet marker under the feet: below the bloom threshold so it does not glow
      rm.color.set(col).multiplyScalar(isP ? 0.75 : 0.6);
      rm.opacity = isP ? 0.5 : 0.32;
      v.shield.visible = u.kind === 'sentinel' && u.alive;
      v.shield.position.set(x, 0, y);
      (v.shield.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
      (v.shield.material as THREE.ShaderMaterial).uniforms.uAlpha.value = 0.35;
    }
  }

  private syncEnemies(w: World, dt: number, showCones: boolean): void {
    const fog = w.mods.has('fog') ? 0.5 : 1;
    for (const e of w.enemies) {
      const v = this.enemies.get(e.id) ?? this.addEnemy(e);
      const x = f(e.x);
      const y = f(e.y);
      const dx = x - v.lastX;
      const dy = y - v.lastY;
      const sp = dt > 0 ? Math.hypot(dx, dy) / dt : 0;
      v.speed += (Math.min(9, sp) - v.speed) * Math.min(1, dt * 10);
      if (sp > 0.3) v.moveA = Math.atan2(dy, dx);
      v.lastX = x;
      v.lastY = y;
      const face = e.face * RAD;
      if (v.fig) {
        v.fig.root.position.set(x, 0, y);
        if (!e.alive && v.wasAlive) v.fig.dead = 0;
        if (e.hitFlash > 0 && e.alive) v.fig.flinch = 0.2;
        MD.animateFigure(v.fig, dt, v.speed, v.moveA, face, this.time);
        v.tuck += (tuckFor(w, x, y, face) - v.tuck) * Math.min(1, dt * 10);
        MD.setTuck(v.fig, v.tuck);
        const accent = e.emp > 0 ? 0x8fa3c7 : e.state === 'alert' ? 0xff3b4e : e.state === 'patrol' ? 0xff3b4e : 0xffd23f;
        for (const a of v.fig.accent) a.emissive.setHex(accent);
      } else if (v.drone) {
        const d = v.drone;
        if (!e.alive && v.wasAlive) d.root.userData.fall = 0;
        if (!e.alive) {
          d.root.userData.fall = Math.min(1, (d.root.userData.fall ?? 0) + dt * 2);
          d.root.position.set(x, 1.7 * (1 - d.root.userData.fall) + 0.1, y);
          d.root.rotation.z = d.root.userData.fall * 0.8;
        } else {
          d.root.position.set(x, 1.7 + Math.sin(this.time * 3 + e.id) * 0.08, y);
          d.root.rotation.y = -face;
          for (const r of d.rotors) r.rotation.y += dt * (e.emp > 0 ? 2 : 50);
        }
        ((d.light.material as THREE.MeshStandardMaterial).emissive as THREE.Color).setHex(e.emp > 0 || !e.alive ? 0x222222 : 0xff3b4e);
      }
      v.wasAlive = e.alive;
      // vision cone on the floor
      if (v.cone) {
        v.cone.visible = showCones && e.alive;
        if (v.cone.visible) {
          const S: any = (BAL.enemies as any)[e.type];
          if (e.type === 'drone') this.fanGeometry(v.cone, w, x, y, 0, Math.PI, S.sight * fog, e.emp > 0 ? 0x8fa3c7 : 0xff3b4e, 0.12, 36, false);
          else {
            const half = (S.fov ?? 55) * (Math.PI / 180);
            const range = e.type === 'sniper' ? Math.min(16, S.range * (fog < 1 ? 0.7 : 1)) : S.sight * fog;
            const color = e.state === 'alert' ? 0xff3b4e : e.state === 'patrol' ? 0xbfd0ee : 0xffd23f;
            this.fanGeometry(v.cone, w, x, y, face, half, range, color, e.state === 'patrol' ? 0.1 : 0.2, 30, true);
          }
        }
      }
      if (v.laser) {
        const on = e.alive && e.aimQ > 0;
        v.laser.visible = on;
        if (on) {
          const tx = f(e.aimX);
          const ty = f(e.aimY);
          const len = Math.hypot(tx - x, ty - y);
          v.laser.scale.set(len, 1, 1);
          v.laser.position.set((x + tx) / 2, 1.35, (y + ty) / 2);
          v.laser.rotation.y = -Math.atan2(ty - y, tx - x);
          const pk = Math.min(1, e.aimQ / (BAL.enemies.sniper.aim * 60 * 4));
          (v.laser.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.65 * pk;
        }
      }
    }
    for (const t of w.turrets) {
      const v = this.turrets.get(t.id);
      if (!v) continue;
      v.m.head.rotation.y = -t.face * RAD;
      const ledM = v.m.led.material as THREE.MeshStandardMaterial;
      ledM.emissive.setHex(!t.alive ? 0x111111 : t.friendly > 0 ? 0x2ee6ff : t.disabled || t.emp > 0 ? 0x334455 : 0xff3b4e);
      v.m.head.visible = t.alive;
      v.cone.visible = showCones && t.alive;
      if (v.cone.visible) {
        const S = BAL.enemies.turret;
        this.fanGeometry(v.cone, w, f(t.x), f(t.y), t.face * RAD, 12 * (Math.PI / 180), S.range * fog, t.friendly > 0 ? 0x2ee6ff : t.disabled || t.emp > 0 ? 0x8fa3c7 : 0xff3b4e, 0.16, 10, true);
      }
    }
    for (const c of w.cameras) {
      const v = this.cams.get(c.id);
      if (!v) continue;
      v.m.head.rotation.y = -c.face * RAD;
      const off = c.hacked || c.emp > 0;
      (v.m.led.material as THREE.MeshStandardMaterial).emissive.setHex(c.hacked ? 0x2ee6ff : off ? 0x223344 : c.seeing ? 0xff3b4e : 0xffd23f);
      v.cone.visible = showCones;
      if (showCones) {
        const S = BAL.enemies.camera;
        this.fanGeometry(v.cone, w, f(c.x), f(c.y), c.face * RAD, (S.fov / 2 + 6) * (Math.PI / 180), S.range * fog, off ? 0x2ee6ff : c.seeing ? 0xff3b4e : 0xffd23f, off ? 0.05 : c.seeing ? 0.22 : 0.12, 22, true);
      }
    }
  }

  /** Ray-cast vision fan on the floor (render only, float math). */
  private fanGeometry(mesh: THREE.Mesh, w: World, x: number, y: number, face: number, half: number, range: number, color: number, alpha: number, rays: number, cast: boolean): void {
    const g = w.grid;
    const pos = new Float32Array((rays + 2) * 3);
    const col = new Float32Array((rays + 2) * 4);
    const c = new THREE.Color(color);
    pos[0] = x;
    pos[1] = 0.04;
    pos[2] = y;
    col.set([c.r, c.g, c.b, alpha * 0.9], 0);
    for (let i = 0; i <= rays; i++) {
      const a = face - half + (2 * half * i) / rays;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let d = 0;
      if (cast) {
        while (d < range) {
          d += 0.2;
          const tx = Math.floor(x + dx * d);
          const ty = Math.floor(y + dy * d);
          if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) break;
          const idx = ty * g.w + tx;
          if (blocksSight(g.t[idx] as T, idx, w)) break;
          if (smokeAt(w, x + dx * d, y + dy * d)) break;
        }
        d = Math.min(d, range);
      } else d = range;
      pos.set([x + dx * d, 0.04, y + dy * d], (i + 1) * 3);
      col.set([c.r, c.g, c.b, alpha * 0.08], (i + 1) * 4);
    }
    const idx: number[] = [];
    for (let i = 1; i <= rays; i++) idx.push(0, i, i + 1);
    const geo = mesh.geometry as THREE.BufferGeometry;
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
  }

  private syncObjects(w: World, dt: number): void {
    const E = this.entGroup;
    // loot on the ground / carried loot follows the carrier
    for (const l of w.loot) {
      let m = this.loot.get(l.id);
      if (!m && (l.state === 'world' || l.state === 'carried')) {
        m = MD.lootModel(l.type);
        E.add(m);
        this.loot.set(l.id, m);
      }
      if (!m) continue;
      if (l.state === 'world') {
        m.visible = true;
        m.position.set(f(l.x), 0.15 + Math.sin(this.time * 2 + l.id) * 0.05 + (l.type === 'core' ? 0.1 : 0), f(l.y));
        m.rotation.y += dt * 0.8;
        const ring = m.getObjectByName('ring');
        if (ring) ring.rotation.z += dt * 1.5;
        m.scale.setScalar(l.type === 'cash' || l.type === 'chip' ? 1.6 : 1.2);
      } else if (l.state === 'carried') {
        // carried loot rides on the back of the carrier, small
        const u = w.unitById(l.carrier);
        m.visible = !!u && u.alive && !u.extracted;
        if (u) {
          const a = u.face * RAD;
          m.position.set(f(u.x) - Math.cos(a) * 0.35, 1.25, f(u.y) - Math.sin(a) * 0.35);
          m.rotation.y = -a;
          m.scale.setScalar(0.7);
        }
      } else m.visible = false;
    }
    for (const t of w.terminals) {
      const v = this.terms.get(t.id);
      if (!v) continue;
      const has = t.chips.some((id) => w.lootById(id)?.state === 'terminal');
      v.screen.emissive.setHex(has ? 0x4fa3ff : 0x1a2a3a);
      v.screen.emissiveIntensity = has ? 2 + Math.sin(this.time * 4) * 0.5 : 0.6;
    }
    for (const b of w.barrels) {
      const m = this.barrels.get(b.id);
      if (m) m.visible = b.alive;
    }
    // charges
    const live = new Set<number>();
    for (const c of w.charges) {
      live.add(c.id);
      let m = this.charges.get(c.id);
      if (!m) {
        m = MD.chargeModel();
        E.add(m.root);
        this.charges.set(c.id, m);
      }
      m.root.position.set(f(c.x), 0.0, f(c.y));
      m.led.emissiveIntensity = Math.floor(this.time * (c.fuse < 30 ? 16 : 6)) % 2 === 0 ? 8 : 0.2;
    }
    for (const [id, m] of this.charges) if (!live.has(id)) {
      m.root.removeFromParent();
      this.charges.delete(id);
    }
    // smoke clouds: a few sprites per grenade
    while (this.smokes.length < w.smokes.length * 8) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.smoke, color: 0x9aa6b8, transparent: true, depthWrite: false, opacity: 0.6 }));
      E.add(s);
      this.smokes.push(s);
    }
    this.smokes.forEach((s, i) => {
      const sm = w.smokes[Math.floor(i / 8)];
      if (!sm) {
        s.visible = false;
        return;
      }
      s.visible = true;
      const k = i % 8;
      const r = f(sm.r);
      const a = k * 0.8 + this.time * 0.15;
      s.position.set(f(sm.x) + Math.cos(a) * r * 0.45, 0.9 + (k % 3) * 0.45, f(sm.y) + Math.sin(a) * r * 0.45);
      s.scale.setScalar(r * 1.5);
      (s.material as THREE.SpriteMaterial).opacity = Math.min(1, sm.ticks / 60) * 0.55;
    });
    // decoys: hologram copies of the present kit
    const dl = new Set<number>();
    for (const d of w.decoys) {
      dl.add(d.id);
      let fig = this.decoys.get(d.id);
      if (!fig) {
        fig = MD.operative(w.present.kit, C.present);
        MD.setHologram(fig, C.present);
        E.add(fig.root);
        this.decoys.set(d.id, fig);
      }
      fig.root.position.set(f(d.x), 0, f(d.y));
      MD.animateFigure(fig, 1 / 60, 0, 0, Math.sin(this.time) * 0.5, this.time);
    }
    for (const [id, fig] of this.decoys) if (!dl.has(id)) {
      fig.root.removeFromParent();
      this.decoys.delete(id);
    }
    // shield walls
    const wl = new Set<number>();
    for (const s of w.walls) {
      wl.add(s.id);
      let m = this.walls.get(s.id);
      if (!m) {
        m = new THREE.Mesh(new THREE.BoxGeometry(1, 1.8, 0.08), MD.hologramMaterial(C.present));
        E.add(m);
        this.walls.set(s.id, m);
      }
      const x1 = f(s.x1), y1 = f(s.y1), x2 = f(s.x2), y2 = f(s.y2);
      m.scale.set(Math.hypot(x2 - x1, y2 - y1), 1, 1);
      m.position.set((x1 + x2) / 2, 0.9, (y1 + y2) / 2);
      m.rotation.y = -Math.atan2(y2 - y1, x2 - x1);
      const sm = m.material as THREE.ShaderMaterial;
      sm.uniforms.uTime.value = this.time;
      sm.uniforms.uAlpha.value = 0.5 + 0.5 * (s.hp / BAL.abilities.shieldWall.hp);
    }
    for (const [id, m] of this.walls) if (!wl.has(id)) {
      m.removeFromParent();
      this.walls.delete(id);
    }
  }

  private updateAtmosphere(dt: number, still: boolean): void {
    this.rain.visible = !still;
    this.splashes.visible = !still;
    if (still) return;
    const p = this.rainPos;
    const n = p.length / 6;
    for (let i = 0; i < n; i++) {
      const fall = dt * 22;
      p[i * 6 + 1] -= fall;
      p[i * 6 + 4] -= fall;
      p[i * 6] += dt * 1.2;
      p[i * 6 + 3] += dt * 1.2;
      if (p[i * 6 + 4] < 0 || Math.abs(p[i * 6] - this.camX) > 24 || Math.abs(p[i * 6 + 2] - this.camY) > 17) this.resetDrop(i, false);
    }
    (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.splashLife.length; i++) {
      this.splashLife[i] -= dt;
      if (this.splashLife[i] <= 0) {
        this.splashLife[i] = 0.25 + Math.random() * 0.35;
        this.splashXY[i * 2] = this.camX + (Math.random() - 0.5) * 30;
        this.splashXY[i * 2 + 1] = this.camY + (Math.random() - 0.5) * 18;
      }
      const k = 1 - this.splashLife[i] / 0.6;
      const s = 0.3 + k * 0.7; // small ripples, a few centimetres across
      m.makeScale(s, 1, s);
      m.setPosition(this.splashXY[i * 2], 0.02, this.splashXY[i * 2 + 1]);
      this.splashes.setMatrixAt(i, m);
    }
    this.splashes.instanceMatrix.needsUpdate = true;
  }

  // --- vfx ------------------------------------------------------------------------------------------------
  private flashLight(x: number, y: number, h: number, color: number, peak: number, life: number): void {
    let best = this.fxPool[0];
    for (const p of this.fxPool) if (p.life < best.life) best = p;
    best.l.position.set(x, h, y);
    best.l.color.setHex(color);
    best.peak = peak;
    best.life = best.max = life;
  }

  private addFx(obj: THREE.Object3D, life: number, update: (k: number, dt: number) => void): void {
    this.entGroup.add(obj);
    this.fx.push({ obj, life, max: life, update });
  }

  private updateFx(dt: number): void {
    const keep: FxObj[] = [];
    for (const o of this.fx) {
      o.life -= dt;
      if (o.life <= 0) {
        o.obj.removeFromParent();
        disposeTree(o.obj, true);
        continue;
      }
      o.update(1 - o.life / o.max, dt);
      keep.push(o);
    }
    this.fx = keep;
  }

  /** World position of the shooter's muzzle (figure anchor if one stands at the shot origin). */
  private muzzleAt(x: number, y: number, a: number, out: THREE.Vector3): THREE.Vector3 {
    let best: MD.Figure | null = null;
    let bd = 0.7 * 0.7;
    const test = (fig: MD.Figure | null) => {
      if (!fig || !fig.extra.muzzle || fig.dead >= 0) return;
      const d = (fig.root.position.x - x) ** 2 + (fig.root.position.z - y) ** 2;
      if (d < bd) {
        bd = d;
        best = fig;
      }
    };
    for (const v of this.units.values()) test(v.fig);
    for (const v of this.enemies.values()) test(v.fig);
    if (best) {
      (best as MD.Figure).extra.muzzle.getWorldPosition(out);
      // the drawn figure may lag the sim a little; keep the flash on the line of fire
      if ((out.x - x) ** 2 + (out.z - y) ** 2 < 1.4 * 1.4 && out.y > 0.5 && out.y < 2.2) return out;
    }
    return out.set(x + Math.cos(a) * 0.65, 1.3, y + Math.sin(a) * 0.65);
  }

  /** One gunshot: muzzle flash, smoke and an ejected casing, a travelling tracer, then the impact. */
  private shot(w: World, x1: number, y1: number, x2: number, y2: number, enemy: boolean): void {
    const a = Math.atan2(y2 - y1, x2 - x1);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const m = this.muzzleAt(x1, y1, a, new THREE.Vector3());
    const hot = new THREE.Color(enemy ? 0xff8a5a : 0xffd79a);

    // muzzle flash: a star sprite facing the camera plus a short forward cone
    const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.star, color: hot.clone().multiplyScalar(4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, rotation: Math.random() * Math.PI }));
    star.position.copy(m);
    const s0 = 0.32 + Math.random() * 0.14;
    this.addFx(star, 0.065, (k) => {
      star.scale.setScalar(s0 * (1 - k * 0.5));
      star.material.opacity = 1 - k;
    });
    const cone = new THREE.Mesh(this.shotGeo.cone, new THREE.MeshBasicMaterial({ color: hot.clone().multiplyScalar(5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    cone.position.copy(m);
    cone.rotation.y = -a;
    const cl = 0.22 + Math.random() * 0.12;
    this.addFx(cone, 0.05, (k) => {
      cone.scale.set(cl * (1 + k * 0.6), 1 - k * 0.4, 1 - k * 0.4);
      (cone.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    });
    this.flashLight(m.x + ca * 0.1, m.z + sa * 0.1, m.y, enemy ? 0xff6a40 : 0xffc880, 14, 0.05);
    // a wisp of propellant smoke
    const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.smoke, color: 0xb8bcc4, transparent: true, depthWrite: false, opacity: 0 }));
    puff.position.set(m.x + ca * 0.12, m.y, m.z + sa * 0.12);
    this.addFx(puff, 0.7, (k, dt) => {
      puff.position.x += ca * dt * 0.5 * (1 - k);
      puff.position.z += sa * dt * 0.5 * (1 - k);
      puff.position.y += dt * 0.35;
      puff.scale.setScalar(0.12 + k * 0.45);
      puff.material.opacity = 0.32 * (1 - k);
    });
    // ejected casing: flies out to the right, falls and bounces once
    const cs = new THREE.Mesh(this.shotGeo.casing, this.brass);
    cs.userData.shared = true;
    cs.position.set(m.x - ca * 0.4, m.y - 0.02, m.z - sa * 0.4);
    const vel = new THREE.Vector3(-sa * (1.3 + Math.random()) - ca * 0.3, 1.4 + Math.random() * 0.8, ca * (1.3 + Math.random()) - sa * 0.3);
    const spin = new THREE.Vector3(Math.random() * 30, Math.random() * 30, Math.random() * 30);
    this.addFx(cs, 0.9, (k, dt) => {
      vel.y -= 9.8 * dt;
      cs.position.addScaledVector(vel, dt);
      if (cs.position.y < 0.01) {
        cs.position.y = 0.01;
        vel.y = Math.abs(vel.y) * 0.35;
        vel.x *= 0.5;
        vel.z *= 0.5;
        spin.multiplyScalar(0.5);
      }
      cs.rotation.x += spin.x * dt;
      cs.rotation.y += spin.y * dt;
      cs.rotation.z += spin.z * dt;
    });

    // tracer: a hot streak that travels to the target, then a faint line that lingers
    const hx = x2 - m.x;
    const hz = y2 - m.z;
    const len = Math.hypot(hx, hz);
    if (len < 0.05) return;
    const h = THREE.MathUtils.clamp(m.y, 0.9, 1.6);
    const SPEED = 120; // metres per second: fast, still readable at 60 fps
    const L = Math.min(1.0, Math.max(0.3, len * 0.25)); // a short bolt, not a line across the screen
    const bolt = new THREE.Group();
    bolt.position.set(m.x, h, m.z);
    bolt.rotation.y = -Math.atan2(hz, hx);
    const boltMat = new THREE.MeshBasicMaterial({ map: this.tex.streak, color: (enemy ? new THREE.Color(0xff5a4a) : new THREE.Color(0xffe6b0)).multiplyScalar(7), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const flat = new THREE.Mesh(this.shotGeo.plane, boltMat);
    flat.rotation.x = -Math.PI / 2;
    const edge = new THREE.Mesh(this.shotGeo.plane, boltMat);
    bolt.add(flat, edge);
    const wallHit = this.wallFace(w, m.x, m.z, x2, y2);
    let landed = false;
    let t = 0;
    this.addFx(bolt, (len + L) / SPEED + 0.02, (_k, dt) => {
      t += dt;
      const head = Math.min(len, t * SPEED);
      const tail = Math.min(len, Math.max(0, t * SPEED - L));
      const span = Math.max(0.001, head - tail);
      for (const p of [flat, edge]) {
        p.position.x = (head + tail) / 2;
        p.scale.set(span, 0.045, 1);
      }
      if (!landed && head >= len) {
        landed = true;
        this.impact(x2, y2, h, wallHit, enemy, hx / len, hz / len);
      }
    });
    this.lastImpact.x = x2;
    this.lastImpact.y = y2;
  }

  /** The wall face a shot ending at (x2, y2) struck, if any: tile, outward normal and face plane. */
  private wallFace(w: World, x1: number, y1: number, x2: number, y2: number): { tile: number; t: number; nx: number; ny: number; px: number; py: number } | null {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.05) return null;
    const dx = (x2 - x1) / len;
    const dy = (y2 - y1) / len;
    const g = w.grid;
    const tx = Math.floor(x2 + dx * 0.08);
    const ty = Math.floor(y2 + dy * 0.08);
    const t = g.get(tx, ty);
    if (!(t === T.WALL || t === T.CONT || t === T.WEAK || t === T.LOW || t === T.GLASS || (t === T.GATE && w.gateClosed(ty * g.w + tx)))) return null;
    const fx_ = x2 - tx;
    const fy_ = y2 - ty;
    const faces = [
      { d: dx > 0 ? Math.abs(fx_) : 9, nx: -1, ny: 0 },
      { d: dx < 0 ? Math.abs(1 - fx_) : 9, nx: 1, ny: 0 },
      { d: dy > 0 ? Math.abs(fy_) : 9, nx: 0, ny: -1 },
      { d: dy < 0 ? Math.abs(1 - fy_) : 9, nx: 0, ny: 1 },
    ];
    faces.sort((p, q) => p.d - q.d);
    const fc = faces[0];
    if (fc.d > 0.2) return null;
    // the face plane: tile edge (containers are inset 3 cm)
    const inset = t === T.CONT ? 0.03 : 0;
    const px = fc.nx ? tx + (fc.nx > 0 ? 1 - inset : inset) : x2;
    const py = fc.ny ? ty + (fc.ny > 0 ? 1 - inset : inset) : y2;
    return { tile: ty * g.w + tx, t, nx: fc.nx, ny: fc.ny, px, py };
  }

  /** Bullet impact: directional sparks, a dust puff, falling chips and a hole left in the wall. */
  private impact(x: number, y: number, h: number, hit: ReturnType<Renderer3D['wallFace']>, enemy: boolean, dx: number, dy: number): void {
    // facing back toward the shooter when no wall was struck
    const nx = hit ? hit.nx : -dx;
    const ny = hit ? hit.ny : -dy;
    const px = hit ? hit.px + nx * 0.02 : x;
    const py = hit ? hit.py + ny * 0.02 : y;
    // the impact is the brightest point of the shot: a star burst, a glow and a light on the surface
    const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.star, color: new THREE.Color(0xfff2d8).multiplyScalar(5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, rotation: Math.random() * Math.PI }));
    star.position.set(px, h, py);
    this.addFx(star, 0.1, (k) => {
      star.scale.setScalar(0.75 * (0.6 + k * 0.6));
      star.material.opacity = 1 - k * k;
    });
    const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.soft, color: new THREE.Color(enemy ? 0xff8a60 : 0xffc870).multiplyScalar(3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    fl.position.set(px, h, py);
    this.addFx(fl, 0.16, (k) => {
      fl.scale.setScalar(0.9 * (1 - k * 0.5));
      fl.material.opacity = 1 - k;
    });
    this.flashLight(px + nx * 0.3, py + ny * 0.3, h, enemy ? 0xff8050 : 0xffc070, 9, 0.08);
    if (!hit) {
      // a body or an object: a dark red puff and a few sparks
      this.directional(px, py, h, nx, ny, '#ffd28a', 8, 3, 0.25, 0.05, true);
      const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.smoke, color: 0x7a1c1c, transparent: true, depthWrite: false, opacity: 0 }));
      mist.position.set(px, h, py);
      this.addFx(mist, 0.45, (k, dt) => {
        mist.position.x -= nx * dt * 0.6;
        mist.position.z -= ny * dt * 0.6;
        mist.scale.setScalar(0.15 + k * 0.5);
        mist.material.opacity = 0.65 * (1 - k);
      });
      return;
    }
    // a shock ring spreading over the struck face
    const ring = new THREE.Mesh(this.shotGeo.ring, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd8a0).multiplyScalar(3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    ring.position.set(hit.px + nx * 0.01, h, hit.py + ny * 0.01);
    ring.rotation.y = Math.atan2(nx, ny);
    this.addFx(ring, 0.2, (k) => {
      ring.scale.setScalar(0.06 + k * 0.5);
      (ring.material as THREE.MeshBasicMaterial).opacity = (1 - k) * (1 - k);
    });
    // sparks thrown back off the face
    this.directional(px, py, h, nx, ny, '#ffcf80', 22, 6, 0.4, 0.06, true);
    // concrete chips fall away
    this.directional(px, py, h, nx, ny, '#7a7f86', 12, 2.4, 0.7, 0.045, false);
    // dust bursts out of the hole and hangs a moment
    for (let i = 0; i < 3; i++) {
      const d = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.smoke, color: hit.t === T.CONT ? 0xb0a49a : 0xc4c8ce, transparent: true, depthWrite: false, opacity: 0 }));
      d.position.set(px, h, py);
      const sp = 0.8 + Math.random() * 0.9;
      const life = 0.8 + Math.random() * 0.5;
      const side = (Math.random() - 0.5) * 0.6;
      this.addFx(d, life, (k, dt) => {
        d.position.x += (nx + ny * side) * sp * dt * (1 - k) * (1 - k);
        d.position.z += (ny + nx * side) * sp * dt * (1 - k) * (1 - k);
        d.position.y += dt * 0.12 - dt * k * 0.2;
        d.scale.setScalar(0.18 + Math.sqrt(k) * 0.75);
        d.material.opacity = 0.7 * (1 - k);
      });
    }
    // the fresh hole glows hot for a moment
    const ember = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.soft, color: new THREE.Color(0xff7a2a).multiplyScalar(3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    ember.position.set(hit.px + nx * 0.03, h, hit.py + ny * 0.03);
    ember.scale.setScalar(0.16);
    this.addFx(ember, 1.0, (k) => (ember.material.opacity = (1 - k) * (1 - k)));
    if (hit.t !== T.WALL && hit.t !== T.CONT && hit.t !== T.WEAK) return; // cover, glass and gates take no lasting mark
    // the mark: a decal on the face at the point of impact
    const i = this.holeNext;
    this.holeNext = (this.holeNext + 1) % HOLES;
    this.holeTile[i] = hit.tile;
    const hy = THREE.MathUtils.clamp(h + (Math.random() - 0.5) * 0.04, 0.3, (hit.t === T.CONT ? 2.6 : WALL_H) - 0.15);
    TMP_OBJ.position.set(hit.px + nx * 0.004, hy, hit.py + ny * 0.004); // exactly where the flash was
    TMP_OBJ.rotation.set(0, Math.atan2(nx, ny), Math.random() * Math.PI * 2, 'YXZ');
    TMP_OBJ.scale.setScalar(0.24 + Math.random() * 0.1); // larger than life so it reads from the game camera
    TMP_OBJ.updateMatrix();
    this.holes.setMatrixAt(i, TMP_OBJ.matrix);
    this.holes.count = Math.max(this.holes.count, i + 1);
    this.holes.instanceMatrix.needsUpdate = true;
  }

  /** Particles thrown off a surface: spray along the normal (nx, ny), with gravity. */
  private directional(x: number, y: number, h: number, nx: number, ny: number, color: string, n: number, speed: number, life: number, size: number, glow: boolean): void {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    const vel: number[] = [];
    for (let i = 0; i < n; i++) {
      pos.set([x, h, y], i * 3);
      const s = speed * (0.35 + Math.random() * 0.65);
      const a = (Math.random() - 0.5) * 2.2; // spread across the face
      const ox = nx * Math.cos(a) - ny * Math.sin(a);
      const oy = ny * Math.cos(a) + nx * Math.sin(a);
      vel.push(ox * s, (Math.random() - 0.3) * speed * 0.6, oy * s);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: glow ? new THREE.Color(color).multiplyScalar(5) : new THREE.Color(color), size, transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending });
    const pts = new THREE.Points(geo, mat);
    this.addFx(pts, life, (k, dt) => {
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        vel[i * 3 + 1] -= dt * (glow ? 6 : 9.8);
        p.array[i * 3] += vel[i * 3] * dt;
        p.array[i * 3 + 1] = Math.max(0.02, (p.array[i * 3 + 1] as number) + vel[i * 3 + 1] * dt);
        p.array[i * 3 + 2] += vel[i * 3 + 2] * dt;
      }
      p.needsUpdate = true;
      mat.opacity = glow ? 1 - k : 1 - k * k;
    });
  }

  /** Hide marks on walls that are no longer there (breached walls, opened gates). */
  private pruneHoles(w: World): void {
    if (!this.holes.count) return;
    let dirty = false;
    for (let i = 0; i < this.holes.count; i++) {
      const tile = this.holeTile[i];
      if (tile < 0) continue;
      const t = w.grid.t[tile];
      if (t === T.WALL || t === T.CONT || t === T.WEAK) continue;
      this.holeTile[i] = -1;
      this.holes.setMatrixAt(i, ZERO_M);
      dirty = true;
    }
    if (dirty) this.holes.instanceMatrix.needsUpdate = true;
  }

  private tracer(x1: number, y1: number, x2: number, y2: number, color: string, width = 0.035): void {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.05) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, width, width), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set((x1 + x2) / 2, 1.3, (y1 + y2) / 2);
    m.rotation.y = -Math.atan2(y2 - y1, x2 - x1);
    this.addFx(m, 0.08, (k) => ((m.material as THREE.MeshBasicMaterial).opacity = 1 - k));
  }

  private burst(x: number, y: number, h: number, color: string, n: number, speed: number, life: number, size = 0.06): void {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    const vel: number[] = [];
    for (let i = 0; i < n; i++) {
      pos.set([x, h, y], i * 3);
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      vel.push(Math.cos(a) * s, Math.random() * speed * 0.8, Math.sin(a) * s);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: new THREE.Color(color).multiplyScalar(4), size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.addFx(pts, life, (k, dt) => {
      const a = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        vel[i * 3 + 1] -= dt * 9;
        a.array[i * 3] += vel[i * 3] * dt;
        a.array[i * 3 + 1] = Math.max(0.02, (a.array[i * 3 + 1] as number) + vel[i * 3 + 1] * dt);
        a.array[i * 3 + 2] += vel[i * 3 + 2] * dt;
      }
      a.needsUpdate = true;
      (pts.material as THREE.PointsMaterial).opacity = 1 - k;
    });
  }

  private groundRing(x: number, y: number, color: string, r: number, life: number, width = 0.12): void {
    const m = new THREE.Mesh(new THREE.RingGeometry(1 - width, 1, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.05, y);
    this.addFx(m, life, (k) => {
      const s = 0.2 + k * r;
      m.scale.set(s, s, s);
      (m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    });
  }

  private beam(x: number, y: number, color: string, life: number): void {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 8, 20, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), map: columnTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    m.position.set(x, 4, y);
    this.addFx(m, life, (k) => {
      m.scale.set(1 - k * 0.7, 1, 1 - k * 0.7);
      (m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    });
  }

  private explosion(x: number, y: number, r: number): void {
    this.flashLight(x, y, 1.5, 0xffa040, 900, 0.6);
    const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.soft, color: new THREE.Color(0xffa040).multiplyScalar(5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    fire.position.set(x, 1, y);
    this.addFx(fire, 0.45, (k) => {
      fire.scale.setScalar(0.5 + k * r * 2.4);
      fire.material.opacity = 1 - k;
    });
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.smoke, color: 0x4a4f58, transparent: true, depthWrite: false, opacity: 0.8 }));
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * r * 0.6;
      s.position.set(x + Math.cos(a) * d, 0.6, y + Math.sin(a) * d);
      const vy = 1 + Math.random() * 2;
      this.addFx(s, 1.6 + Math.random(), (k, dt) => {
        s.position.y += vy * dt * (1 - k);
        s.scale.setScalar(1 + k * 3);
        s.material.opacity = 0.75 * (1 - k);
      });
    }
    this.burst(x, y, 0.6, '#ffb060', 60, 9, 0.8, 0.09);
    this.groundRing(x, y, '#ff9a3d', r * 1.3, 0.5, 0.2);
    // scorch decal
    const sc = new THREE.Mesh(new THREE.CircleGeometry(r * 0.7, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
    sc.rotation.x = -Math.PI / 2;
    sc.position.set(x, 0.013, y);
    this.addFx(sc, 30, (k) => ((sc.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k * k)));
  }

  /** Turn simulation vfx into 3D effects. Returns the strongest hit-stop (ms) requested. */
  consume(vfx: Vfx[], w: World): { hitstop: number } {
    let hitstop = 0;
    for (const v of vfx) {
      const x = f(v.x);
      const y = f(v.y);
      const col = v.c === undefined ? C.text : v.c === -1 || v.c === -2 ? C.enemy : v.c === 9 ? C.present : unitColor(v.c, v.c === w.presentId);
      switch (v.k) {
        case 'tracer':
          this.shot(w, x, y, f(v.x2!), f(v.y2!), v.c === -1);
          break;
        case 'arc':
          this.tracer(x, y, f(v.x2!), f(v.y2!), col, 0.06);
          this.flashLight(f(v.x2!), f(v.y2!), 1.2, 0x4fd0ff, 60, 0.12);
          break;
        case 'spark':
          // wall hits already got a full impact from the tracer; this is a ricochet off a shield
          if (Math.abs(x - this.lastImpact.x) > 0.02 || Math.abs(y - this.lastImpact.y) > 0.02) this.burst(x, y, 1.1, '#ffd28a', 10, 4, 0.3);
          break;
        case 'dmg':
          if (profile.settings.dmgNumbers) this.texts.push({ x: x + (Math.random() - 0.5) * 0.4, y, h: 2.2, vy: 1.4, life: 0.7, max: 0.7, color: v.c === -2 ? C.enemy : '#ffffff', text: '−' + v.v, size: 1 });
          if (v.c === -2 && Math.abs(v.x - w.present.x) < ONE && Math.abs(v.y - w.present.y) < ONE) this.hurt = 0.5;
          break;
        case 'death':
          this.burst(x, y, 1.0, '#ff3b4e', 14, 3, 0.5);
          break;
        case 'explosion':
          this.explosion(x, y, f(v.v ?? ONE * 2));
          break;
        case 'glass':
          this.burst(x, y, 1.2, '#bfe9ff', 24, 4, 0.7, 0.07);
          break;
        case 'pickup':
          this.texts.push({ x, y, h: 1.8, vy: 1, life: 1.1, max: 1.1, color: C.loot, text: '+₵' + v.v, size: 1.1 });
          this.groundRing(x, y, C.loot, 1.4, 0.4);
          this.flashLight(x, y, 1, 0xffc83d, 30, 0.3);
          break;
        case 'extract':
          this.beam(x, y, C.exit, 0.9);
          this.texts.push({ x, y, h: 2.4, vy: 0.8, life: 1.5, max: 1.5, color: C.exit, text: '₵' + v.v, size: 1.3 });
          break;
        case 'selfsave':
          this.flash = 0.9;
          this.groundRing(x, y, col, 5, 0.8, 0.08);
          this.flashLight(x, y, 2, 0xffffff, 200, 0.5);
          break;
        case 'echoDeath':
          this.burst(x, y, 1.0, col, 40, 4, 0.9, 0.08);
          break;
        case 'emp':
          this.groundRing(x, y, C.rare, f(v.v ?? ONE * 4), 0.5, 0.06);
          this.flashLight(x, y, 1, 0x4fa3ff, 120, 0.3);
          break;
        case 'smoke':
          this.groundRing(x, y, C.text2, 3, 0.3);
          break;
        case 'shake':
          this.shakeAmp = Math.max(this.shakeAmp, (v.v ?? 3) * 1.5);
          break;
        case 'hitstop':
          if (v.c === w.presentId) hitstop = Math.max(hitstop, v.v ?? 0);
          break;
        case 'sentinel':
          this.groundRing(x, y, col, 1.2, 0.4);
          break;
      }
    }
    return { hitstop };
  }

  // --- overlay -----------------------------------------------------------------------------------------------
  private drawOverlay(w: World, dt: number): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    const s = this.scale;
    // enemy state lights above the heads: ? suspicious, ! alert, detection arcs
    for (const e of w.enemies) {
      if (!e.alive) continue;
      const head = this.project(f(e.x), f(e.y), e.type === 'drone' ? 2.4 : 2.45);
      if (head.x < -50 || head.y < -50 || head.x > this.W + 50 || head.y > this.H + 50) continue;
      if (e.state !== 'patrol') {
        const alert = e.state === 'alert';
        const col = alert ? C.enemy : C.suspicion;
        const r = Math.max(9, s * 0.3);
        const g = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, r * 2.2);
        g.addColorStop(0, hexA(col, 0.55));
        g.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(head.x, head.y, r * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(head.x, head.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0a0d14';
        ctx.font = `800 ${Math.round(r * 1.4)}px "Chakra Petch"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(alert ? '!' : '?', head.x, head.y + 1);
        ctx.textBaseline = 'alphabetic';
      } else if (e.detect > 0) this.arc(head.x, head.y, Math.max(8, s * 0.25), e.detect / (BAL.alarm.guardSight * 60 * 4), C.suspicion);
      if (e.hp < e.maxHp) {
        const bar = this.project(f(e.x), f(e.y), 2.1);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(bar.x - s * 0.4, bar.y, s * 0.8, 4);
        ctx.fillStyle = C.enemy;
        ctx.fillRect(bar.x - s * 0.4, bar.y, s * 0.8 * (e.hp / e.maxHp), 4);
      }
    }
    for (const c of w.cameras) {
      if (c.detect > 0 && !c.hacked) {
        const p = this.project(f(c.x), f(c.y), 2.7);
        this.arc(p.x, p.y, 9, c.detect / (BAL.alarm.cameraSight * 60 * 4), C.suspicion);
      }
    }
    for (const t of w.turrets) {
      if (t.alive && t.detect > 0 && t.friendly <= 0) {
        const p = this.project(f(t.x), f(t.y), 1.8);
        this.arc(p.x, p.y, 9, t.detect / (BAL.enemies.turret.sight * 60 * 4), C.suspicion);
      }
    }
    // echo labels and interaction progress
    for (const u of w.units) {
      if (!u.alive || u.extracted) continue;
      const isP = u.id === w.presentId;
      const col = unitColor(u.loop, isP);
      if (!isP) {
        const p = this.project(f(u.x), f(u.y), 2.5);
        ctx.font = `700 ${Math.max(11, Math.round(s * 0.3))}px "Chakra Petch"`;
        ctx.textAlign = 'center';
        ctx.fillStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 8;
        ctx.fillText(`${GLYPH[u.loop % GLYPH.length]} ${ROMAN[u.loop]}${u.stuck ? ' ‖' : u.kind === 'sentinel' ? ' ◎' : ''}`, p.x, p.y);
        ctx.shadowBlur = 0;
      }
      if (u.interact) {
        const p = this.project(f(u.x), f(u.y), 0);
        this.arc(p.x, p.y, s * 0.75, 1 - u.interact.left / u.interact.total, col, 4);
      }
      if (u.hp < u.maxHp && !isP) {
        const p = this.project(f(u.x), f(u.y), 2.25);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(p.x - s * 0.4, p.y, s * 0.8, 3);
        ctx.fillStyle = col;
        ctx.fillRect(p.x - s * 0.4, p.y, s * 0.8 * Math.max(0, u.hp / u.maxHp), 3);
      }
    }
    // deja vu ghosts
    for (const g of this.ghosts) {
      const d = g.t - w.tick;
      if (d < -10 || d > 70) continue;
      const a = d < 0 ? Math.max(0, 1 + d / 10) : 1 - d / 70;
      const p = this.project(g.x, g.y, 0);
      ctx.strokeStyle = hexA(g.color, 0.6 * a);
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, s * (0.6 + (1 - a) * 0.4), s * (0.6 + (1 - a) * 0.4) * 0.85, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      const top = this.project(g.x, g.y, 2);
      ctx.fillStyle = hexA(g.color, 0.75 * a);
      ctx.font = `600 ${Math.max(10, Math.round(s * 0.28))}px "Chakra Petch"`;
      ctx.textAlign = 'center';
      ctx.fillText(g.label, top.x, top.y);
    }
    // floating numbers (slightly curved path, motion blur by stacking)
    const keep: TextParticle[] = [];
    for (const t of this.texts) {
      t.life -= dt;
      if (t.life <= 0) continue;
      keep.push(t);
      t.h += t.vy * dt;
      t.x += dt * 0.25;
      const p = this.project(t.x, t.y, t.h);
      const a = Math.min(1, (t.life / t.max) * 2);
      ctx.font = `800 italic ${Math.round(Math.max(14, s * 0.42) * t.size)}px "Chakra Petch"`;
      ctx.textAlign = 'center';
      ctx.fillStyle = hexA('#000000', 0.5 * a);
      ctx.fillText(t.text, p.x + 2, p.y + 2);
      ctx.fillStyle = hexA(t.color, a);
      ctx.fillText(t.text, p.x, p.y);
    }
    this.texts = keep;
  }

  private arc(x: number, y: number, r: number, p: number, color: string, width = 3): void {
    const ctx = this.ctx;
    ctx.strokeStyle = hexA('#000000', 0.45);
    ctx.lineWidth = width + 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p));
    ctx.stroke();
  }

  /** Top-down "satellite" render of a level for the briefing and the Cutting Room. */
  snapshot(w: World, outW: number, outH: number): HTMLCanvasElement {
    if (this.levelId !== w.level.id || this.worldRef !== w) {
      this.worldRef = w;
      if (this.levelId !== w.level.id) this.buildLevel(w);
      this.buildEntities(w);
    }
    this.gridSig = '__';
    this.buildDynamic(w);
    const g = w.grid;
    const cam = new THREE.OrthographicCamera(0, g.w, 0, -g.h, 0.1, 100);
    cam.position.set(0, 50, 0);
    cam.up.set(0, 0, -1);
    cam.lookAt(0, 0, 0);
    cam.left = 0;
    cam.right = g.w;
    cam.top = 0;
    cam.bottom = -g.h;
    // looking straight down with up = −z: screen y follows +z (south)
    cam.position.set(0, 50, 0);
    cam.updateProjectionMatrix();
    const ow = this.W;
    const oh = this.H;
    const odpr = this.dpr;
    this.gl.setPixelRatio(1);
    this.gl.setSize(outW, outH, false);
    this.entGroup.visible = false;
    this.rain.visible = false;
    this.splashes.visible = false;
    // light the whole map evenly for the snapshot
    const fog = this.scene.fog;
    this.scene.fog = null;
    const savedLamps = this.lampPool.map((l) => l.intensity);
    // the moon and rim light follow the play camera: from straight above they only put
    // specular glare on water and puddles, so the even snapshot lights replace them
    this.moon.visible = false;
    this.rimLight.visible = false;
    const amb = new THREE.AmbientLight(0x9ab0d8, 1.6);
    const key = new THREE.DirectionalLight(0xfff2e0, 2.6);
    key.position.set(g.w * 0.3, 40, g.h * 0.2);
    key.target.position.set(g.w / 2, 0, g.h / 2);
    this.scene.add(amb, key, key.target);
    // fit the camera to the grid aspect
    const sx = g.w / outW;
    const sy = g.h / outH;
    const sc = Math.max(sx, sy);
    cam.left = g.w / 2 - (outW * sc) / 2;
    cam.right = g.w / 2 + (outW * sc) / 2;
    cam.top = -(g.h / 2 - (outH * sc) / 2);
    cam.bottom = -(g.h / 2 + (outH * sc) / 2);
    cam.updateProjectionMatrix();
    this.gl.render(this.scene, cam);
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    out.getContext('2d')!.drawImage(this.canvas, 0, 0, outW, outH);
    this.scene.remove(amb, key, key.target);
    this.moon.visible = true;
    this.rimLight.visible = true;
    this.entGroup.visible = true;
    this.scene.fog = fog;
    this.lampPool.forEach((l, i) => (l.intensity = savedLamps[i]));
    this.gl.setPixelRatio(odpr);
    this.gl.setSize(ow, oh, false);
    (out as any).mapScale = 1 / sc;
    (out as any).mapOx = outW / 2 - (g.w / 2) / sc;
    (out as any).mapOy = outH / 2 - (g.h / 2) / sc;
    this.worldRef = null; // force entities to be rebuilt for the next live frame
    return out;
  }

  /** VHS rewind overlay (t 0 → 1 over 1.2 s). The distortion runs in the post shader. */
  drawRewind(t: number, label: string): void {
    this.rewind = Math.sin(Math.min(1, t) * Math.PI) * 0.9 + 0.1;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.text;
    ctx.font = `700 ${Math.round(Math.min(64, this.W / 12))}px "Chakra Petch"`;
    ctx.textAlign = 'center';
    ctx.shadowColor = C.present;
    ctx.shadowBlur = 20;
    ctx.fillText(label, this.W / 2, this.H / 2);
    ctx.shadowBlur = 0;
  }
  endRewind(): void {
    this.rewind = 0;
  }
}

// --- helpers ----------------------------------------------------------------------------
function coneMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
}

/**
 * How far to raise the weapon (0..1) for a figure at (x, y) aiming along angle a: the
 * long guns are about a metre long, so a wall closer than that ahead would swallow the
 * barrel; the figure lifts the muzzle instead.
 */
function tuckFor(w: World, x: number, y: number, a: number): number {
  const g = w.grid;
  const cx = Math.cos(a);
  const cy = Math.sin(a);
  for (let d = 0.3; d <= 1.25; d += 0.075) {
    const tx = Math.floor(x + cx * d);
    const ty = Math.floor(y + cy * d);
    const t = g.get(tx, ty);
    const solid = t === T.WALL || t === T.CONT || t === T.WEAK || t === T.GLASS || (t === T.GATE && w.gateClosed(ty * g.w + tx));
    if (solid) return Math.min(1, Math.max(0, (1.25 - d) / 0.55));
  }
  return 0;
}

function isSolidish(t: number): boolean {
  return t === T.WALL || t === T.WEAK || t === T.CONT || t === T.GLASS;
}

function smokeAt(w: World, x: number, y: number): boolean {
  for (const s of w.smokes) {
    const dx = x - f(s.x);
    const dy = y - f(s.y);
    const r = f(s.r);
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

function setOpacity(fig: MD.Figure, a: number): void {
  for (const m of fig.meshes) {
    const mat = m.material as THREE.Material;
    if (a < 1) {
      if (!m.userData.cloned) {
        m.material = (m.material as THREE.Material).clone();
        m.userData.cloned = true;
      }
      (m.material as THREE.Material).transparent = true;
      (m.material as THREE.Material).opacity = a;
    } else if (m.userData.cloned) {
      mat.opacity = 1;
      mat.transparent = false;
    }
  }
}

let colTexCache: THREE.Texture | null = null;
function columnTexture(): THREE.Texture {
  if (colTexCache) return colTexCache;
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0.8)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 128);
  colTexCache = new THREE.CanvasTexture(c);
  return colTexCache;
}

function levelStencil(lv: LevelDef): string {
  if (lv.id === 'dokk7') return profile.settings.lang === 'en' ? 'DOCK 7' : 'DOKK 7';
  const m = /^depth_\d+_(\d+)$/.exec(lv.id);
  if (m) return `K-${m[1].padStart(2, '0')}`;
  return lv.id.startsWith('lesson') ? 'ECHO LAB' : lv.id.toUpperCase();
}

function findOpen(g: World['grid'], sx: number, sy: number, tile: number, w: number, h: number): { x: number; y: number } | null {
  let best: { x: number; y: number; d: number } | null = null;
  for (let y = 1; y < g.h - h; y++) {
    for (let x = 1; x < g.w - w; x++) {
      if (!isOpenArea(g, x, y, w, h, tile)) continue;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const d = (cx - sx) ** 2 + (cy - sy) ** 2;
      if (!best || d < best.d) best = { x: cx, y: cy, d };
    }
  }
  return best;
}

function isOpenArea(g: World['grid'], x: number, y: number, w: number, h: number, tile: number): boolean {
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) if (g.get(x + dx, y + dy) !== tile) return false;
  return true;
}

function findTile(g: World['grid'], tile: number): { x: number; y: number } | null {
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.get(x, y) === tile) return { x, y };
  return null;
}

/** Mark geometry as shared between effects so disposeTree keeps it. */
function shared<G extends THREE.BufferGeometry>(g: G): G {
  g.userData.shared = true;
  return g;
}

function disposeTree(o: THREE.Object3D, materials = false): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.userData.shared) return; // shared geometry and material (casings)
    if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
    if (materials && m.material) {
      // container boxes carry one material per face group (their roof differs from the sides)
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (!(mat as any).isShaderMaterial) mat.dispose();
    }
  });
}

export { echoColor };

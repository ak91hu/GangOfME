// Screen-space scene pass, run right after the RenderPass (which must render into a target
// with a DepthTexture). From the depth buffer alone it adds, in order:
//  1. ambient occlusion: contact shadows in corners, under cover and around feet;
//  2. a soft contour along silhouettes, so figures still read from the top-down camera;
//  3. low-lying volumetric smoke: height fog that pools near the floor, drifts with a
//     noise field and is lit by the nearby lamps and muzzle flashes.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

export const HAZE_LIGHTS = 12;

const SceneShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) },
    uNear: { value: 0.5 },
    uFar: { value: 220 },
    uWidth: { value: 1 },
    uColor: { value: new THREE.Color(0x03050a) },
    uStrength: { value: 0.35 },
    uThreshold: { value: 0.012 },
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uPxPerM: { value: 40 },
    uAO: { value: 0.85 },
    uHaze: { value: 0.32 },
    uHazeColor: { value: new THREE.Color(0x2c3444) },
    uLightPos: { value: Array.from({ length: HAZE_LIGHTS }, () => new THREE.Vector4()) },
    uLightCol: { value: Array.from({ length: HAZE_LIGHTS }, () => new THREE.Color()) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    #include <packing>
    #define NL ${HAZE_LIGHTS}
    uniform sampler2D tDiffuse; uniform sampler2D tDepth;
    uniform vec2 uTexel; uniform float uNear, uFar, uWidth, uStrength, uThreshold; uniform vec3 uColor;
    uniform mat4 uInvProj, uCamWorld; uniform vec3 uCamPos;
    uniform float uTime, uPxPerM, uAO, uHaze; uniform vec3 uHazeColor;
    uniform vec4 uLightPos[NL]; uniform vec3 uLightCol[NL];
    varying vec2 vUv;

    float viewZ(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
    vec3 worldAt(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      v /= v.w;
      return (uCamWorld * v).xyz;
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    float fbm(vec2 p) {
      float a = 0.5, s = 0.0;
      for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
      return s;
    }
    // smoke density sample on a horizontal slab at height h, where the view ray crosses it
    float smoke(vec3 ro, vec3 rd, float h, float tMax, out vec3 q) {
      float t = (h - ro.y) / rd.y;
      t = clamp(t, 0.0, tMax);
      q = ro + rd * t;
      vec2 p = q.xz * 0.22 + vec2(uTime * 0.05, uTime * 0.02);
      float n = fbm(p + fbm(p * 0.7 - uTime * 0.03) * 1.6);
      return smoothstep(0.3, 0.85, n);
    }

    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      float zc = viewZ(vUv);
      vec3 P = worldAt(vUv);
      bool sky = texture2D(tDepth, vUv).x >= 0.99999;

      // --- 1. ambient occlusion (normal-oriented hemisphere test on reconstructed positions)
      float occ = 0.0;
      if (!sky && uAO > 0.0) {
        vec3 Px = worldAt(vUv + vec2(uTexel.x, 0.0));
        vec3 Py = worldAt(vUv + vec2(0.0, uTexel.y));
        vec3 N = normalize(cross(Px - P, Py - P));
        if (dot(N, uCamPos - P) < 0.0) N = -N;
        float R = 0.55 * uPxPerM; // ~55 cm radius in pixels
        float rot = hash(gl_FragCoord.xy) * 6.2832;
        for (int i = 0; i < 12; i++) {
          float fi = float(i);
          float a = rot + fi * 2.39996;
          float r = (fi + 0.5) / 12.0;
          vec2 o = vec2(cos(a), sin(a)) * r * r * R * uTexel;
          vec3 v = worldAt(vUv + o) - P;
          float d = length(v);
          occ += max(0.0, dot(N, v / max(d, 1e-4)) - 0.08) * (1.0 - smoothstep(0.25, 0.8, d));
        }
        occ = clamp(occ / 12.0 * 2.2, 0.0, 1.0) * uAO;
        col.rgb *= 1.0 - occ * 0.75;
      }

      // --- 2. soft contour
      vec2 o = uTexel * uWidth;
      float far = max(max(viewZ(vUv - vec2(o.x, 0.0)), viewZ(vUv + vec2(o.x, 0.0))),
                      max(viewZ(vUv + vec2(0.0, o.y)), viewZ(vUv - vec2(0.0, o.y))));
      float edge = (far - zc) / max(zc, 0.001);
      col.rgb = mix(col.rgb, uColor, smoothstep(uThreshold, uThreshold * 2.5, edge) * uStrength);

      // --- 3. low-lying smoke: exponential height fog along the view ray, broken up by noise
      if (uHaze > 0.0) {
        vec3 ro = uCamPos;
        vec3 seg = (sky ? ro + normalize(P - ro) * 60.0 : P) - ro;
        float L = length(seg);
        vec3 rd = seg / L;
        float H = 1.1; // smoke scale height (m)
        float dy = rd.y * L;
        float yEnd = ro.y + dy;
        float column = abs(dy) > 1e-3 ? H * L / abs(dy) * abs(exp(-max(yEnd, 0.0) / H) - exp(-ro.y / H)) : L * exp(-max(ro.y, 0.0) / H);
        vec3 q0, q1;
        float n0 = smoke(ro, rd, 0.35, L, q0);
        float n1 = smoke(ro, rd, 1.3, L, q1);
        float dens = column * uHaze * (0.25 + 0.95 * (0.6 * n0 + 0.4 * n1));
        float a = 1.0 - exp(-dens);
        // ambient haze colour, brighter where the smoke is thick
        vec3 lit = uHazeColor * (0.55 + 0.6 * n1);
        col.rgb = mix(col.rgb, lit, clamp(a, 0.0, 0.6));
        // volumetric light: analytic in-scattering of each point light along the part of the
        // view ray inside the smoke layer (below 3.2 m), giving glowing shafts around fixtures
        float tIn = rd.y < 0.0 ? clamp((3.2 - ro.y) / rd.y, 0.0, L) : 0.0;
        float smokeK = 0.35 + 0.9 * (0.6 * n0 + 0.4 * n1);
        vec3 scat = vec3(0.0);
        for (int i = 0; i < NL; i++) {
          vec4 L4 = uLightPos[i];
          if (L4.w <= 0.0) continue;
          vec3 lo = L4.xyz - ro;
          float tc = dot(lo, rd);
          float h = sqrt(max(dot(lo, lo) - tc * tc, 0.0)) + 0.5;
          // keep the glow local to the fixture (a soft shaft, not a wash over the whole frame)
          float I = (atan((L - tc) / h) - atan((tIn - tc) / h)) / h * exp(-h * h / 3.0);
          scat += uLightCol[i] * L4.w * I;
        }
        // soft-knee compression: the core of a glow saturates near 1 instead of clipping to a
        // white disc, while the faint falloff (which carries the shape of the shaft) stays linear
        vec3 s = scat * smokeK * uHaze * 1.6;
        col.rgb += s / (1.0 + max(max(s.r, s.g), s.b));
      }
      gl_FragColor = col;
    }`,
};

export interface HazeLight {
  x: number;
  y: number;
  z: number;
  /** Strength (light intensity / 10); 0 = off. */
  k: number;
  color: THREE.Color;
}

export class ContourPass extends Pass {
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;
  /** The depth texture of the main render target (later buffers carry no scene depth). */
  constructor(
    private camera: THREE.PerspectiveCamera,
    private depth: THREE.DepthTexture,
  ) {
    super();
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(SceneShader.uniforms),
      vertexShader: SceneShader.vertexShader,
      fragmentShader: SceneShader.fragmentShader,
    });
    this.quad = new FullScreenQuad(this.mat);
  }
  setSize(width: number, height: number): void {
    this.mat.uniforms.uTexel.value.set(1 / width, 1 / height);
    // keep the line about 1.3 CSS px wide on high-DPI screens
    this.mat.uniforms.uWidth.value = Math.max(1, Math.round(width / 1400));
  }
  /** Per-frame inputs: time, pixels per metre at the target, smoke amount and the lights in it. */
  setFrame(time: number, pxPerM: number, haze: number, ao: number, lights: HazeLight[]): void {
    const u = this.mat.uniforms;
    u.uTime.value = time;
    u.uPxPerM.value = pxPerM;
    u.uHaze.value = haze;
    u.uAO.value = ao;
    const pos = u.uLightPos.value as THREE.Vector4[];
    const cols = u.uLightCol.value as THREE.Color[];
    for (let i = 0; i < HAZE_LIGHTS; i++) {
      const l = lights[i];
      if (l) {
        pos[i].set(l.x, l.y, l.z, l.k);
        cols[i].copy(l.color);
      } else pos[i].w = 0;
    }
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.mat.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    // the composer ping-pongs between two targets, each with its own depth texture: read
    // the one the RenderPass just drew into, not always the first
    u.tDepth.value = readBuffer.depthTexture ?? this.depth;
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    u.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(this.camera.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(this.camera.matrixWorld);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (this.clear) renderer.clear();
    this.quad.render(renderer);
  }
  dispose(): void {
    this.mat.dispose();
    this.quad.dispose();
  }
}

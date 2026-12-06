// Screen-space contour pass: finds depth discontinuities in the scene's depth buffer
// and draws a crisp dark line along them, so every silhouette (soldiers, cover, wall
// edges) reads cleanly from the top-down camera instead of melting into the floor.
// Runs right after the RenderPass, which must render into a target with a DepthTexture.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const OutlineShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) },
    uNear: { value: 0.5 },
    uFar: { value: 220 },
    uWidth: { value: 1 },
    uColor: { value: new THREE.Color(0x03050a) },
    uStrength: { value: 0.9 },
    uThreshold: { value: 0.012 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse; uniform sampler2D tDepth;
    uniform vec2 uTexel; uniform float uNear, uFar, uWidth, uStrength, uThreshold; uniform vec3 uColor;
    varying vec2 vUv;
    float viewZ(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return -perspectiveDepthToViewZ(d, uNear, uFar);
    }
    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      float zc = viewZ(vUv);
      vec2 o = uTexel * uWidth;
      // the nearest of the four neighbours decides: lines sit on the near (object) side
      float zl = viewZ(vUv - vec2(o.x, 0.0));
      float zr = viewZ(vUv + vec2(o.x, 0.0));
      float zu = viewZ(vUv + vec2(0.0, o.y));
      float zd = viewZ(vUv - vec2(0.0, o.y));
      float far = max(max(zl, zr), max(zu, zd));
      // relative depth jump toward a farther neighbour: silhouettes against what lies behind
      float edge = (far - zc) / max(zc, 0.001);
      float k = smoothstep(uThreshold, uThreshold * 2.5, edge) * uStrength;
      gl_FragColor = vec4(mix(col.rgb, uColor, k), col.a);
    }`,
};

export class ContourPass extends Pass {
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;
  constructor(private camera: THREE.PerspectiveCamera) {
    super();
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(OutlineShader.uniforms),
      vertexShader: OutlineShader.vertexShader,
      fragmentShader: OutlineShader.fragmentShader,
    });
    this.quad = new FullScreenQuad(this.mat);
  }
  setSize(width: number, height: number): void {
    this.mat.uniforms.uTexel.value.set(1 / width, 1 / height);
    // keep the line about 1.3 CSS px wide on high-DPI screens
    this.mat.uniforms.uWidth.value = Math.max(1, Math.round(width / 1400));
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.mat.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (this.clear) renderer.clear();
    this.quad.render(renderer);
  }
  dispose(): void {
    this.mat.dispose();
    this.quad.dispose();
  }
}

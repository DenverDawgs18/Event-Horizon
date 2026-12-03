import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { fullscreenVert, raytraceFrag, upscaleFrag } from './shaders';

/**
 * EffectComposer pass that raytraces the black hole into its own HDR target
 * at a dynamic resolution scale, then bicubic-upscales into the composer's
 * buffer for bloom / tone mapping.
 */
export class RaytracePass extends Pass {
  readonly material: THREE.ShaderMaterial;
  private upscale: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  private upQuad: FullScreenQuad;
  private target: THREE.WebGLRenderTarget;
  scale = 0.75;

  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      vertexShader: fullscreenVert,
      fragmentShader: raytraceFrag,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uResolution: { value: new THREE.Vector2(1, 1) },
        uCamPos: { value: new THREE.Vector3(0, 0, -15) },
        uCamBasis: { value: new THREE.Matrix3() },
        uTanHalfFov: { value: Math.tan(((50 * Math.PI) / 180) / 2) },
        uCamR: { value: 15 },
        uRs: { value: 1 },
        uBend: { value: 1 },
        uDoppler: { value: 1 },
        uGrav: { value: 1 },
        uDisk: { value: 1 },
        uMaxSteps: { value: 220 },
        uStepK: { value: 0.07 },
        uEscapeR: { value: 60 },
        uDiskIn: { value: 3 },
        uDiskOut: { value: 12 },
        uTime: { value: 0 },
        uDiskSpeed: { value: 2.2 },
        uDiskTemp: { value: 4300 },
        uDiskBrightness: { value: 1.8 },
        uSkyBrightness: { value: 1 },
        uPixelAngle: { value: 0.001 },
      },
    });
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.upscale = new THREE.ShaderMaterial({
      vertexShader: fullscreenVert,
      fragmentShader: upscaleFrag,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tSource: { value: this.target.texture },
        uSourceSize: { value: new THREE.Vector2(1, 1) },
      },
    });
    this.quad = new FullScreenQuad(this.material);
    this.upQuad = new FullScreenQuad(this.upscale);
  }

  get uniforms() {
    return this.material.uniforms;
  }

  /** Raytrace target size in pixels. */
  get traceSize(): [number, number] {
    return [this.target.width, this.target.height];
  }

  /** The composer's buffer size doesn't matter here: see setBase / setScale. */
  setSize(): void {}

  /** `cssW/cssH`: the screen size the scale is relative to. */
  baseW = 1;
  baseH = 1;

  setBase(cssW: number, cssH: number) {
    this.baseW = cssW;
    this.baseH = cssH;
    this.resizeTarget();
  }

  setScale(s: number) {
    this.scale = s;
    this.resizeTarget();
  }

  private resizeTarget() {
    const w = Math.max(16, Math.round(this.baseW * this.scale));
    const h = Math.max(16, Math.round(this.baseH * this.scale));
    if (w !== this.target.width || h !== this.target.height) this.target.setSize(w, h);
    this.uniforms.uResolution.value.set(w, h);
    this.upscale.uniforms.uSourceSize.value.set(w, h);
    const tanHalf = this.uniforms.uTanHalfFov.value as number;
    this.uniforms.uPixelAngle.value = (2 * tanHalf) / h;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.upQuad.render(renderer);
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
    this.upscale.dispose();
    this.quad.dispose();
    this.upQuad.dispose();
  }
}

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RaytracePass } from './raytracePass';
import { fullscreenVert, finalFrag } from './shaders';

export interface FrameParams {
  time: number;
  camPos: [number, number, number];
  camBasis: number[];
  rs: number;
  bend: number;
  doppler: number;
  grav: number;
  disk: number;
  maxSteps: number;
  stepK: number;
}

/**
 * Pipeline: RaytracePass (HDR, dynamic resolution, bicubic upscale)
 *        → UnrealBloomPass → final pass (ACES, vignette, grain, sRGB).
 */
export class BlackHoleRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly composer: EffectComposer;
  readonly trace: RaytracePass;
  readonly bloom: UnrealBloomPass;
  readonly final: ShaderPass;
  private cssW = 1;
  private cssH = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!this.renderer.capabilities.isWebGL2) throw new Error('WebGL2 is required');
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.autoClear = false;

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.composer = new EffectComposer(this.renderer, rt);

    this.trace = new RaytracePass();
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0, 1.1);
    // Favour the tight mips: a glow around the hot side of the disk without
    // the wide-mip haze that would wash a grey veil over the shadow.
    this.bloom.compositeMaterial.uniforms.bloomFactors.value = [1.0, 0.55, 0.22, 0.07, 0.02];
    this.final = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uExposure: { value: 0.85 },
        uTime: { value: 0 },
        uGrain: { value: 0.022 },
        uVignette: { value: 0.42 },
        uResolution: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: fullscreenVert,
      fragmentShader: finalFrag,
    });

    this.composer.addPass(this.trace);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.final);
  }

  resize(cssW: number, cssH: number) {
    this.cssW = cssW;
    this.cssH = cssH;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(cssW, cssH, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(cssW, cssH);
    // Bloom at a fixed, modest internal resolution: it's blurry anyway.
    this.bloom.setSize(Math.round(cssW * 0.5), Math.round(cssH * 0.5));
    this.trace.setBase(cssW, cssH);
    this.final.uniforms.uResolution.value.set(cssW * dpr, cssH * dpr);
  }

  setScale(s: number) {
    this.trace.setScale(s);
  }

  get size() {
    return { w: this.cssW, h: this.cssH };
  }

  render(p: FrameParams) {
    const u = this.trace.uniforms;
    u.uTime.value = p.time;
    (u.uCamPos.value as THREE.Vector3).set(...p.camPos);
    (u.uCamBasis.value as THREE.Matrix3).fromArray(p.camBasis);
    const camR = Math.hypot(...p.camPos);
    u.uCamR.value = camR;
    u.uRs.value = p.rs;
    u.uBend.value = p.bend;
    u.uDoppler.value = p.doppler;
    u.uGrav.value = p.grav;
    u.uDisk.value = p.disk;
    u.uMaxSteps.value = p.maxSteps;
    u.uStepK.value = p.stepK;
    u.uEscapeR.value = Math.max(60, camR * 2);
    // ISCO at 3 r_s; outer edge fixed in world units so more mass visibly
    // swallows the inner disk.
    u.uDiskIn.value = 3 * p.rs;
    u.uDiskOut.value = Math.max(12, 3 * p.rs + 4);

    this.final.uniforms.uTime.value = p.time;
    this.composer.render();
  }
}

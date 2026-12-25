import * as THREE from 'three';
import {
  BlendFunction, BloomEffect, DepthOfFieldEffect, Effect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode,
} from 'postprocessing';
import type { Quality } from './settings';

const exposureShader = /* glsl */ `
uniform float exposure;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = vec4(inputColor.rgb * exposure, inputColor.a);
}`;

const filmShader = /* glsl */ `
uniform float cold;
uniform float focus;
uniform float pulse;
uniform float grain;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(c, vec3(l) * vec3(.86, .97, 1.12), cold * .42);
  c = mix(c, vec3(l), focus * .35);
  c += (1. - l) * vec3(.0012, .0016, .0032);
  vec2 p = (uv - .5) * vec2(aspect, 1.);
  float d = length(p);
  c *= mix(1., smoothstep(1.12, .28, d), .72);
  float hole = mix(1.4, .34 + pulse * .05, focus);
  c *= mix(1., smoothstep(hole + .34, hole - .12, d), focus);
  float n = hash(gl_FragCoord.xy + fract(time * 7.) * 613.) + hash(gl_FragCoord.yx + fract(time * 5.) * 311.) - 1.;
  c = max(vec3(0.), c + n * grain * (sqrt(max(l, 0.)) * .55 + .012));
  outputColor = vec4(c, inputColor.a);
}`;

class ExposureEffect extends Effect {
  constructor() {
    super('Exposure', exposureShader, { blendFunction: BlendFunction.NORMAL, uniforms: new Map([['exposure', new THREE.Uniform(1)]]) });
  }
}

class FilmEffect extends Effect {
  constructor() {
    super('Film', filmShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map(['cold', 'focus', 'pulse', 'grain'].map((name) => [name, new THREE.Uniform(name === 'grain' ? 0.05 : 0)])),
    });
  }
}

const TIERS: Record<Quality, { pixels: number; msaa: number; shadow: number; dof: boolean }> = {
  low: { pixels: 0.8e6, msaa: 0, shadow: 1024, dof: false },
  medium: { pixels: 1.6e6, msaa: 2, shadow: 1536, dof: true },
  high: { pixels: 2.6e6, msaa: 4, shadow: 2048, dof: true },
};

/** Renderer, camera and the film look. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.025, 60);
  readonly focusPoint = new THREE.Vector3(0, 1.2, -0.9);
  exposure = 1;
  cold = 0;
  narrow = 0;
  pulse = 0;
  shadowSize = 2048;
  private composer: EffectComposer;
  private exposureEffect = new ExposureEffect();
  private film = new FilmEffect();
  private dof: DepthOfFieldEffect;
  private dofPass: EffectPass;
  private quality: Quality = 'high';
  private scale = 1;
  private slow = 0;
  private fast = 0;

  constructor(parent: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', antialias: false, stencil: false, depth: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    parent.append(this.renderer.domElement);
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.dof = new DepthOfFieldEffect(this.camera, { worldFocusRange: 1.25, bokehScale: 3.2, resolutionScale: 0.5 });
    this.dof.target = this.focusPoint;
    this.dofPass = new EffectPass(this.camera, this.dof);
    this.composer.addPass(this.dofPass);
    const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.4, luminanceSmoothing: 0.4, intensity: 0.75, radius: 0.72 });
    this.composer.addPass(new EffectPass(this.camera, bloom, this.exposureEffect, new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), this.film));
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  setQuality(quality: Quality) {
    this.quality = quality;
    const tier = TIERS[quality];
    this.composer.multisampling = Math.min(tier.msaa, this.renderer.capabilities.maxSamples);
    this.dofPass.enabled = tier.dof;
    this.shadowSize = tier.shadow;
    this.scale = 1;
    this.resize();
  }

  private resize() {
    const w = innerWidth;
    const h = innerHeight;
    const wanted = Math.min(devicePixelRatio, Math.sqrt(TIERS[this.quality].pixels / (w * h)));
    this.renderer.setPixelRatio(Math.max(0.5, wanted * this.scale));
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Lowers the resolution when frames run long, and raises it again when there is room. */
  private adapt(dt: number) {
    if (dt > 0.2) return;
    this.slow = dt > 1 / 48 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    this.fast = dt < 1 / 57 ? this.fast + dt : 0;
    if (this.slow > 1.2 && this.scale > 0.6) {
      this.scale -= 0.1;
      this.slow = 0;
      this.resize();
    } else if (this.fast > 20 && this.scale < 1) {
      this.scale += 0.1;
      this.fast = 0;
      this.resize();
    }
  }

  render(dt: number, realDt: number) {
    this.adapt(realDt);
    this.exposureEffect.uniforms.get('exposure')!.value = this.exposure;
    const u = this.film.uniforms;
    u.get('cold')!.value = this.cold;
    u.get('focus')!.value = this.narrow;
    u.get('pulse')!.value = this.pulse;
    this.composer.render(dt);
  }
}

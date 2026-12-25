import * as THREE from 'three';

/** Window glass that grows frost inwards from its edges. */
export function frostedGlass() {
  const frost = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ color: 0xaebfd6, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, envMapIntensity: 1.4 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.frost = frost;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPane;\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPane = uv; vAt = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      varying vec2 vPane; varying vec3 vAt; uniform float frost;
      float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }
      float fern(vec2 p) { float a = 0., w = .5; for (int i = 0; i < 5; i++) { a += w * abs(fn(p) * 2. - 1.); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; w *= .5; } return a; }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
      vec2 q = vAt.zy * 17.;
      float veins = fern(q + fern(q * .6) * 1.6);
      vec2 e = min(vPane, 1. - vPane);
      float edge = min(e.x * 1.7, e.y) * 2.2 + (fn(q * .16) - .5) * .32;
      float ice = smoothstep(frost * 1.15, frost * 1.15 - .42, edge) * step(.001, frost);
      ice *= .35 + .65 * smoothstep(.62, .12, veins);
      roughnessFactor = mix(roughnessFactor, .82, ice);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .82, .95), ice);
      diffuseColor.a = mix(diffuseColor.a, .9, ice);`);
  };
  return { material, frost };
}

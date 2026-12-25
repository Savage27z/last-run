import * as THREE from 'three';

/** Gives the Rocketbox head a warmer terminator and sweat that beads up as `sweat` rises. */
export function dressSkin(material: THREE.MeshStandardMaterial, sweat: { value: number }) {
  material.envMapIntensity = 0.55;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sweat = sweat;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform float sweat;
      vec2 sh(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
      float bead(vec2 uv, float scale, float amount) {
        vec2 g = uv * scale; vec2 id = floor(g); vec2 f = fract(g);
        vec2 r = sh(id); float size = .12 + .22 * r.x * amount;
        float on = step(1. - amount * .2, sh(id + 17.).y);
        float d = length((f - .3 - .4 * r) * vec2(1., .82)) / size;
        return on * sqrt(max(0., 1. - d * d));
      }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        float skin = smoothstep(.12, .3, diffuseColor.r - diffuseColor.b * .55);
        float film = sweat * skin;
        float drops = film > .01 ? max(bead(vMapUv, 78., film), bead(vMapUv + .37, 130., film)) : 0.;
        drops *= smoothstep(.35, .7, sin(vMapUv.x * 23.) * .25 + sin(vMapUv.y * 31. + 2.) * .25 + .55);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * .6, film);
        roughnessFactor = mix(roughnessFactor, .2, smoothstep(.02, .5, drops));`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        if (film > .01) {
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          float hgt = drops * .0002;
          vec3 grad = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
          normal = normalize(abs(det) * normal - grad);
        }`)
      .replace('#include <opaque_fragment>', /* glsl */ `
        outgoingLight += diffuseColor.rgb * vec3(.030, .010, .005) * skin * (1. + length(reflectedLight.directDiffuse));
        #include <opaque_fragment>`);
  };
}

import * as THREE from 'three';

const vertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/* Each layer of the landscape is a vertical sheet at its own distance, so it scrolls with true parallax. */
const fragment = /* glsl */ `
varying vec3 vWorld;
uniform float travel, cold, tunnelFrom, tunnelTo, stationFrom, stationTo, time;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h1(i), h1(i + 1.), f); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(float x) { return n1(x) * .5 + n1(x * 2.1 + 7.) * .27 + n1(x * 4.3 + 3.) * .15 + n1(x * 9.1) * .08; }
void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  float side = sign(dir.x);
  float inv = 1. / max(abs(dir.x), .02);
  vec2 slope = vec2(dir.z, dir.y) * inv;
  vec2 wall = vec2(cameraPosition.z, cameraPosition.y) + slope * 2.6;
  float along = -wall.x + travel;
  vec3 col;
  if (along > tunnelFrom && along < tunnelTo) {
    float bricks = n2(vec2(along * .7, wall.y * 9.)) * .5 + n2(vec2(along * .15, wall.y * 26.)) * .5;
    col = vec3(.012, .011, .011) * (.4 + bricks);
    float cell = fract(along / 16.) * 16. - 8.;
    float lamp = exp(-abs(cell) * .55) * exp(-pow((wall.y - 2.05) * 1.7, 2.));
    float core = smoothstep(1.5, .3, abs(cell)) * smoothstep(.09, .03, abs(wall.y - 2.05));
    col += vec3(1., .52, .2) * (lamp * .12 + core * 2.2);
    col += vec3(.02) * smoothstep(.05, .0, abs(wall.y - .9 - .06 * sin(along * .5)));
  } else {
    float up = slope.y / length(vec2(1., slope.x));
    vec3 haze = mix(vec3(.030, .042, .075), vec3(.075, .095, .125), cold);
    vec3 zenith = mix(vec3(.004, .007, .020), vec3(.016, .024, .040), cold);
    col = mix(haze, zenith, smoothstep(0., .75, up));
    vec2 star = vec2(atan(dir.z, dir.x) * 90., up * 90.);
    float s = h2(floor(star));
    col += step(.992, s) * smoothstep(.45, .1, length(fract(star) - .5)) * smoothstep(.12, .5, up) * (1. - cold) * .55;
    vec2 moon = vec2(slope.x * side + .55, up - .36);
    float md = length(moon);
    col += side > 0. ? vec3(.8, .88, 1.) * (smoothstep(.034, .030, md) * 1.6 + exp(-md * 7.) * .13) * (1. - cold * .6) : vec3(0.);
    float eye = cameraPosition.y + 1.1;
    vec3 snow = mix(vec3(.030, .040, .062), vec3(.085, .10, .13), cold);
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float d = i == 0 ? 1400. : i == 1 ? 420. : i == 2 ? 120. : i == 3 ? 42. : 15.;
      float z = -(cameraPosition.z + slope.x * d) + travel + side * 311.;
      float y = eye + slope.y * d;
      float hill = i == 0 ? 90. + 190. * fbm(z * .0016) : i == 1 ? 14. + 52. * fbm(z * .006 + 9.) : i == 2 ? 2. + 9. * fbm(z * .017 + 31.) : i == 3 ? .6 + 2.4 * n1(z * .035) : .3 + .5 * n1(z * .09);
      float soft = d * .004 + .02;
      float rows = 0.;
      if (i >= 2) {
        float w = i == 2 ? 3.4 : i == 3 ? 3.1 : 5.2;
        float id = floor(z / w);
        float r = h1(id + fi * 57. + side * 13.);
        float x = abs(fract(z / w) - .5 - (r - .5) * .4) * w;
        float tall = (i == 2 ? 7. : i == 3 ? 6.5 : 4.6) * (.55 + r * .7) * step(i == 4 ? .62 : .28, h1(id * 1.7 + fi));
        float ragged = .82 + .18 * sin(y * (i == 2 ? 6. : 10.) + r * 20.);
        rows = tall - x * (3.4 + r * 1.5) / ragged;
      }
      float mask = smoothstep(-soft, soft, hill - y);
      float trees = smoothstep(-soft * 2., soft * 2., hill + rows - y) * step(.01, rows);
      float fog = i == 0 ? .74 : i == 1 ? .52 : i == 2 ? .30 : i == 3 ? .13 : .04;
      vec3 ground = mix(snow * (.55 + .6 * n2(vec2(z * .13, y * 1.4))), haze, fog);
      vec3 wood = mix(vec3(.004, .006, .009) + snow * .10 * cold, haze, fog);
      col = mix(col, wood, trees);
      col = mix(col, ground, mask);
      if (i == 2) {
        float id = floor(z / 46.);
        vec2 q = vec2((fract(z / 46.) - .5 - (h1(id) - .5) * .7) * 46., y - hill - .9);
        float lit = step(.80, h1(id * 3.3 + 2.)) * (1. - cold * .85);
        col += lit * vec3(1., .55, .2) * (smoothstep(.9, .3, length(q)) * .9 + exp(-length(q) * .5) * .06);
      }
    }
    float pz = fract((-(cameraPosition.z + slope.x * 5.) + travel) / 38.) * 38. - 19.;
    float py = eye + slope.y * 5.;
    float pole = smoothstep(.55, .1, abs(pz)) * smoothstep(7.4, 7.3, py) * .8;
    col = mix(col, vec3(.003), pole);
    float wire = smoothstep(.05, .0, abs(py - 6.5 + .7 * (1. - pow(pz / 19., 2.)))) + smoothstep(.05, .0, abs(py - 6.0 + .7 * (1. - pow(pz / 19., 2.))));
    col = mix(col, vec3(.004), wire * .55);
    float sz = -(cameraPosition.z + slope.x * 4.4) + travel;
    if (sz > stationFrom && sz < stationTo) {
      float sy = cameraPosition.y + slope.y * 4.4;
      vec3 plat = vec3(.05, .036, .024) * (.5 + n2(vec2(sz * .4, sy * 5.)) * .8);
      col = mix(col, plat, smoothstep(.72, .66, sy) + smoothstep(3.1, 3.2, sy) * .9);
      float c = fract(sz / 9.) * 9. - 4.5;
      col = mix(col, vec3(.006), smoothstep(.45, .2, abs(c)) * step(.6, sy));
      float l = fract(sz / 9. + .5) * 9. - 4.5;
      vec2 q = vec2(l * .55, (sy - 2.55) * 2.);
      col += vec3(1., .66, .34) * (smoothstep(.45, .1, length(q)) * 3.2 + exp(-length(q) * 1.2) * .5);
    }
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float d = 1.1 + fi * 1.3;
      vec2 p = vec2(-(cameraPosition.z + slope.x * d) + travel * (1. + fi * .02), cameraPosition.y + slope.y * d + time * (.8 + fi * .3));
      vec2 g = vec2(p.x * .42, p.y * (5.5 - fi));
      vec2 id = floor(g);
      float r = h2(id + fi * 19.);
      vec2 f = fract(g) - .5;
      col += step(1. - cold * .34, r) * smoothstep(.5, 0., abs(f.x)) * smoothstep(.16, .02, abs(f.y + (r - .5) * .5)) * vec3(.16, .19, .24);
    }
  }
  gl_FragColor = vec4(col, 1.);
}`;

/** The night outside: mountains, trees, stations and tunnels, all in one shader behind the windows. */
export class Exterior {
  readonly group = new THREE.Group();
  readonly speed = 24;
  travel = 400;
  cold = 0;
  private uniforms = Object.fromEntries(
    ['travel', 'cold', 'tunnelFrom', 'tunnelTo', 'stationFrom', 'stationTo', 'time'].map((name) => [name, { value: -1 }]),
  ) as Record<string, THREE.IUniform<number>>;

  constructor(half: number, zMin: number, zMax: number) {
    const material = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms, side: THREE.DoubleSide, toneMapped: false });
    for (const side of [-1, 1]) {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(zMax - zMin + 4, 2.2), material);
      sheet.rotation.y = -side * Math.PI / 2;
      sheet.position.set(side * (half + 0.14), 1.45, (zMin + zMax) / 2);
      this.group.add(sheet);
    }
    const rear = new THREE.Mesh(new THREE.PlaneGeometry(2, 2.4), new THREE.MeshBasicMaterial({ color: 0x05070c }));
    rear.position.set(0, 1.4, zMin - 0.3);
    this.group.add(rear);
  }

  /** The mouth arrives at the far end of the car almost at once, then sweeps past the windows. */
  enterTunnel() {
    this.uniforms.tunnelFrom!.value = this.travel + 10;
    this.uniforms.tunnelTo!.value = this.travel + 1e6;
  }

  leaveTunnel() {
    this.uniforms.tunnelTo!.value = this.travel + 10;
  }

  passStation(length = 90) {
    this.uniforms.stationFrom!.value = this.travel + 14;
    this.uniforms.stationTo!.value = this.travel + 14 + length;
  }

  update(dt: number) {
    this.travel += this.speed * dt;
    this.uniforms.travel!.value = this.travel;
    this.uniforms.cold!.value = this.cold;
    this.uniforms.time!.value += dt;
  }
}

import * as THREE from 'three';
import type { Assets } from '../engine/assets';
import { ease, poseFrom, TAU, type Pose } from '../engine/math';
import type { CarMaterials } from './car';

const V = THREE.Vector3;

/** Muzzle, in the revolver's own space: +X is the barrel, +Y is up, +Z is its right side. */
export const MUZZLE = 0.153;
/** Height of the revolver's centre when it lies on its side. */
export const LYING = 0.0215;

/** Turns roughness into something handled: smudges, fine scratches and worn edges. */
function handled(material: THREE.MeshStandardMaterial, amount: number) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOwn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOwn = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      varying vec3 vOwn;
      float gh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float gn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(mix(gh(i), gh(i + vec3(1,0,0)), f.x), mix(gh(i + vec3(0,1,0)), gh(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(gh(i + vec3(0,0,1)), gh(i + vec3(1,0,1)), f.x), mix(gh(i + vec3(0,1,1)), gh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        float smudge = gn(vOwn * 90.) * .6 + gn(vOwn * 260.) * .4;
        float scratch = smoothstep(.80, .95, gn(vOwn * vec3(60., 900., 900.))) + smoothstep(.84, .95, gn(vOwn * vec3(800., 70., 500.)));
        roughnessFactor = clamp(roughnessFactor + (smudge - .45) * ${amount.toFixed(2)} + scratch * .12, .12, 1.);
        diffuseColor.rgb *= 1. + scratch * .9 + (smudge - .5) * .35;`);
  };
  return material;
}

/** Where the crane turns, low on the left of the frame, and how far it swings. */
const HINGE = new V(0, -0.041, -0.002);
const SWING = -1.72;
/** Chamber centres from the cylinder's axis, and how much the cartridge shrinks to fit, by chamber count. */
const CHAMBER = { 6: { radius: 0.0123, fit: 1 }, 8: { radius: 0.014, fit: 0.9 } } as Record<number, { radius: number; fit: number }>;

export class Revolver {
  readonly group = new THREE.Group();
  readonly round: THREE.Object3D;
  /** 0 at rest, 1 fully drawn. */
  pull = 0;
  /** 0 shut, 1 with the cylinder swung out to the left. */
  open = 0;
  private crane = new THREE.Group();
  private yoke: THREE.Mesh;
  private seated: THREE.Object3D[] = [];
  private cylinders: Record<number, THREE.Object3D> = {};
  private chambers = 6;
  private hammer: THREE.Object3D;
  private trigger: THREE.Object3D;
  private turn = 0;
  private advance = 0;
  private spinning: { from: number; to: number; elapsed: number; duration: number; tick: number } | null = null;
  private drop = 0;
  onTick: (speed: number) => void = () => {};

  constructor(assets: Assets, m: CarMaterials) {
    const scene = assets.model('props/revolver').scene;
    const steel = handled(new THREE.MeshStandardMaterial({ color: 0x4a4f59, metalness: 1, roughness: 0.3, envMapIntensity: 1.5 }), 0.3);
    const bright = handled(new THREE.MeshStandardMaterial({ color: 0xa9a49a, metalness: 1, roughness: 0.28, envMapIntensity: 1.3 }), 0.25);
    const wood = m.panel.clone();
    wood.color.set(0x7d6a58);
    wood.roughness = 0.55;
    const byName: Record<string, THREE.Material> = {
      steel, bright, wood,
      brass: m.brass,
      copper: new THREE.MeshStandardMaterial({ color: 0xb06a45, metalness: 1, roughness: 0.35 }),
      bore: new THREE.MeshStandardMaterial({ color: 0x050505, metalness: 0.2, roughness: 0.9 }),
    };
    scene.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.material = byName[(node.material as THREE.Material).name] ?? steel;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    const part = (name: string) => {
      const found = scene.getObjectByName(name);
      if (!found) throw new Error(`Revolver model has no ${name}`);
      return found;
    };
    this.cylinders = { 6: part('cylinder6'), 8: part('cylinder8') };
    this.hammer = part('hammer');
    this.trigger = part('trigger');
    this.round = part('round');
    this.round.removeFromParent();
    this.group.add(scene);
    this.crane.position.copy(HINGE);
    this.group.add(this.crane);
    for (const cylinder of Object.values(this.cylinders)) {
      cylinder.position.sub(HINGE);
      this.crane.add(cylinder);
    }
    const reach = this.cylinders[6]!.position.y;
    this.yoke = new THREE.Mesh(new THREE.CapsuleGeometry(0.0052, reach, 6, 16).scale(1, 1, 0.34).rotateY(Math.PI / 2).translate(0.0238, reach / 2, 0), steel);
    this.yoke.castShadow = true;
    this.crane.add(this.yoke);
    this.setChambers(6);
  }

  setChambers(count: number) {
    this.chambers = count;
    for (const [n, cylinder] of Object.entries(this.cylinders)) cylinder.visible = Number(n) === count;
  }

  /** The chamber a round goes into next, in world space: rim at the origin, +X the way it slides in. */
  mouth(out: Pose, backedOut = 0): Pose {
    const { radius } = CHAMBER[this.chambers]!;
    const cylinder = this.cylinders[this.chambers]!;
    cylinder.updateWorldMatrix(true, false);
    const angle = Math.PI / 2 - this.turn;
    out.position.set(-0.0215 - backedOut, Math.sin(angle) * radius, Math.cos(angle) * radius).applyMatrix4(cylinder.matrixWorld);
    this.group.getWorldQuaternion(out.quaternion);
    out.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), this.crane.rotation.x));
    return out;
  }

  get fit() {
    return CHAMBER[this.chambers]!.fit;
  }

  /** Leaves a cartridge in the chamber at the mouth, then turns the cylinder on by one. */
  seat() {
    const { radius, fit } = CHAMBER[this.chambers]!;
    const round = this.round.clone();
    const angle = Math.PI / 2 - this.turn;
    round.position.set(-0.0215, Math.sin(angle) * radius, Math.cos(angle) * radius);
    round.scale.set(1, fit, fit);
    this.cylinders[this.chambers]!.add(round);
    this.seated.push(round);
  }

  /** Turns to the next empty chamber. */
  index(seconds: number) {
    this.spinning = { from: this.turn, to: this.turn + TAU / this.chambers, elapsed: 0, duration: seconds, tick: 0 };
  }

  /** Once shut, nothing about the cylinder may show where the rounds are. */
  empty() {
    for (const round of this.seated) round.removeFromParent();
    this.seated = [];
  }

  /** Spins to land on a chamber boundary. Which chamber it is stays with the rules engine. */
  spin(duration: number, turns: number) {
    const step = TAU / this.chambers;
    this.turn += this.advance * step;
    this.advance = 0;
    const to = Math.round((this.turn + turns * TAU) / step) * step;
    this.spinning = { from: this.turn, to, elapsed: 0, duration, tick: 0 };
  }

  /** Lets the hammer fall from wherever it is. */
  release() {
    this.drop = this.pull;
    this.pull = 0;
    this.turn += TAU / this.chambers;
    this.advance = 0;
  }

  update(dt: number) {
    const step = TAU / this.chambers;
    if (this.spinning) {
      const s = this.spinning;
      s.elapsed += dt;
      const k = Math.min(1, s.elapsed / s.duration);
      this.turn = s.from + (s.to - s.from) * ease.out(k);
      const tick = Math.floor((this.turn - s.from) / step);
      if (tick !== s.tick) {
        s.tick = tick;
        this.onTick(1 - k);
      }
      if (k >= 1) this.spinning = null;
    }
    this.crane.rotation.x = SWING * this.open;
    this.yoke.visible = this.open > 0.02;
    this.drop = Math.max(0, this.drop - dt * 26);
    this.advance = ease.inOut(Math.min(1, this.pull * 1.12));
    this.cylinders[this.chambers]!.rotation.x = this.turn + this.advance * step;
    this.hammer.rotation.z = Math.max(this.pull, this.drop) * 0.66;
    this.trigger.rotation.z = -Math.max(this.pull, this.drop) * 0.42;
  }
}

/** How the revolver lies in front of a seat: right side up, grip towards the player. Coordinates are seat-local. */
export function restingPose(): Pose {
  const forward = new V(0.55, 0, 0.84);
  return poseFrom(new V(0.02, 0, 0.57), forward, new V(0, 1, 0).cross(forward));
}

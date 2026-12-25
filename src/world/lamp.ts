import * as THREE from 'three';
import { lathe } from './geometry';
import type { CarMaterials } from './car';
import type { Sway } from './sway';

/** The hanging lamp: a real pendulum carrying the one key light. */
export class Lamp {
  readonly group = new THREE.Group();
  readonly light: THREE.SpotLight;
  private bulb: THREE.MeshStandardMaterial;
  private angle = new THREE.Vector2();
  private speed = new THREE.Vector2();
  private readonly drop = 0.94;

  constructor(materials: CarMaterials, shadowSize: number) {
    this.group.position.set(0, 2.62, 0);
    const y = -this.drop;
    this.bulb = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffb066, emissiveIntensity: 9 });
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, this.drop - 0.12, 10), materials.brass);
    rod.position.y = y / 2 + 0.05;
    const profile: [number, number][] = [[0.205, 0], [0.2, 0.012], [0.165, 0.045], [0.11, 0.078], [0.06, 0.098], [0.035, 0.115], [0.03, 0.15], [0.012, 0.165]];
    const shade = new THREE.Mesh(lathe(profile, 64), materials.brass);
    const inner = new THREE.Mesh(lathe(profile.slice(0, 5).map(([r, h]) => [r - 0.002, h - 0.002] as [number, number]), 64), materials.enamel);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.004, 10, 64), materials.brass);
    rim.rotation.x = Math.PI / 2;
    for (const part of [shade, inner, rim]) part.position.y = y;
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.034, 24, 16), this.bulb);
    glass.position.y = y + 0.035;
    this.light = new THREE.SpotLight(0xffd2a2, 11, 6, 1.24, 0.55, 2);
    this.light.position.y = y + 0.03;
    this.light.target.position.y = y - 1;
    this.light.castShadow = true;
    this.light.shadow.mapSize.setScalar(shadowSize);
    this.light.shadow.camera.near = 0.12;
    this.light.shadow.camera.far = 3.5;
    this.light.shadow.bias = -0.0009;
    this.light.shadow.normalBias = 0.012;
    this.light.shadow.radius = 5;
    this.group.add(rod, shade, inner, rim, glass, this.light, this.light.target);
  }

  push(x: number, z: number) {
    this.speed.x += x;
    this.speed.y += z;
  }

  update(dt: number, sway: Sway, power: number) {
    const k = 9.81 / this.drop;
    const step = Math.min(dt, 1 / 20);
    this.speed.x += (-k * this.angle.x - 0.35 * this.speed.x - sway.ax / this.drop) * step;
    this.speed.y += (-k * this.angle.y - 0.35 * this.speed.y - sway.az / this.drop) * step;
    this.angle.addScaledVector(this.speed, step);
    this.group.rotation.set(-this.angle.y, 0, this.angle.x);
    this.light.intensity = 11 * power;
    this.bulb.emissiveIntensity = 9 * power;
  }
}

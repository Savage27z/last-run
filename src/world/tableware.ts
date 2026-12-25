import * as THREE from 'three';
import type { Assets } from '../engine/assets';
import { clamp } from '../engine/math';
import { Builder, lathe, softBox } from './geometry';
import { TABLE_HALF, TABLE_TOP, type CarMaterials } from './car';
import type { Sway } from './sway';

interface Loose {
  object: THREE.Object3D;
  home: THREE.Vector2;
  offset: THREE.Vector2;
  speed: THREE.Vector2;
  grip: number;
  liquid?: THREE.Object3D;
}

function paperTicket() {
  const canvas = document.createElement('canvas');
  canvas.width = 460;
  canvas.height = 240;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#b39c6e';
  c.fillRect(0, 0, 460, 240);
  c.strokeStyle = c.fillStyle = '#3a2817';
  c.lineWidth = 3;
  c.strokeRect(14, 14, 432, 212);
  c.setLineDash([7, 7]);
  c.beginPath();
  c.moveTo(96, 14);
  c.lineTo(96, 226);
  c.stroke();
  c.textAlign = 'center';
  c.font = '600 38px Georgia, serif';
  c.fillText('NIGHT SERVICE', 272, 84);
  c.font = '24px Georgia, serif';
  c.fillText('Harrow Vale', 272, 130);
  c.fillText('to the last stop', 272, 162);
  c.fillStyle = '#7d2618';
  c.fillText('SINGLE', 272, 204);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.92 });
}

/** The table and the things on it, which slide when the train lurches. */
export class Tableware {
  readonly group = new THREE.Group();
  onSlide: (speed: number) => void = () => {};
  readonly flame: THREE.PointLight;
  private loose: Loose[] = [];
  private flames: THREE.MeshBasicMaterial[] = [];
  private quiet = 0;

  constructor(assets: Assets, m: CarMaterials) {
    const top = TABLE_TOP;
    const w = TABLE_HALF * 2;
    const build = new Builder();
    const slab = softBox(w, 0.04, w, 0.03, 4);
    build.add(m.table, slab, 0, top - 0.02, 0);
    build.box(m.dark, w - 0.12, 0.09, w - 0.12, 0, top - 0.085, 0);
    for (const x of [-1, 1]) {
      build.box(m.brass, 0.004, 0.012, w - 0.05, x * (TABLE_HALF + 0.0005), top - 0.02, 0);
      build.box(m.brass, w - 0.05, 0.012, 0.004, 0, top - 0.02, x * (TABLE_HALF + 0.0005));
      for (const z of [-1, 1]) {
        build.add(m.dark, lathe([[0.03, 0], [0.034, 0.02], [0.024, 0.06], [0.03, 0.3], [0.042, 0.52], [0.03, 0.56], [0.045, 0.6], [0.045, 0.7]], 24), x * 0.55, 0, z * 0.55);
      }
    }
    this.group.add(build.build({ cast: true }));

    const glassMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.22, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true });
    const whiskey = new THREE.MeshStandardMaterial({ color: 0x9a4708, roughness: 0.05, transparent: true, opacity: 0.86, emissive: 0x3a1500, emissiveIntensity: 0.5 });
    const glassShape = lathe([[0, 0], [0.032, 0], [0.036, 0.004], [0.04, 0.085], [0.0385, 0.086], [0.0345, 0.014], [0, 0.013]], 12);
    for (const [x, z, fill] of [[0.36, 0.42, 0.024], [-0.44, 0.3, 0.018], [-0.3, -0.42, 0.034], [0.5, -0.2, 0.012]] as const) {
      const tumbler = new THREE.Group();
      const shell = new THREE.Mesh(glassShape, glassMaterial);
      const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.0355, 0.0335, fill, 24), whiskey);
      liquid.position.y = 0.014 + fill / 2;
      shell.castShadow = false;
      liquid.castShadow = true;
      tumbler.add(liquid, shell);
      this.place(tumbler, x, z, 1, liquid);
    }

    const bottles = assets.model('props/wine_bottles_01').scene;
    const bottle = this.pick(bottles, 'wine_bottles_01_bordeaux');
    this.place(bottle, -0.5, -0.5, 2.4);
    const watch = assets.model('props/vintage_pocket_watch').scene.clone();
    this.layFlat(watch, 1.0);
    this.place(watch, -0.42, 0.06, 1.5);
    const cigarettes = new THREE.Group();
    const caseScene = assets.model('props/cigarette_case').scene.clone();
    const closed = caseScene.children.find((c) => c.name === 'cigarette_case');
    if (closed) {
      closed.position.set(0, 0, 0);
      cigarettes.add(closed);
    }
    cigarettes.rotation.y = 0.5;
    this.place(cigarettes, 0.33, -0.38, 1.4);

    const candle = this.pick(assets.model('props/brass_candleholders').scene, 'brass_candleholder_01');
    this.place(candle, 0.5, -0.5, 3);
    candle.traverse((node) => {
      if (node instanceof THREE.Mesh && String((node.material as THREE.Material).name).includes('flame')) {
        node.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.3, 0.7), transparent: true, opacity: 0.9 });
        node.castShadow = false;
        this.flames.push(node.material as THREE.MeshBasicMaterial);
      }
    });
    const height = new THREE.Box3().setFromObject(candle).max.y;
    this.flame = new THREE.PointLight(0xff8a3c, 0.35, 2.2, 2);
    this.flame.position.set(0, height - TABLE_TOP + 0.02, 0);
    candle.add(this.flame);

    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.115, 0.06).rotateX(-Math.PI / 2).translate(0, 0.001, 0), paperTicket());
    card.rotation.y = 0.3;
    this.place(card, 0.3, 0.12, 0.9);
  }

  private pick(scene: THREE.Object3D, name: string) {
    const holder = new THREE.Group();
    const found = scene.getObjectByName(name);
    if (!found) throw new Error(`No ${name} in model`);
    const copy = found.clone();
    copy.position.set(0, 0, 0);
    holder.add(copy);
    return holder;
  }

  private layFlat(object: THREE.Object3D, scale: number) {
    object.scale.setScalar(scale);
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    if (size.y > size.z) object.rotation.x = -Math.PI / 2;
    object.updateMatrixWorld(true);
    const flat = new THREE.Box3().setFromObject(object);
    object.position.y -= flat.min.y;
  }

  private place(object: THREE.Object3D, x: number, z: number, grip: number, liquid?: THREE.Object3D) {
    const holder = new THREE.Group();
    holder.add(object);
    holder.position.set(x, TABLE_TOP, z);
    object.traverse((node) => {
      if (node instanceof THREE.Mesh && !(node.material as THREE.Material).transparent) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    this.group.add(holder);
    this.loose.push({ object: holder, home: new THREE.Vector2(x, z), offset: new THREE.Vector2(), speed: new THREE.Vector2(), grip, liquid });
  }

  update(dt: number, sway: Sway, power: number) {
    let loudest = 0;
    this.quiet -= dt;
    for (const item of this.loose) {
      const push = new THREE.Vector2(-sway.ax, -sway.az);
      const moving = item.speed.length() > 0.004;
      const hold = item.grip * (moving ? 0.38 : 0.72);
      if (moving || push.length() > hold) {
        item.speed.addScaledVector(push, dt * 0.55);
        const slow = hold * dt * 0.55;
        const v = item.speed.length();
        item.speed.multiplyScalar(v > slow ? (v - slow) / v : 0);
        item.speed.addScaledVector(item.offset, -dt * 1.2);
        item.offset.addScaledVector(item.speed, dt);
        item.offset.clampLength(0, 0.075);
        loudest = Math.max(loudest, item.speed.length());
      }
      item.object.position.set(item.home.x + item.offset.x, TABLE_TOP, item.home.y + item.offset.y);
      if (item.liquid) {
        item.liquid.rotation.z = clamp(sway.ax * 0.07, -0.16, 0.16);
        item.liquid.rotation.x = clamp(-sway.az * 0.07, -0.16, 0.16);
      }
    }
    if (loudest > 0.02 && this.quiet <= 0) {
      this.quiet = 0.5;
      this.onSlide(loudest);
    }
    const flicker = 1 + Math.sin(sway.time * 11) * 0.06 + Math.sin(sway.time * 23.7) * 0.05 + sway.ax * 0.1;
    this.flame.intensity = 0.35 * flicker * (0.4 + 0.6 * power);
    for (const mesh of this.flames) mesh.color.setRGB(5, 2.3, 0.7).multiplyScalar(flicker);
  }
}

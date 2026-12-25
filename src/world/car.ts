import * as THREE from 'three';
import type { Assets } from '../engine/assets';
import { Builder, curtain, lathe, softBox } from './geometry';
import { frostedGlass } from './glass';

export const HALF = 1.62;
export const REAR = -8.55;
export const FRONT = 2.85;
export const TABLE_TOP = 0.765;
export const TABLE_HALF = 0.66;
const BAY = 1.9;
const BAYS = [1.9, 0, -1.9, -3.8, -5.7, -7.6];
const SILL = 0.9;
const HEAD = 1.93;
const PANE = 1.44;

export function makeMaterials(assets: Assets) {
  const brass = new THREE.MeshStandardMaterial({ color: 0xb98a45, metalness: 1, roughness: 0.3 });
  return {
    panel: assets.material('rosewood_veneer1', 0.9, { color: 0x84705f, roughness: 1.3 }),
    dark: assets.material('rosewood_veneer1', 0.7, { color: 0x49382f, roughness: 1.7 }),
    table: assets.material('wood_table_worn', 1.1, { color: 0xa3a79a, roughness: 0.82, envMapIntensity: 0.7 }),
    floor: assets.material('dark_wooden_planks', 1.6, { color: 0x6b5146 }),
    carpet: assets.material('dirty_carpet', 0.9, { color: 0x9a3a34 }),
    velvet: assets.material('velour_velvet', 0.55, { color: 0x9a3036, side: THREE.DoubleSide, metalness: 0 }),
    ceiling: assets.material('floral_jacquard', 0.8, { color: 0xd8b98c, side: THREE.DoubleSide, metalness: 0 }),
    brass,
    enamel: new THREE.MeshStandardMaterial({ color: 0xf3e3c4, roughness: 0.5, side: THREE.BackSide }),
    linen: new THREE.MeshStandardMaterial({ color: 0x9d9384, roughness: 0.95 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x3a1c0a, emissive: 0xff9a45, emissiveIntensity: 1.5, roughness: 1, side: THREE.DoubleSide }),
  };
}
export type CarMaterials = ReturnType<typeof makeMaterials>;

function sign() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#1a120c';
  c.fillRect(0, 0, 512, 96);
  c.strokeStyle = '#c79a52';
  c.lineWidth = 4;
  c.strokeRect(8, 8, 496, 80);
  c.fillStyle = '#d9ae66';
  c.font = '600 44px Georgia, serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.letterSpacing = '12px';
  c.fillText('LAST STOP', 262, 50);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.4, metalness: 0.2, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12 });
}

/** The dining car. Static, so everything is merged by material. */
export class Car {
  readonly group = new THREE.Group();
  readonly frost: { value: number };
  private houseLights: { light: THREE.PointLight; base: number }[] = [];
  private glow: THREE.MeshStandardMaterial;
  private rims: { light: THREE.PointLight; base: number }[] = [];

  constructor(assets: Assets, readonly materials: CarMaterials) {
    const m = materials;
    this.glow = m.glow;
    const length = FRONT - REAR;
    const mid = (FRONT + REAR) / 2;
    const shell = new Builder();
    const glass = new Builder();
    const pane = frostedGlass();
    this.frost = pane.frost;

    shell.box(m.floor, HALF * 2 + 0.2, 0.05, length, 0, -0.025, mid);
    shell.box(m.carpet, 2.5, 0.014, length, 0, 0.004, mid);

    for (const s of [-1, 1]) {
      const x = s * (HALF + 0.05);
      shell.box(m.panel, 0.1, SILL, length, x, SILL / 2, mid);
      shell.box(m.dark, 0.05, 0.16, length, s * (HALF - 0.02), 0.08, mid);
      shell.box(m.dark, 0.09, 0.045, length, s * (HALF - 0.02), SILL + 0.005, mid);
      shell.box(m.panel, 0.1, 0.34, length, x, HEAD + 0.17, mid);
      shell.box(m.dark, 0.07, 0.05, length, s * (HALF - 0.02), HEAD + 0.02, mid);
      shell.box(m.dark, 0.12, 0.06, length, s * (HALF - 0.03), HEAD + 0.36, mid);
      shell.add(m.brass, new THREE.CylinderGeometry(0.009, 0.009, length, 10), s * (HALF - 0.085), HEAD - 0.012, mid, Math.PI / 2);
      for (const z of BAYS) {
        for (const e of [-1, 1]) {
          if (z === FRONT) continue;
          shell.box(m.panel, 0.1, HEAD - SILL, (BAY - PANE) / 2, x, (SILL + HEAD) / 2, z + (e * (BAY + PANE)) / 4);
          shell.box(m.dark, 0.05, HEAD - SILL, 0.04, s * (HALF - 0.01), (SILL + HEAD) / 2, z + (e * PANE) / 2);
          shell.add(m.velvet, curtain(0.42, HEAD - SILL - 0.07, 5), s * (HALF - 0.085), (SILL + HEAD) / 2 + 0.012, z + e * (PANE / 2 - 0.1), 0, (-s * Math.PI) / 2, 0);
        }
        for (const p of [-0.46, 0.46]) shell.add(m.dark, softBox(0.03, 0.56, 0.72, 0.012), s * (HALF - 0.005), 0.47, z + p);
        glass.add(pane.material, new THREE.PlaneGeometry(PANE, HEAD - SILL), s * (HALF + 0.05), (SILL + HEAD) / 2, z, 0, (-s * Math.PI) / 2, 0);
        // Sconce on the pillar.
        const pz = z - BAY / 2;
        if (pz > REAR + 0.3) {
          shell.add(m.brass, new THREE.CylinderGeometry(0.035, 0.035, 0.02, 20), s * (HALF - 0.01), 1.5, pz, 0, 0, Math.PI / 2);
          shell.add(m.brass, new THREE.CylinderGeometry(0.007, 0.007, 0.09, 8), s * (HALF - 0.05), 1.5, pz, 0, 0, Math.PI / 2);
          shell.add(m.glow, lathe([[0.022, 0.08], [0.034, 0.05], [0.05, 0]], 20), s * (HALF - 0.095), 1.5, pz);
        }
      }
      // Luggage rack.
      for (const r of [0, 1, 2]) shell.add(m.brass, new THREE.CylinderGeometry(0.008, 0.008, length, 8), s * (HALF - 0.1 - r * 0.1), 2.17 - r * 0.006, mid, Math.PI / 2);
    }

    // Vaulted ceiling with timber ribs.
    const arch = (u: number) => new THREE.Vector2(u * (HALF + 0.1), 2.27 + 0.36 * Math.sqrt(Math.max(0, 1 - u * u)));
    const steps = 28;
    const vault = new THREE.PlaneGeometry(1, length, steps, 1);
    const vp = vault.attributes.position!;
    const vuv = vault.attributes.uv!;
    for (let i = 0; i < vp.count; i++) {
      const q = arch(vp.getX(i) * 2);
      const along = vp.getY(i);
      vuv.setXY(i, q.x, along);
      vp.setXYZ(i, q.x, q.y, along);
    }
    vault.computeVertexNormals();
    shell.add(m.ceiling, vault, 0, 0, mid);
    for (const z of [...BAYS.map((b) => b - BAY / 2), 2.8]) {
      for (let i = 0; i < 18; i++) {
        const a = arch((i / 18) * 2 - 1);
        const b = arch(((i + 1) / 18) * 2 - 1);
        shell.add(m.dark, new THREE.BoxGeometry(a.distanceTo(b) + 0.012, 0.05, 0.08), (a.x + b.x) / 2, (a.y + b.y) / 2 - 0.02, z, 0, 0, Math.atan2(b.y - a.y, b.x - a.x));
      }
    }

    // End walls, each with a door.
    for (const [z, s] of [[REAR, 1], [FRONT, -1]] as const) {
      shell.box(m.panel, HALF * 2, 2.7, 0.08, 0, 1.35, z - s * 0.04);
      shell.box(m.dark, 0.94, 2.02, 0.05, 0, 1.01, z + s * 0.02);
      shell.box(m.panel, 0.8, 1.92, 0.05, 0, 0.97, z + s * 0.035);
      shell.add(m.dark, softBox(0.6, 0.6, 0.03, 0.01), 0, 0.45, z + s * 0.065);
      shell.box(m.brass, 0.52, 0.72, 0.02, 0, 1.42, z + s * 0.06);
      shell.box(new THREE.MeshStandardMaterial({ color: 0x060910, roughness: 0.08, metalness: 0.4 }), 0.47, 0.67, 0.02, 0, 1.42, z + s * 0.065);
      shell.add(m.brass, new THREE.CylinderGeometry(0.011, 0.011, 0.24, 12), 0.33, 1.02, z + s * 0.1);
    }
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.15), sign());
    plate.position.set(0, 2.16, REAR + 0.012);
    this.group.add(plate);

    // Booths further down the car.
    const places: THREE.Matrix4[] = [];
    for (const z of [-3.35, -5.25, -7.15]) {
      for (const s of [-1, 1]) {
        const x = s * 1.12;
        shell.add(m.linen, softBox(0.78, 0.03, 0.74, 0.02), x, 0.74, z);
        shell.box(m.linen, 0.76, 0.2, 0.72, x, 0.635, z);
        shell.add(m.dark, lathe([[0.2, 0], [0.16, 0.03], [0.045, 0.07], [0.04, 0.55], [0.1, 0.6]], 24), x, 0, z);
        shell.add(m.brass, lathe([[0.055, 0], [0.05, 0.012], [0.012, 0.025], [0.009, 0.19], [0.012, 0.2]], 24), x + s * 0.2, 0.755, z);
        shell.add(m.glow, lathe([[0.045, 0.27], [0.08, 0.16]], 28), x + s * 0.2, 0.755, z);
        for (const e of [-1, 1]) {
          places.push(new THREE.Matrix4().makeRotationY(e > 0 ? Math.PI : 0).setPosition(x, 0, z + e * 0.62));
        }
      }
    }
    const chair = assets.model('props/GreenChair_01').scene;
    chair.updateMatrixWorld(true);
    chair.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const copies = new THREE.InstancedMesh(node.geometry, node.material, places.length);
      places.forEach((place, i) => copies.setMatrixAt(i, place.clone().multiply(node.matrixWorld)));
      copies.computeBoundingSphere();
      this.group.add(copies);
    });

    this.group.add(shell.build({ cast: false }), glass.build({ receive: false }));

    const cases = assets.model('props/vintage_suitcase').scene.clone();
    const luggage = new THREE.Group();
    for (const [match, x, z, turn] of [['01', -1.42, -0.55, 0.1], ['02', -1.42, -1.35, -0.06], ['01', 1.42, -2.3, 0.05], ['02', 1.42, 0.1, 0.1]] as const) {
      const one = new THREE.Group();
      for (const child of cases.children.filter((c) => c.name.includes(`suitcase_${match}`))) one.add(child.clone());
      const size = new THREE.Box3().setFromObject(one);
      const centre = size.getCenter(new THREE.Vector3());
      for (const child of one.children) child.position.sub(new THREE.Vector3(centre.x, size.min.y, centre.z));
      const holder = new THREE.Group();
      holder.add(one);
      one.rotation.x = -Math.PI / 2;
      one.position.y = (size.max.z - size.min.z) / 2;
      one.position.z = 0.2;
      holder.scale.setScalar(0.62);
      holder.rotation.y = Math.PI / 2 + turn;
      holder.position.set(x, 2.18, z);
      luggage.add(holder);
    }
    this.group.add(luggage);

    const lamp = (color: number, base: number, reach: number, x: number, y: number, z: number, list = this.houseLights) => {
      const light = new THREE.PointLight(color, base, reach, 2);
      light.position.set(x, y, z);
      this.group.add(light);
      list.push({ light, base });
    };
    lamp(0xffa765, 2.6, 8, 0, 1.75, -4.4);
    lamp(0x8ea4cc, 0.8, 3.2, -1.4, 1.75, -0.75, this.rims);
    lamp(0x8ea4cc, 0.8, 3.2, 1.4, 1.75, -0.75, this.rims);
  }

  /** `house` is the electric light in the car, `outside` is what comes in through the windows. */
  setLight(house: number, outside: THREE.Color, outsidePower: number) {
    this.glow.emissiveIntensity = 1.5 * house;
    for (const { light, base } of this.houseLights) light.intensity = base * house;
    for (const { light, base } of this.rims) {
      light.color.copy(outside);
      light.intensity = base * outsidePower;
    }
  }
}

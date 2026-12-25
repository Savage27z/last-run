import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Collects static geometry per material and merges it, so a whole carriage costs a handful of draw calls. */
export class Builder {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const plain = geometry.index ? geometry.toNonIndexed() : geometry;
    plain.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    for (const name of Object.keys(plain.attributes)) if (!['position', 'normal', 'uv'].includes(name)) plain.deleteAttribute(name);
    const list = this.parts.get(material) ?? [];
    list.push(plain);
    this.parts.set(material, list);
    return this;
  }

  box(material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) {
    return this.add(material, metreBox(w, h, d), x, y, z);
  }

  build({ cast = false, receive = true } = {}) {
    const group = new THREE.Group();
    for (const [material, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      group.add(mesh);
    }
    return group;
  }
}

/** A box with UVs in metres and the grain running along its longest side. */
export function metreBox(w: number, h: number, d: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position!;
  const n = g.attributes.normal!;
  const uv = g.attributes.uv!;
  const shift = Math.random() * 3;
  for (let i = 0; i < p.count; i++) {
    const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
    let [u, v, lu, lv] = Math.abs(n.getX(i)) > 0.5 ? [pz, py, d, h] : Math.abs(n.getY(i)) > 0.5 ? [px, pz, w, d] : [px, py, w, h];
    if (lu > lv) [u, v] = [v, u];
    uv.setXY(i, u + shift, v + shift * 1.7);
  }
  return g;
}

/** A box with softened edges, also mapped in metres. */
export function softBox(w: number, h: number, d: number, r: number, seg = 3) {
  const shape = new THREE.Shape();
  const x = w / 2 - r;
  const y = d / 2 - r;
  shape.moveTo(-x, -d / 2).lineTo(x, -d / 2).quadraticCurveTo(w / 2, -d / 2, w / 2, -y).lineTo(w / 2, y).quadraticCurveTo(w / 2, d / 2, x, d / 2)
    .lineTo(-x, d / 2).quadraticCurveTo(-w / 2, d / 2, -w / 2, y).lineTo(-w / 2, -y).quadraticCurveTo(-w / 2, -d / 2, -x, -d / 2);
  const bevel = Math.min(r, h / 2) * 0.6;
  const g = new THREE.ExtrudeGeometry(shape, { depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: seg, curveSegments: 6 });
  g.rotateX(-Math.PI / 2).translate(0, -h / 2 + bevel, 0);
  return g;
}

export function lathe(points: [number, number][], segments = 48) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

/** Hanging cloth: a sheet with vertical folds that tighten towards the top. */
export function curtain(width: number, height: number, folds: number, gather = 0.7) {
  const g = new THREE.PlaneGeometry(width, height, folds * 10, 14);
  const p = g.attributes.position!;
  const uv = g.attributes.uv!;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / width + 0.5;
    const v = p.getY(i) / height + 0.5;
    const tie = 1 - gather * Math.exp(-(((v - 0.36) / 0.13) ** 2)) * 0.62;
    const phase = u * folds * Math.PI * 2;
    p.setX(i, (u - 0.5) * width * tie);
    p.setZ(i, Math.sin(phase) * 0.028 * (0.6 + tie * 0.6) + Math.sin(phase * 0.5 + v * 3) * 0.012);
    uv.setXY(i, u * width * 1.6, v * height);
  }
  g.computeVertexNormals();
  return g;
}

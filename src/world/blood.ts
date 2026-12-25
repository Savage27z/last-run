import * as THREE from 'three';
import { HALF, TABLE_HALF, TABLE_TOP } from './car';

const SEAT_DISTANCE = TABLE_HALF + 0.28;
type Place = 'south' | 'west' | 'north' | 'east';
const PLACES: Record<Place, { x: number; z: number }> = { south: { x: 0, z: 1 }, west: { x: -1, z: 0 }, north: { x: 0, z: -1 }, east: { x: 1, z: 0 } };

const INK = '#4a0806';

/** One splatter: a burst in the middle, a fan of droplets thrown along `spread`, some runs under it. */
function splatter(seed: number, spread: number, drops: number) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  c.fillStyle = INK;
  const cx = size * 0.5;
  const cy = size * 0.52;
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.pow(rnd(), 1.8) * size * 0.16;
    const rx = size * (0.03 + rnd() * 0.07);
    c.globalAlpha = 0.55 + rnd() * 0.4;
    c.beginPath();
    c.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r * spread, rx, rx * (0.6 + rnd() * 0.7), rnd() * 3, 0, Math.PI * 2);
    c.fill();
  }
  for (let i = 0; i < drops; i++) {
    const a = rnd() * Math.PI * 2;
    const reach = Math.pow(rnd(), 0.7) * size * 0.46;
    const x = cx + Math.cos(a) * reach;
    const y = cy + Math.sin(a) * reach * spread;
    const rx = (1 - reach / (size * 0.5)) * size * 0.014 * (0.4 + rnd() * 1.6) + 0.8;
    c.globalAlpha = 0.45 + rnd() * 0.5;
    c.beginPath();
    c.ellipse(x, y, rx * (1 + rnd()), rx, Math.atan2(y - cy, x - cx), 0, Math.PI * 2);
    c.fill();
    if (rnd() < 0.14) {
      c.globalAlpha = 0.5;
      c.lineWidth = rx * 0.55;
      c.strokeStyle = INK;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (rnd() - 0.5) * 5, y + rx * (3 + rnd() * 9));
      c.stroke();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** What the shot leaves: on the table in front of the seat, on the chair, on the glass behind it. */
export class Blood {
  readonly group = new THREE.Group();
  private maps = [splatter(11, 0.9, 220), splatter(29, 1.25, 300), splatter(47, 0.75, 160)];

  constructor() {
    this.group.visible = false;
  }

  show(place: Place) {
    this.clear();
    const at = PLACES[place];
    const seat = { x: at.x * SEAT_DISTANCE, z: at.z * SEAT_DISTANCE };
    const face = (map: THREE.Texture, w: number, h: number, position: [number, number, number], rotation: [number, number, number]) => {
      const material = new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.28, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
      mesh.position.set(...position);
      mesh.rotation.set(...rotation);
      mesh.renderOrder = 2;
      this.group.add(mesh);
    };
    const towards = Math.atan2(-at.x, -at.z);
    face(this.maps[0]!, 0.64, 0.5, [seat.x * 0.5, TABLE_TOP + 0.0015, seat.z * 0.5], [-Math.PI / 2, 0, towards]);
    face(this.maps[2]!, 0.3, 0.26, [seat.x * 0.72, TABLE_TOP + 0.0015, seat.z * 0.72], [-Math.PI / 2, 0, towards + 0.6]);
    face(this.maps[1]!, 0.42, 0.42, [seat.x * 1.06, 1.04, seat.z * 1.06], [0, towards, 0.12]);
    if (at.x !== 0) {
      const side = Math.sign(at.x);
      face(this.maps[1]!, 0.95, 0.68, [side * (HALF + 0.012), 1.36, seat.z - 0.1], [0, -side * (Math.PI / 2), 0.06]);
    } else {
      face(this.maps[1]!, 0.44, 0.36, [seat.x + 0.1, 1.12, seat.z * 0.96], [0, towards, -0.1]);
    }
    this.group.visible = true;
  }

  clear() {
    for (const mesh of [...this.group.children]) {
      this.group.remove(mesh);
      (mesh as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>).geometry.dispose();
    }
    this.group.visible = false;
  }
}

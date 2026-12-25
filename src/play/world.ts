import * as THREE from 'three';
import { Character, type Role } from '../cast/character';
import type { Assets } from '../engine/assets';
import type { Clock } from '../engine/clock';
import { damp } from '../engine/math';
import type { Stage } from '../engine/stage';
import { Car, FRONT, HALF, makeMaterials, REAR, TABLE_HALF } from '../world/car';
import { Blood } from '../world/blood';
import { Exterior } from '../world/exterior';
import { Lamp } from '../world/lamp';
import { Revolver } from '../world/revolver';
import { Sway } from '../world/sway';
import { Tableware } from '../world/tableware';
import { GunRig } from './gunrig';

export const SEAT_DISTANCE = TABLE_HALF + 0.28;
export const MODELS = [
  ...['gambler', 'widow', 'kid', 'player', 'm_neutral', 'm_nervous', 'f_neutral'].map((n) => `characters/${n}`),
  ...['revolver', 'GreenChair_01', 'wine_bottles_01', 'vintage_pocket_watch', 'brass_candleholders', 'vintage_suitcase', 'cigarette_case'].map((n) => `props/${n}`),
];

/** Compass places round the table, clockwise from the player. */
export const PLACES = {
  south: { x: 0, z: 1, turn: Math.PI },
  west: { x: -1, z: 0, turn: Math.PI / 2 },
  north: { x: 0, z: -1, turn: 0 },
  east: { x: 1, z: 0, turn: -Math.PI / 2 },
} as const;
export type Place = keyof typeof PLACES;

const NIGHT = new THREE.Color(0x93a6cc);
const WINTER = new THREE.Color(0xb4cde8);
const STATION = new THREE.Color(0xffa860);
const WARM = new THREE.Color(0xffd2a2);
const PALE = new THREE.Color(0xe9dcc8);

/** Everything in the carriage, and the slow change from a warm night to the last stop. */
export class World {
  readonly sway = new Sway();
  readonly car: Car;
  readonly lamp: Lamp;
  readonly exterior: Exterior;
  readonly table: Tableware;
  readonly revolver: Revolver;
  readonly gun: GunRig;
  readonly cast: Record<Role, Character>;
  readonly chairs = new Map<Place, THREE.Object3D>();
  readonly rounds = new THREE.Group();
  readonly blood = new Blood();
  /** 0 when the ride begins, close to 1 near the last stop. */
  journey = 0;
  private journeyNow = 0;
  /** Lamp power: 1 lit, 0 out. */
  power = 1;
  private stationGlow = 0;
  private outside = new THREE.Color();
  dark = 0;

  constructor(assets: Assets, readonly stage: Stage, clock: Clock) {
    const scene = stage.scene;
    const materials = makeMaterials(assets);
    this.car = new Car(assets, materials);
    this.lamp = new Lamp(materials, stage.shadowSize);
    this.exterior = new Exterior(HALF, REAR, FRONT);
    this.table = new Tableware(assets, materials);
    this.revolver = new Revolver(assets, materials);
    this.gun = new GunRig(this.revolver, clock);
    scene.add(this.car.group, this.lamp.group, this.exterior.group, this.table.group, this.revolver.group, this.rounds, this.blood.group);
    this.bounce = new THREE.PointLight(0xff9a5c, 0.5, 2.4, 2);
    this.bounce.position.set(0, 0.98, 0);
    scene.add(this.bounce);

    this.haze = new THREE.HemisphereLight(0xffc795, 0x3a2014, 0.35);
    scene.add(this.haze);

    const cast = {} as Record<Role, Character>;
    for (const role of ['player', 'gambler', 'widow', 'kid'] as const) {
      cast[role] = new Character(assets, role);
      cast[role].group.visible = false;
      scene.add(cast[role].group);
    }
    this.cast = cast;

    const chair = assets.model('props/GreenChair_01').scene;
    for (const [name, place] of Object.entries(PLACES) as [Place, (typeof PLACES)[Place]][]) {
      const copy = chair.clone();
      const d = SEAT_DISTANCE + 0.02;
      copy.position.set(place.x * d, 0, place.z * d);
      copy.rotation.y = place.turn;
      copy.traverse((node) => {
        if (node instanceof THREE.Mesh) node.castShadow = node.receiveShadow = true;
      });
      scene.add(copy);
      this.chairs.set(name, copy);
    }
    for (let i = 0; i < 3; i++) {
      this.rounds.add(this.revolver.round.clone());
    }
  }
  private bounce: THREE.PointLight;
  private haze: THREE.HemisphereLight;

  /** Rounds standing in the middle of the table, for the lobby. */
  standRounds(count: number) {
    this.rounds.visible = true;
    this.rounds.children.forEach((round, i) => {
      round.visible = i < count;
      round.scale.setScalar(1);
      round.position.set(0.16 + i * 0.03, 0.765, 0.1 + (i % 2) * 0.026);
      round.rotation.set(0, i * 2, Math.PI / 2);
    });
  }

  seat(role: Role, place: Place) {
    const { x, z, turn } = PLACES[place];
    const c = this.cast[role];
    c.sit(x * SEAT_DISTANCE, z * SEAT_DISTANCE, turn);
    c.group.visible = true;
  }

  clearSeats() {
    for (const c of Object.values(this.cast)) c.group.visible = false;
    for (const [name, chair] of this.chairs) {
      const d = SEAT_DISTANCE + 0.02;
      chair.position.set(PLACES[name].x * d, 0, PLACES[name].z * d);
      chair.rotation.y = PLACES[name].turn;
    }
  }

  passStation() {
    this.exterior.passStation();
  }

  glowFromStation(on: boolean) {
    this.stationGlow = on ? 1 : 0;
  }

  update(dt: number) {
    this.sway.update(dt);
    this.exterior.update(dt);
    this.journeyNow = damp(this.journeyNow, this.journey, 0.35, dt);
    const j = this.journeyNow;
    this.exterior.cold = j;
    this.car.frost.value = j * 0.62;
    this.lamp.update(dt, this.sway, this.power);
    this.table.update(dt, this.sway, this.power);
    this.lamp.light.color.lerpColors(WARM, PALE, j);

    const flicker = this.stationGlow * (0.35 + 0.65 * Math.max(0, Math.sin((this.exterior.travel / 9) * Math.PI * 2)) ** 3);
    this.outside.lerpColors(NIGHT, WINTER, j).lerp(STATION, Math.min(1, this.stationGlow));
    this.car.setLight(this.power * (1 - j * 0.45), this.outside, (1 - this.dark) * (1 + j * 0.9 + flicker * 7));
    this.haze.intensity = 0.35 * this.power * (1 - j * 0.3);
    this.bounce.intensity = 0.5 * this.power * (1 - j * 0.35);
    this.stage.scene.environmentIntensity = (0.05 + 0.2 * this.power * (1 - j * 0.4)) * (1 - this.dark * 0.6);
    this.stage.cold = j;

    this.gun.update();
    this.revolver.update(dt);
    for (const c of Object.values(this.cast)) if (c.group.visible) c.update(dt, this.sway);
  }
}

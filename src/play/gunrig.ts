import * as THREE from 'three';
import type { Clock } from '../engine/clock';
import { blendPose, ease, newPose, poseFrom, type Ease, type Pose } from '../engine/math';
import type { Character } from '../cast/character';
import { TABLE_TOP } from '../world/car';
import { LYING, MUZZLE, restingPose, type Revolver } from '../world/revolver';

const V = THREE.Vector3;
type Source = () => Pose;

/** Where the revolver is, and how it gets from one place to the next. */
export class GunRig {
  readonly pose = newPose();
  private source: Source = () => this.pose;
  private from = newPose();
  private blend = 1;

  constructor(private revolver: Revolver, private clock: Clock) {}

  set(source: Source) {
    this.source = source;
    this.blend = 1;
    this.update();
  }

  /** Eases from wherever it is now into a pose that may itself be moving. */
  move(source: Source, seconds: number, curve: Ease = ease.inOut) {
    this.from = { position: this.pose.position.clone(), quaternion: this.pose.quaternion.clone() };
    this.source = source;
    this.blend = 0;
    return this.clock.tween(seconds, (k) => (this.blend = k), curve);
  }

  /** Slides across the table to another seat, turning as it goes. */
  async slide(to: Character, seconds: number) {
    const start = this.pose.position.clone();
    const end = restAt(to);
    const yaw = (q: THREE.Quaternion) => {
      const f = new V(1, 0, 0).applyQuaternion(q);
      return Math.atan2(-f.z, f.x);
    };
    const a = yaw(this.pose.quaternion);
    let turn = yaw(end.quaternion) - a;
    turn = ((turn + Math.PI) % (Math.PI * 2)) - Math.PI - Math.PI * 2;
    const flat = this.pose.quaternion.clone();
    const live = newPose();
    this.source = () => live;
    this.blend = 1;
    live.position.copy(start);
    live.quaternion.copy(flat);
    await this.clock.tween(seconds, (k) => {
      const middle = 4 * k * (1 - k);
      live.position.lerpVectors(start, end.position, k).multiplyScalar(1 - middle * 0.12);
      live.position.y = TABLE_TOP + LYING;
      live.quaternion.setFromAxisAngle(new V(0, 1, 0), turn * k).multiply(flat);
    }, ease.slide);
    this.set(() => end);
  }

  update() {
    const goal = this.source();
    if (this.blend >= 1) {
      this.pose.position.copy(goal.position);
      this.pose.quaternion.copy(goal.quaternion);
    } else {
      blendPose(this.from, goal, this.blend, this.pose);
    }
    this.revolver.group.position.copy(this.pose.position);
    this.revolver.group.quaternion.copy(this.pose.quaternion);
  }
}

/** On show in the middle of the table, before anyone has touched it. */
export function onDisplay(): Pose {
  const forward = new V(-0.8, 0, -0.6);
  return poseFrom(new V(0.03, TABLE_TOP + LYING, 0.12), forward, new V(0, 1, 0).cross(forward));
}

export function restAt(character: Character): Pose {
  const pose = character.toWorld(restingPose());
  pose.position.y = TABLE_TOP + LYING;
  return pose;
}

/** In front of the chest, barrel across the body, cylinder open to the left hand. */
export function heldBy(character: Character): Source {
  const local = poseFrom(new V(-0.03, 1.0, 0.43), new V(0.86, 0.3, 0.36), new V(-0.2, 1, -0.1));
  const out = newPose();
  return () => character.toWorld(local, out);
}

/** Low and close, muzzle to the floor, the open cylinder facing its owner so the rounds can go in. */
export function openedBy(character: Character): Source {
  const local = poseFrom(new V(-0.01, 1.0, 0.4), new V(0.2, -0.66, 0.72), new V(-0.12, 0.72, 0.68));
  const out = newPose();
  return () => character.toWorld(local, out);
}

/** The middle of the pinch, in the left hand's own space. */
const PINCH_AT = new V(0.106, 0.05, -0.018);

const FROM_TABLE = poseFrom(new V(), new V(-0.3, -0.62, 0.72), new V(-0.35, -0.7, -0.6)).quaternion;
const INTO_GUN = poseFrom(new V(), new V(-0.25, -0.42, 0.87), new V(-0.88, -0.3, -0.2)).quaternion;

/** The left hand holding a cartridge by its rim. `k` turns the wrist from reaching for the table to feeding the cylinder. */
export function pinching(character: Character, round: Pose, k: number): Pose {
  const local = { position: new V(), quaternion: FROM_TABLE.clone().slerp(INTO_GUN, k) };
  const { quaternion } = character.toWorld(local);
  const at = new V(0.003, 0, 0).applyQuaternion(round.quaternion).add(round.position);
  return { position: at.sub(PINCH_AT.clone().applyQuaternion(quaternion)), quaternion };
}

/** Rounds laid out by the left hand of whoever goes first, tips away from them. */
export function roundAt(character: Character, i: number): Pose {
  const forward = new V(0.12 - i * 0.16, 0, 1);
  const pose = character.toWorld(poseFrom(new V(0.15 + i * 0.026, 0, 0.48 - (i % 2) * 0.012), forward, new V(0, 1, 0)));
  pose.position.y = TABLE_TOP + 0.0053;
  return pose;
}

/** At the right temple, a little ahead of it. Follows the head. */
export function raisedBy(character: Character): Source {
  const forward = new V(0.93, 0.06, -0.33).normalize();
  const local = poseFrom(new V(), forward, new V(0, 1, 0.12));
  const temple = new V();
  const out = newPose();
  return () => {
    character.toWorld(local, out);
    character.temple(temple);
    const reach = new V(1, 0, 0).applyQuaternion(out.quaternion);
    out.position.copy(temple).addScaledVector(reach, -(MUZZLE + 0.014));
    return out;
  };
}

/** The left hand against the side of the cylinder, `k` running from the start to the end of the brush. */
export function brushing(gun: Pose, k: number): Pose {
  const inGun = new V(0.03, -0.1 + k * 0.07, -0.088 + Math.sin(k * Math.PI) * 0.012);
  const fingers = new V(-0.35, 0.82, 0.3);
  const palm = new V(0.05, -0.2, 1);
  const frame = poseFrom(new V(), fingers, palm);
  return { position: inGun.applyQuaternion(gun.quaternion).add(gun.position), quaternion: gun.quaternion.clone().multiply(frame.quaternion) };
}

/** The player's own view of it: from the right, muzzle turned in towards the temple. */
export function raisedInView(eye: THREE.Vector3): Source {
  const forward = new V(-0.62, 0.05, 0.78).normalize();
  const local = poseFrom(new V(), forward, new V(0.03, 1, 0));
  const muzzle = new V(0.128, -0.03, -0.115);
  const out = newPose();
  return () => {
    out.position.copy(eye).add(muzzle).addScaledVector(forward, -MUZZLE);
    out.quaternion.copy(local.quaternion);
    return out;
  };
}

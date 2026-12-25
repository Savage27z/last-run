import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Assets } from '../engine/assets';
import { clamp, damp, dampVec, newPose, poseFrom, wobble, type Pose } from '../engine/math';
import type { Sway } from '../world/sway';
import { Face } from './face';
import { makeArm, setWorldQuaternion, solveArm, type Arm } from './ik';
import { dressSkin } from './skin';

const V = THREE.Vector3;
const Q = THREE.Quaternion;
type Side = 'L' | 'R';

export type Role = 'gambler' | 'widow' | 'kid' | 'player';
const IDLE: Record<Role, string> = { gambler: 'm_neutral', widow: 'f_neutral', kid: 'm_nervous', player: 'm_neutral' };

/** The right hand in the revolver's space, when it holds the grip. */
const GRIP_POSITION = new V(-0.128, -0.036, 0.024);
const GRIP_ROTATION = poseFrom(new V(), new V(0.955, -0.29, -0.05), new V(0, 0, -1)).quaternion;

/** Finger curl in radians: knuckle, middle, tip, for thumb to little finger. */
const HOLD = [[0.35, 0.25, 0.35], [0.38, 0.62, 0.35], [1.05, 1.35, 0.75], [1.15, 1.35, 0.8], [1.2, 1.3, 0.8]];
const OPEN = [[0.1, 0.1, 0.1], [0.18, 0.22, 0.15], [0.2, 0.26, 0.18], [0.24, 0.3, 0.2], [0.28, 0.32, 0.22]];
const BRUSH = [[0.05, 0.05, 0.05], [0.12, 0.18, 0.12], [0.16, 0.2, 0.14], [0.3, 0.4, 0.2], [0.45, 0.5, 0.3]];

const PINCH = [[0.42, 0.3, 0.32], [0.62, 0.72, 0.3], [0.78, 0.86, 0.42], [0.95, 1.05, 0.6], [1.05, 1.15, 0.7]];

/** Forearm skin hidden inside the player's sleeves pokes through when the wrist bends, so it goes. */
function trimCuffs(mesh: THREE.SkinnedMesh) {
  const { position, uv } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
  const index = mesh.geometry.index!;
  const skin = (i: number) => Math.abs(uv!.getX(i) - 0.5) > 0.25 && uv!.getY(i) > 0.82;
  const cuff = (i: number) => {
    const u = Math.abs(uv!.getX(i) - 0.5);
    const v = uv!.getY(i);
    return u > 0.13 && u < 0.23 && v > 0.12 && v < 0.62;
  };
  const at = new V();
  const depth: number[] = [];
  let opening = -Infinity;
  const hands = ['L', 'R'].map((s) => mesh.skeleton.boneInverses[mesh.skeleton.bones.findIndex((b) => b.name === `Bip01_${s}_Hand`)]!);
  for (let i = 0; i < position!.count; i++) {
    const [l, r] = hands.map((h) => at.fromBufferAttribute(position!, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(h).clone());
    const near = l!.length() < r!.length() ? l! : r!;
    depth.push(near.length() < 25 ? near.x : -999);
    if (!skin(i) && !cuff(i) && near.length() < 14) opening = Math.max(opening, near.x);
  }
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (corners.every(skin) && corners.every((c) => depth[c]! > -900) && corners.some((c) => depth[c]! < opening - 1)) continue;
    kept.push(...corners);
  }
  mesh.geometry.setIndex(kept);
}

/** One seated person: idle motion, leaning, gaze, both arms, fingers and face. */
export class Character {
  readonly group = new THREE.Group();
  readonly face: Face;
  readonly sweat = { value: 0 };
  /** What the head and eyes are drawn to, in world space. Null lets the idle motion have the head. */
  gaze: THREE.Vector3 | null = null;
  gazeStrength = 1;
  /** Forward lean in radians. */
  lean = 0;
  tremble = 0;
  /** Breaths per minute. */
  breathing = 15;
  breath = 0;
  /** World pose of the revolver this person's right hand is reaching for or holding. */
  gun: Pose | null = null;
  gunWeight = 0;
  grip = 0;
  triggerPull = 0;
  /** World-space target for the left hand. */
  left: Pose | null = null;
  leftWeight = 0;
  brush = 0;
  /** Thumb and first two fingers of the left hand closing on a cartridge. */
  pinch = 0;
  headDip = 0;

  private mixer: THREE.AnimationMixer;
  private bones: Record<string, THREE.Object3D> = {};
  private arms: Record<Side, Arm>;
  private fingers: { bone: THREE.Object3D; base: THREE.Quaternion; side: Side; finger: number; joint: number }[] = [];
  private headRest = new Q();
  private neckRest = new Q();
  private eyeRest: Record<string, THREE.Quaternion> = {};
  private look = new THREE.Vector2();
  private leanNow = 0;
  private dipNow = 0;
  private seat = new Q();
  private seed = Math.random() * 100;
  private saccade = new V();
  private nextSaccade = 0;
  private phase = Math.random() * 6;
  private head = new V();

  constructor(assets: Assets, readonly role: Role) {
    const body = SkeletonUtils.clone(assets.model(`characters/${role}`).scene) as THREE.Group;
    this.group.add(body);
    body.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    body.traverse((node) => {
      if (node.name.startsWith('Bip01_')) this.bones[node.name.slice(6)] = node;
      if (!(node instanceof THREE.Mesh)) return;
      node.frustumCulled = false;
      node.castShadow = true;
      node.receiveShadow = true;
      const material = (node.material = (node.material as THREE.MeshStandardMaterial).clone());
      material.side = THREE.FrontSide;
      if (material.name === 'head') dressSkin(material, this.sweat);
      if (material.name === 'opacity') {
        material.side = THREE.DoubleSide;
        material.alphaTest = 0.35;
        material.transparent = false;
        material.alphaToCoverage = true;
      }
      if (material.name === 'body') material.envMapIntensity = 0.5;
      if (role === 'player' && material.name !== 'body') node.visible = false;
      if (role === 'player' && material.name === 'body' && node instanceof THREE.SkinnedMesh) trimCuffs(node);
      meshes.push(node);
    });
    this.face = new Face(role === 'player' ? [] : meshes);

    for (const [name, bone] of Object.entries(this.bones)) {
      const match = /^([LR])_Finger(\d)(\d)?$/.exec(name);
      if (match) this.fingers.push({ bone, base: bone.quaternion.clone(), side: match[1] as Side, finger: Number(match[2]), joint: Number(match[3] ?? 0) });
    }
    const arm = (s: Side) => makeArm(this.bone(`${s}_UpperArm`), this.bone(`${s}_Forearm`), this.bone(`${s}_Hand`));
    this.arms = { L: arm('L'), R: arm('R') };
    this.bone('Head').getWorldQuaternion(this.headRest);
    this.bone('Neck').getWorldQuaternion(this.neckRest);
    for (const e of ['LEye', 'REye']) this.eyeRest[e] = this.bone(e).getWorldQuaternion(new Q());

    this.mixer = new THREE.AnimationMixer(body);
    const clip = assets.model(`characters/${IDLE[role]}`).animations[0]!.clone();
    clip.tracks = clip.tracks.filter((track) => track.name.endsWith('.quaternion') || track.name === 'Bip01.position' || track.name === 'Bip01_Pelvis.position');
    const action = this.mixer.clipAction(clip);
    action.time = role === 'player' ? 0 : Math.random() * 6;
    action.timeScale = role === 'player' ? 0.35 : 0.85;
    action.play();
  }

  bone(name: string) {
    const found = this.bones[name];
    if (!found) throw new Error(`Rocketbox bone ${name} missing on ${this.role}`);
    return found;
  }

  sit(x: number, z: number, turn: number) {
    this.group.position.set(x, 0, z);
    this.group.rotation.y = turn;
    this.group.updateMatrixWorld(true);
    this.seat.copy(this.group.quaternion);
  }

  /** Turns a seat-local pose (facing +Z, right hand at -X) into world space. */
  toWorld(pose: Pose, out = newPose()): Pose {
    out.position.copy(pose.position).applyQuaternion(this.seat).add(this.group.position);
    out.quaternion.copy(this.seat).multiply(pose.quaternion);
    return out;
  }

  get headPosition() {
    return this.head;
  }

  update(dt: number, sway: Sway) {
    const t = sway.time;
    this.mixer.update(dt);
    this.group.updateMatrixWorld(true);

    const idle = { L: newPose(), R: newPose() };
    for (const s of ['L', 'R'] as const) {
      this.arms[s].hand.getWorldPosition(idle[s].position);
      this.arms[s].hand.getWorldQuaternion(idle[s].quaternion);
    }

    // Spine: lean, breath, and riding the motion of the carriage.
    this.leanNow = damp(this.leanNow, this.lean, 2.2, dt);
    this.phase += (dt * this.breathing * Math.PI * 2) / 60;
    this.breath = Math.sin(this.phase);
    const depth = 0.006 + clamp(this.breathing - 14, 0, 20) * 0.0011;
    const spine = [this.bone('Spine'), this.bone('Spine1'), this.bone('Spine2')];
    spine[0]!.rotateZ(this.leanNow * 0.5 + sway.az * 0.02);
    spine[1]!.rotateZ(this.leanNow * 0.32 - this.breath * depth);
    spine[2]!.rotateZ(this.leanNow * 0.18 - this.breath * depth * 1.4);
    const across = this.group.rotation.y === 0 ? sway.ax : Math.abs(Math.sin(this.group.rotation.y)) > 0.5 ? sway.az : -sway.ax;
    spine[0]!.rotateY(across * 0.022 + wobble(t * 0.5, this.seed) * 0.008);
    for (const s of ['L', 'R']) this.bone(`${s}_Clavicle`).rotateY((s === 'L' ? 1 : -1) * (this.breath * depth * 1.6 + this.face.stress * 0.05));
    this.group.updateMatrixWorld(true);

    this.aimHead(dt, t);

    // Arms.
    const shake = this.tremble * 0.0035;
    const tremor = new V(Math.sin(t * 57 + this.seed), Math.sin(t * 63 + this.seed * 2), Math.sin(t * 49 + this.seed * 3)).multiplyScalar(shake);
    const right = idle.R;
    if (this.gun && this.gunWeight > 0) {
      const hand = this.handOn(this.gun);
      const w = this.gunWeight;
      right.position.lerp(hand.position, w);
      right.position.y += Math.sin(w * Math.PI) * 0.045;
      right.quaternion.slerp(hand.quaternion, w);
    }
    right.position.add(tremor);
    const left = idle.L;
    if (this.left && this.leftWeight > 0) {
      left.position.lerp(this.left.position, this.leftWeight);
      left.position.y += Math.sin(this.leftWeight * Math.PI) * 0.04;
      left.quaternion.slerp(this.left.quaternion, this.leftWeight);
    }
    left.position.addScaledVector(tremor, 0.8);
    solveArm(this.arms.R, right.position, right.quaternion, new V(-0.75, -0.8, -0.25).applyQuaternion(this.seat));
    solveArm(this.arms.L, left.position, left.quaternion, new V(0.75, -0.8, -0.25).applyQuaternion(this.seat));
    this.poseFingers(t);
    this.face.update(dt);
  }

  /** Where the right hand must be for the revolver to sit in it. */
  handOn(gun: Pose): Pose {
    return {
      position: GRIP_POSITION.clone().applyQuaternion(gun.quaternion).add(gun.position),
      quaternion: gun.quaternion.clone().multiply(GRIP_ROTATION),
    };
  }

  private poseFingers(t: number) {
    const turn = new Q();
    const axis = new V(0, 0, 1);
    for (const { bone, base, side, finger, joint } of this.fingers) {
      const w = side === 'R' ? this.grip : Math.max(this.brush, this.pinch);
      if (w <= 0.001) continue;
      const open = OPEN[finger]![joint]!;
      let curl = (side === 'R' ? HOLD : this.pinch > this.brush ? PINCH : BRUSH)[finger]![joint]!;
      if (side === 'R' && finger === 1) curl += this.triggerPull * [0.05, 0.3, 0.15][joint]!;
      const angle = open + (curl - open) * w + Math.sin(t * 53 + finger) * this.tremble * 0.012;
      const goal = base.clone().multiply(turn.setFromAxisAngle(axis, angle));
      bone.quaternion.slerp(goal, Math.min(1, w * 3));
    }
  }

  private aimHead(dt: number, t: number) {
    const headBone = this.bone('Head');
    headBone.getWorldPosition(this.head);
    this.head.y += 0.075;
    const inverse = this.seat.clone().invert();
    let yaw = wobble(t * 0.22, this.seed) * 0.25;
    let pitch = -0.08;
    if (this.gaze) {
      const to = this.gaze.clone().sub(this.head).applyQuaternion(inverse);
      yaw = Math.atan2(to.x, to.z);
      pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    }
    this.dipNow = damp(this.dipNow, this.headDip, 3, dt);
    const headYaw = clamp(yaw * (0.82 + 0.1 * this.gazeStrength), -1.1, 1.1);
    const headPitch = clamp(pitch * 0.75, -0.5, 0.4) - this.dipNow;
    this.look.x = damp(this.look.x, headYaw, 4.2, dt);
    this.look.y = damp(this.look.y, headPitch, 4.2, dt);

    const roll = wobble(t * 0.31, this.seed + 3) * 0.035;
    const turn = (k: number) => new Q().setFromEuler(new THREE.Euler(-this.look.y * k, this.look.x * k, roll * k, 'YXZ'));
    const breathLift = this.breath * 0.006;
    const neck = this.seat.clone().multiply(turn(0.45)).multiply(this.neckRest);
    const head = this.seat.clone().multiply(turn(1)).multiply(new Q().setFromAxisAngle(new V(1, 0, 0), breathLift - this.face.swallow * 0.045)).multiply(this.headRest);
    const neckBone = this.bone('Neck');
    setWorldQuaternion(neckBone, neckBone.getWorldQuaternion(new Q()).slerp(neck, 0.8));
    setWorldQuaternion(headBone, headBone.getWorldQuaternion(new Q()).slerp(head, 0.96));

    // Eyes lead the head and never sit perfectly still.
    this.nextSaccade -= dt;
    if (this.nextSaccade <= 0) {
      this.nextSaccade = 0.25 + Math.random() * (1.6 - this.face.stress);
      this.saccade.set(Math.random() - 0.5, Math.random() - 0.5, 0).multiplyScalar(0.05 + this.face.stress * 0.07);
    }
    const eyeYaw = clamp(yaw - this.look.x, -0.55, 0.55) + this.saccade.x;
    const eyePitch = clamp(pitch - this.look.y, -0.4, 0.35) + this.saccade.y;
    const headTurn = this.seat.clone().multiply(turn(1));
    for (const e of ['LEye', 'REye']) {
      const aim = new Q().setFromEuler(new THREE.Euler(-eyePitch, eyeYaw, 0, 'YXZ'));
      const goal = headTurn.clone().multiply(aim).multiply(this.eyeRest[e]!);
      const bone = this.bone(e);
      const now = bone.getWorldQuaternion(new Q());
      setWorldQuaternion(bone, now.slerp(goal, 1));
    }
    this.face.lidDrop = clamp(-eyePitch * 0.9, -0.1, 0.4);
  }

  /** Keeps a point near the right temple up to date, for raising the revolver to. */
  temple(out: THREE.Vector3) {
    return out.set(-0.088, 0.012, 0.035).applyQuaternion(this.seat).add(this.head);
  }

  drift(point: THREE.Vector3, rate: number, dt: number) {
    if (!this.gaze) this.gaze = point.clone();
    else dampVec(this.gaze, point, rate, dt);
  }
}

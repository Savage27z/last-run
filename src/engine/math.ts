import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';

export const { clamp, lerp, smoothstep } = MathUtils;
export const TAU = Math.PI * 2;

/** Frame-rate independent easing towards a target. */
export const damp = (from: number, to: number, rate: number, dt: number) => lerp(from, to, 1 - Math.exp(-rate * dt));
export const dampVec = (v: Vector3, to: Vector3, rate: number, dt: number) => v.lerp(to, 1 - Math.exp(-rate * dt));

export const ease = {
  linear: (t: number) => t,
  inOut: (t: number) => t * t * (3 - 2 * t),
  out: (t: number) => 1 - (1 - t) ** 3,
  in: (t: number) => t * t * t,
  slide: (t: number) => 1 - (1 - t) ** 2.2,
};
export type Ease = (t: number) => number;

/** Smooth, deterministic, layered noise in [-1, 1]. */
export const wobble = (t: number, seed = 0) =>
  0.55 * Math.sin(t * 1.0 + seed * 7.1) + 0.3 * Math.sin(t * 2.17 + seed * 3.3 + 1.3) + 0.15 * Math.sin(t * 4.31 + seed * 5.7 + 2.1);

export const rand = (min: number, max: number) => min + Math.random() * (max - min);

export interface Pose {
  position: Vector3;
  quaternion: Quaternion;
}

const m = new Matrix4();
const x = new Vector3();
const y = new Vector3();
const z = new Vector3();

/** A pose whose +X points along `forward` and whose +Y is as close to `up` as it can be. */
export function poseFrom(position: Vector3, forward: Vector3, up: Vector3): Pose {
  x.copy(forward).normalize();
  z.crossVectors(x, up).normalize();
  y.crossVectors(z, x);
  return { position: position.clone(), quaternion: new Quaternion().setFromRotationMatrix(m.makeBasis(x, y, z)) };
}

export const poseMatrix = (pose: Pose, out = new Matrix4()) => out.compose(pose.position, pose.quaternion, new Vector3(1, 1, 1));

export function blendPose(a: Pose, b: Pose, t: number, out: Pose): Pose {
  out.position.lerpVectors(a.position, b.position, t);
  out.quaternion.slerpQuaternions(a.quaternion, b.quaternion, t);
  return out;
}

export const newPose = (): Pose => ({ position: new Vector3(), quaternion: new Quaternion() });

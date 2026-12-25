import * as THREE from 'three';

const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const dir = new THREE.Vector3();
const bend = new THREE.Vector3();
const elbow = new THREE.Vector3();
const x = new THREE.Vector3();
const y = new THREE.Vector3();
const z = new THREE.Vector3();
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Quaternion();

export function setWorldQuaternion(bone: THREE.Object3D, world: THREE.Quaternion) {
  bone.parent!.getWorldQuaternion(p).invert();
  bone.quaternion.copy(p.multiply(world));
  bone.updateMatrixWorld(true);
}

export interface Arm {
  upper: THREE.Object3D;
  fore: THREE.Object3D;
  hand: THREE.Object3D;
  /** Twist between forearm and hand in the bind pose. */
  restTwist: number;
}

const twistOf = (rel: THREE.Quaternion) => {
  let t = 2 * Math.atan2(rel.x, rel.w);
  if (t > Math.PI) t -= Math.PI * 2;
  if (t < -Math.PI) t += Math.PI * 2;
  return t;
};

export function makeArm(upper: THREE.Object3D, fore: THREE.Object3D, hand: THREE.Object3D): Arm {
  return { upper, fore, hand, restTwist: twistOf(hand.quaternion.clone()) };
}

/** Two-bone IK for the Rocketbox arm: bones run along +X and the elbow folds about -Z. */
export function solveArm(arm: Arm, target: THREE.Vector3, hand: THREE.Quaternion, pole: THREE.Vector3) {
  arm.upper.getWorldPosition(a);
  arm.fore.getWorldPosition(b);
  arm.hand.getWorldPosition(c);
  const upperLength = a.distanceTo(b);
  const foreLength = b.distanceTo(c);
  dir.subVectors(target, a);
  const reach = Math.min(dir.length(), (upperLength + foreLength) * 0.999);
  dir.normalize();
  bend.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const cos = (upperLength ** 2 + reach ** 2 - foreLength ** 2) / (2 * upperLength * reach);
  const along = upperLength * THREE.MathUtils.clamp(cos, -1, 1);
  const out = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
  elbow.copy(a).addScaledVector(dir, along).addScaledVector(bend, out);
  const wrist = c.copy(a).addScaledVector(dir, reach);

  z.crossVectors(wrist.clone().sub(elbow), x.subVectors(elbow, a)).normalize();
  const orient = (bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) => {
    x.subVectors(to, from).normalize();
    y.crossVectors(z, x);
    q.setFromRotationMatrix(m.makeBasis(x, y, z));
    setWorldQuaternion(bone, q);
  };
  orient(arm.upper, a, elbow);
  orient(arm.fore, elbow, wrist);

  // Share the wrist's twist with the forearm, so the sleeve turns instead of pinching.
  const relative = arm.fore.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(hand);
  let twist = twistOf(relative) - arm.restTwist;
  if (twist > Math.PI) twist -= Math.PI * 2;
  if (twist < -Math.PI) twist += Math.PI * 2;
  arm.fore.quaternion.multiply(q.setFromAxisAngle(x.set(1, 0, 0), twist * 0.55));
  arm.fore.updateMatrixWorld(true);
  setWorldQuaternion(arm.hand, hand);
}

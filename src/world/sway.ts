import { damp, wobble } from '../engine/math';

/** The motion of the carriage. Lamp, glasses, camera and shoulders all read from here. */
export class Sway {
  time = 0;
  /** Sideways and lengthways acceleration in m/s². */
  ax = 0;
  az = 0;
  roll = 0;
  pitch = 0;
  bump = 0;
  intensity = 1;
  onJoint: (strength: number) => void = () => {};
  private lurchX = 0;
  private lurchZ = 0;
  private nextJoint = 1;
  private bumpSpeed = 0;

  lurch(x: number, z = 0) {
    this.lurchX += x;
    this.lurchZ += z;
  }

  update(dt: number) {
    this.time += dt;
    const t = this.time;
    this.lurchX = damp(this.lurchX, 0, 1.6, dt);
    this.lurchZ = damp(this.lurchZ, 0, 1.6, dt);
    this.ax = (wobble(t * 1.15, 1) * 0.42 + wobble(t * 3.1, 2) * 0.12) * this.intensity + this.lurchX;
    this.az = wobble(t * 0.7, 3) * 0.16 * this.intensity + this.lurchZ;
    this.roll = (wobble(t * 1.15, 1) * 0.0055 + wobble(t * 2.3, 5) * 0.002) * this.intensity + this.lurchX * 0.006;
    this.pitch = wobble(t * 0.9, 4) * 0.0022 * this.intensity + this.lurchZ * 0.004;
    if (t > this.nextJoint) {
      this.nextJoint = t + 1.12;
      this.bumpSpeed += 0.035 * this.intensity;
      this.onJoint(this.intensity);
    }
    // The spring is stiff, so it needs short steps to stay stable at low frame rates.
    const steps = Math.ceil(dt * 120);
    for (let i = 0; i < steps; i++) {
      this.bumpSpeed += ((-this.bump * 900 - this.bumpSpeed * 26) * dt) / steps;
      this.bump += (this.bumpSpeed * dt) / steps;
    }
  }
}

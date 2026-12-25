import * as THREE from 'three';
import { clamp, damp, wobble } from '../engine/math';
import { settings } from '../engine/settings';
import type { Stage } from '../engine/stage';
import type { Sway } from '../world/sway';

const EYE = new THREE.Vector3(0, 1.29, 0.77);
const FOV = 58;

type Shot = { from: THREE.Vector3; to: THREE.Vector3; fov: number; drift: number };

/** The player's eyes: mouse look with limits, gentle steering towards what matters, and set shots for menus. */
export class View {
  /** Where the eyes are, without the shake. The raised revolver is placed from here. */
  readonly eye = EYE.clone();
  leaning = false;
  raised = 0;
  fear = 0;
  private yaw = 0;
  private pitch = -0.14;
  private smooth = new THREE.Vector2(0, -0.14);
  private idle = 0;
  private hint: { point: THREE.Vector3; strength: number } | null = null;
  private shot: Shot | null = null;
  private shotTime = 0;
  private fov = FOV;
  private kick = 0;
  private lean = 0;
  private focus = 1.6;

  constructor(private stage: Stage) {}

  /** Relative mouse movement in pixels, used while the pointer is locked. */
  turn(dx: number, dy: number) {
    if (this.shot) return;
    const k = 0.0019 * settings.sensitivity * (this.fov / FOV) * (1 - this.raised * 0.45);
    this.yaw -= dx * k;
    this.pitch -= dy * k;
    if (Math.abs(dx) + Math.abs(dy) > 1) this.idle = 0;
    this.limit();
  }

  /** Cursor position from -1 to 1, used when the browser refuses to lock the pointer. */
  point(x: number, y: number) {
    if (this.shot) return;
    this.yaw = -x * 1.2;
    this.pitch = -0.2 - y * 0.75;
    this.idle = 0;
    this.limit();
  }

  private limit() {
    const side = 1.3 - this.raised * 0.75;
    this.yaw = clamp(this.yaw, -side, side);
    this.pitch = clamp(this.pitch, -1.05 + this.raised * 0.6, 0.5 - this.raised * 0.2);
  }

  /** Steers towards a point, but only while the player leaves the mouse alone. */
  suggest(point: THREE.Vector3 | null, strength = 1) {
    this.hint = point ? { point: point.clone(), strength } : null;
    if (point && strength >= 1) this.idle = Math.max(this.idle, 0.8);
  }

  cut(from: [number, number, number], to: [number, number, number], fov = 40, drift = 0.05) {
    this.shot = { from: new THREE.Vector3(...from), to: new THREE.Vector3(...to), fov, drift };
    this.shotTime = 0;
  }

  sitDown() {
    this.shot = null;
    this.yaw = 0;
    this.pitch = -0.14;
    this.smooth.set(0, -0.14);
    this.fov = FOV;
    this.hint = null;
  }

  flinch(amount: number) {
    this.kick = amount;
  }

  update(dt: number, sway: Sway, subjects: THREE.Vector3[]) {
    const camera = this.stage.camera;
    const t = sway.time;
    if (this.shot) {
      const s = this.shot;
      this.shotTime += dt;
      const a = Math.sin(this.shotTime * 0.13) * s.drift;
      camera.position.copy(s.from).add(new THREE.Vector3(a, Math.sin(this.shotTime * 0.09) * s.drift * 0.4 + sway.bump * 0.6, a * 0.4));
      camera.up.set(Math.sin(sway.roll * 0.8), 1, 0);
      camera.lookAt(s.to);
      this.stage.focusPoint.copy(s.to);
      this.setFov(s.fov);
      return;
    }

    this.idle += dt;
    if (this.hint) {
      const to = this.hint.point.clone().sub(this.eye);
      const wantYaw = Math.atan2(-to.x, -to.z);
      const wantPitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
      const pull = this.hint.strength * clamp((this.idle - 0.7) / 0.8, 0, 1) * 2.4;
      this.yaw = damp(this.yaw, wantYaw, pull, dt);
      this.pitch = damp(this.pitch, wantPitch, pull, dt);
    }
    this.limit();
    this.smooth.x = damp(this.smooth.x, this.yaw, 22, dt);
    this.smooth.y = damp(this.smooth.y, this.pitch, 22, dt);
    this.lean = damp(this.lean, this.leaning ? 1 : 0, 6, dt);
    this.kick = damp(this.kick, 0, 7, dt);

    const breath = Math.sin(t * (1.5 + this.fear * 2.4)) * (0.0022 + this.fear * 0.0035);
    const shake = this.fear * 0.0016;
    this.eye.copy(EYE);
    camera.position.copy(EYE).add(new THREE.Vector3(
      sway.ax * 0.011 - Math.sin(this.smooth.x) * 0.1 * this.lean,
      sway.bump * 0.8 + breath,
      sway.az * 0.01 - Math.cos(this.smooth.x) * 0.13 * this.lean,
    ));
    camera.up.set(0, 1, 0);
    camera.rotation.set(
      this.smooth.y + sway.pitch + breath * 0.6 + wobble(t * 9, 1) * shake + this.kick * 0.05,
      this.smooth.x + wobble(t * 8, 2) * shake,
      sway.roll * 1.6 + wobble(t * 0.4, 6) * 0.004,
      'YXZ',
    );
    this.fov = damp(this.fov, FOV - this.lean * 25 - this.raised * 5, 5, dt);
    this.setFov(this.fov);

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    let distance = 1.7;
    let best = 0.93;
    for (const point of subjects) {
      const to = point.clone().sub(camera.position);
      const d = to.length();
      const facing = to.dot(forward) / d;
      if (facing > best) {
        best = facing;
        distance = d;
      }
    }
    this.focus = damp(this.focus, distance, 5, dt);
    this.stage.focusPoint.copy(camera.position).addScaledVector(forward, this.focus);
  }

  private setFov(fov: number) {
    const camera = this.stage.camera;
    // Keep the table in frame on tall, narrow windows.
    const wide = camera.aspect < 1.5 ? 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * (1.5 / camera.aspect)) * (180 / Math.PI) : fov;
    const goal = Math.min(wide, 95);
    if (Math.abs(goal - camera.fov) < 0.01) return;
    camera.fov = goal;
    camera.updateProjectionMatrix();
  }
}

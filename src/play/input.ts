/** Mouse, keyboard and touch, with a fallback for pages where the pointer cannot be locked. */
export class Input {
  readonly touch = matchMedia('(pointer: coarse)').matches;
  held = false;
  leaning = false;
  active = false;
  locked = false;
  onTurn: (dx: number, dy: number) => void = () => {};
  onPoint: (x: number, y: number) => void = () => {};
  onPause: () => void = () => {};
  private pressed = false;
  private finger: { id: number; x: number; y: number; time: number; dragging: boolean } | null = null;
  private holdTimer = 0;

  constructor(private surface: HTMLElement) {
    this.surface.addEventListener('touchstart', (e) => this.down(e), { passive: false });
    this.surface.addEventListener('touchmove', (e) => this.move(e), { passive: false });
    for (const type of ['touchend', 'touchcancel'] as const) this.surface.addEventListener(type, (e) => this.up(e));
    addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (this.locked) this.onTurn(e.movementX, e.movementY);
      else this.onPoint((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    });
    addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (e.button === 0) this.press();
      if (e.button === 2) this.leaning = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.held = false;
      if (e.button === 2) this.leaning = false;
    });
    addEventListener('contextmenu', (e) => this.active && e.preventDefault());
    addEventListener('keydown', (e) => {
      if (!this.active || e.repeat) return;
      if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'Enter') {
        e.preventDefault();
        this.press();
      } else if (e.code === 'KeyF' || e.code === 'ShiftLeft') this.leaning = true;
      else if (e.code === 'Escape' || e.code === 'KeyP') this.onPause();
    });
    addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'Enter') this.held = false;
      if (e.code === 'KeyF' || e.code === 'ShiftLeft') this.leaning = false;
    });
    addEventListener('blur', () => {
      this.held = this.leaning = false;
      if (this.active) this.onPause();
    });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.surface;
      if (was && !this.locked && this.active) this.onPause();
    });
  }

  /** Dragging looks around; a tap clicks; keeping still presses and holds. */
  private down(e: TouchEvent) {
    e.preventDefault();
    if (!this.active) return;
    const t = e.changedTouches[0]!;
    this.finger = { id: t.identifier, x: t.clientX, y: t.clientY, time: performance.now(), dragging: false };
    clearTimeout(this.holdTimer);
    this.holdTimer = window.setTimeout(() => {
      if (this.finger && !this.finger.dragging) this.press();
    }, 260);
  }

  private move(e: TouchEvent) {
    e.preventDefault();
    const f = this.finger;
    if (!f) return;
    const t = [...e.changedTouches].find((touch) => touch.identifier === f.id);
    if (!t) return;
    const dx = t.clientX - f.x;
    const dy = t.clientY - f.y;
    const size = Math.min(innerWidth, innerHeight);
    if (!f.dragging && Math.hypot(dx, dy) > 8) {
      f.dragging = true;
      clearTimeout(this.holdTimer);
    }
    if (f.dragging) {
      this.onTurn(dx * (innerHeight / size) * 1.6, dy * (innerHeight / size) * 1.6);
    }
    f.x = t.clientX;
    f.y = t.clientY;
  }

  private up(e: TouchEvent) {
    const f = this.finger;
    if (!f || ![...e.changedTouches].some((touch) => touch.identifier === f.id)) return;
    clearTimeout(this.holdTimer);
    if (!f.dragging && performance.now() - f.time < 260) this.press();
    this.finger = null;
    this.held = false;
  }

  private press() {
    this.held = true;
    this.pressed = true;
  }

  /** True once for each press. */
  take() {
    const was = this.pressed;
    this.pressed = false;
    return was;
  }

  start() {
    this.active = true;
    this.pressed = this.held = false;
    if (this.touch) return;
    try {
      const asked = this.surface.requestPointerLock() as unknown as Promise<void> | undefined;
      asked?.catch(() => {});
    } catch {
      // Some embedded previews forbid it; cursor steering takes over.
    }
  }

  stop() {
    clearTimeout(this.holdTimer);
    this.finger = null;
    this.active = false;
    this.held = this.leaning = this.pressed = false;
    if (this.locked) document.exitPointerLock();
  }
}

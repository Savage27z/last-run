import { describe, expect, it } from 'vitest';
import { Cancelled, Clock } from '../src/engine/clock';
import { Sway } from '../src/world/sway';

describe('sway', () => {
  it.each([144, 60, 30, 20, 8])('stays gentle at %i frames per second', (fps) => {
    const sway = new Sway();
    sway.lurch(0.9, 0.3);
    for (let i = 0; i < fps * 120; i++) {
      sway.update(1 / fps);
      expect(Math.abs(sway.bump)).toBeLessThan(0.01);
      expect(Math.abs(sway.ax)).toBeLessThan(2);
      expect(Math.abs(sway.roll)).toBeLessThan(0.05);
    }
  });
});

describe('clock', () => {
  it('runs scripted time only when ticked, and finishes tweens exactly', async () => {
    const clock = new Clock();
    const seen: number[] = [];
    const done = clock.tween(1, (k) => seen.push(k));
    clock.tick(0.5);
    clock.tick(0.7);
    await done;
    expect(seen).toEqual([0.5, 1]);
  });

  it('stops everything when a ride is abandoned', async () => {
    const clock = new Clock();
    const waiting = clock.wait(10);
    clock.cancelAll();
    await expect(waiting).rejects.toBeInstanceOf(Cancelled);
  });
});

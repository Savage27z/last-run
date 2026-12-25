import { describe, expect, it } from 'vitest';
import { LINES, planTurn, Script, seedRng, stressOf, type Persona } from '../src/game';

const PERSONAS: Persona[] = ['gambler', 'widow', 'kid'];

const average = (persona: Persona, read: (plan: ReturnType<typeof planTurn>[0]) => number, stress = 0.4) => {
  let rng = seedRng(persona);
  let sum = 0;
  for (let i = 0; i < 2000; i++) {
    const [plan, next] = planTurn(persona, stress, rng);
    sum += read(plan);
    rng = next;
  }
  return sum / 2000;
};

describe('AI turns', () => {
  it('repeats from the same seed', () => {
    expect(planTurn('kid', 0.5, 42)).toEqual(planTurn('kid', 0.5, 42));
  });

  it('gives each personality its own rhythm', () => {
    expect(average('kid', (p) => p.beforePickUp)).toBeGreaterThan(average('gambler', (p) => p.beforePickUp) * 2);
    expect(average('widow', (p) => p.pullSeconds)).toBeGreaterThan(average('gambler', (p) => p.pullSeconds) * 1.3);
    expect(average('kid', (p) => p.tremble)).toBeGreaterThan(average('widow', (p) => p.tremble) * 2);
    expect(average('widow', (p) => Number(p.falters))).toBe(0);
    expect(average('kid', (p) => Number(p.falters))).toBeGreaterThan(0.2);
  });

  it.each(PERSONAS)('keeps %s from stalling the table', (persona) => {
    let rng = seedRng(1);
    for (let i = 0; i < 2000; i++) {
      const [plan, next] = planTurn(persona, 1, rng);
      rng = next;
      expect(plan.beforePickUp + plan.beforeSpin + plan.beforeRaise + plan.atTemple + plan.pullSeconds).toBeLessThan(26);
      expect(plan.tremble).toBeLessThanOrEqual(1);
    }
  });

  it('builds stress with the ride and the odds, and never past 1', () => {
    for (const persona of PERSONAS) {
      expect(stressOf(persona, 6, 1 / 6)).toBeGreaterThan(stressOf(persona, 0, 1 / 6));
      expect(stressOf(persona, 2, 3 / 6)).toBeGreaterThan(stressOf(persona, 2, 1 / 8));
      expect(stressOf(persona, 500, 0.5)).toBeLessThanOrEqual(1);
    }
    expect(stressOf('kid', 3, 1 / 6)).toBeGreaterThan(stressOf('widow', 3, 1 / 6));
  });
});

describe('script', () => {
  it('does not repeat a line until the pool runs out', () => {
    const script = new Script(() => 0.5);
    const pool = LINES.gambler.waiting;
    const said = pool.map(() => script.pick('gambler', 'waiting'));
    expect(new Set(said).size).toBe(pool.length);
    expect(pool).toContain(script.pick('gambler', 'waiting'));
  });

  it('keeps every line short enough for a subtitle', () => {
    for (const cues of Object.values(LINES)) for (const lines of Object.values(cues)) for (const line of lines) expect(line.length).toBeLessThan(64);
  });
});

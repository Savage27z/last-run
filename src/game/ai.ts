import type { Persona } from './engine';
import { nextUint32, type RngState } from './rng';

/** How a character behaves on a turn. Times are in seconds. The renderer plays it, the rules never see it. */
export interface TurnPlan {
  beforePickUp: number;
  beforeSpin: number;
  /** Full turns of the cylinder. */
  spinTurns: number;
  beforeRaise: number;
  /** Time at the temple before the finger starts to move. */
  atTemple: number;
  pullSeconds: number;
  /** Lets the trigger go once and starts again. */
  falters: boolean;
  closesEyes: boolean;
  /** 0 to 1. */
  tremble: number;
  /** Chance of speaking at each opportunity. */
  talkative: number;
}

interface Nature {
  pickUp: [number, number];
  spin: [number, number];
  raise: [number, number];
  temple: [number, number];
  pull: [number, number];
  turns: [number, number];
  falter: number;
  eyes: number;
  nerve: number;
  talk: number;
}

const NATURES: Record<Persona, Nature> = {
  gambler: { pickUp: [0.5, 1.2], spin: [0.3, 0.9], raise: [0.4, 1.2], temple: [0.9, 2.2], pull: [1.3, 2.0], turns: [4, 6.5], falter: 0.04, eyes: 0.1, nerve: 0.85, talk: 0.75 },
  widow: { pickUp: [1.2, 2.2], spin: [0.8, 1.5], raise: [1.0, 1.8], temple: [2.2, 4.2], pull: [2.4, 3.4], turns: [2, 3], falter: 0, eyes: 0.35, nerve: 0.95, talk: 0.5 },
  kid: { pickUp: [1.8, 3.4], spin: [0.5, 1.6], raise: [1.4, 3.0], temple: [2.0, 4.8], pull: [1.0, 2.6], turns: [2.5, 5], falter: 0.45, eyes: 0.85, nerve: 0.25, talk: 0.65 },
};

/** 0 to 1: how much the odds and the length of the ride weigh on someone. */
export function stressOf(persona: Persona, survivedTurns: number, odds: number): number {
  const weight = 1 - Math.exp(-(survivedTurns * 0.13 + odds * 1.6));
  return Math.min(1, weight * (1.25 - NATURES[persona].nerve * 0.75));
}

export function planTurn(persona: Persona, stress: number, rng: RngState): [plan: TurnPlan, next: RngState] {
  const n = NATURES[persona];
  let state = rng;
  const roll = () => {
    let value: number;
    [value, state] = nextUint32(state);
    return value / 2 ** 32;
  };
  const between = ([low, high]: [number, number], slow = 0.5) => (low + (high - low) * roll()) * (1 + stress * slow);
  const plan: TurnPlan = {
    beforePickUp: between(n.pickUp),
    beforeSpin: between(n.spin, 0.3),
    spinTurns: between(n.turns, 0),
    beforeRaise: between(n.raise),
    atTemple: between(n.temple, 0.7),
    pullSeconds: between(n.pull, 0.4),
    falters: roll() < n.falter * (0.5 + stress),
    closesEyes: roll() < n.eyes,
    tremble: Math.min(1, stress * (1.35 - n.nerve)),
    talkative: n.talk,
  };
  return [plan, state];
}

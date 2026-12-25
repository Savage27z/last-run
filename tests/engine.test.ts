import { describe, expect, it } from 'vitest';
import {
  applyAction,
  bangOdds,
  BULLET_OPTIONS,
  CHAMBER_OPTIONS,
  createGame,
  legalAction,
  publicView,
  RuleError,
  type ActionType,
  type GameConfig,
  type GameState,
  type Player,
} from '../src/game';

const PLAYERS: Player[] = [
  { name: 'You', kind: 'human' },
  { name: 'The Gambler', kind: 'ai', persona: 'gambler' },
  { name: 'The Widow', kind: 'ai', persona: 'widow' },
  { name: 'The Kid', kind: 'ai', persona: 'kid' },
];

const game = (overrides: Partial<GameConfig> = {}) =>
  createGame({ players: PLAYERS.slice(0, 2), chambers: 6, bullets: 1, seed: 1, ...overrides });

const step = (state: GameState) => applyAction(state, legalAction(state)!);

function advanceTo(state: GameState, phase: GameState['phase']) {
  while (state.phase !== phase) state = step(state);
  return state;
}

/** Puts a known chamber under the hammer, so a test can choose the outcome. */
function rigged(state: GameState, fires: boolean): GameState {
  const raised = advanceTo(state, 'raised');
  return { ...raised, secret: { ...raised.secret, position: raised.secret.cylinder.indexOf(fires) } };
}

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof RuleError) return error.code;
    throw error;
  }
  return null;
};

describe('setup', () => {
  it.each(CHAMBER_OPTIONS.flatMap((c) => BULLET_OPTIONS.map((b) => [b, c] as const)))(
    'loads %i bullet(s) into %i chambers',
    (bullets, chambers) => {
      const state = game({ bullets, chambers });
      expect(state.secret.cylinder).toHaveLength(chambers);
      expect(state.secret.cylinder.filter(Boolean)).toHaveLength(bullets);
      expect(bangOdds(state)).toBe(bullets / chambers);
    },
  );

  it.each([2, 3, 4])('seats %i players', (count) => {
    expect(game({ players: PLAYERS.slice(0, count) }).players).toHaveLength(count);
  });

  it('rejects bad configs', () => {
    expect(codeOf(() => game({ players: PLAYERS.slice(0, 1) }))).toBe('bad-config');
    expect(codeOf(() => game({ players: [...PLAYERS, PLAYERS[0]!] }))).toBe('bad-config');
    expect(codeOf(() => game({ chambers: 7 as never }))).toBe('bad-config');
    expect(codeOf(() => game({ bullets: 0 as never }))).toBe('bad-config');
    expect(codeOf(() => game({ bullets: 4 as never }))).toBe('bad-config');
  });

  it('gives every seat an equal chance to start', () => {
    const starts = [0, 0, 0, 0];
    for (let seed = 0; seed < 8000; seed++) starts[game({ players: PLAYERS, seed }).firstSeat]!++;
    for (const count of starts) expect(Math.abs(count / 8000 - 0.25)).toBeLessThan(0.025);
  });
});

describe('a turn', () => {
  it('goes pick up, spin, raise, pull, pass', () => {
    let state = game();
    const seen: ActionType[] = [];
    for (let i = 0; i < 3; i++) {
      seen.push(legalAction(state)!.type);
      state = step(state);
    }
    state = rigged(state, false);
    for (let i = 0; i < 2; i++) {
      seen.push(legalAction(state)!.type);
      state = step(state);
    }
    expect(seen).toEqual(['pickUp', 'spin', 'raise', 'pull', 'pass']);
    expect(state.phase).toBe('table');
  });

  it('accepts only the one legal action in every phase', () => {
    const all: ActionType[] = ['pickUp', 'spin', 'raise', 'pull', 'pass'];
    let state = game();
    for (const expected of all) {
      if (expected === 'pull') state = rigged(state, false);
      for (const type of all.filter((t) => t !== expected)) {
        expect(codeOf(() => applyAction(state, { type, seat: state.activeSeat }))).toBe('wrong-phase');
      }
      expect(codeOf(() => applyAction(state, { type: expected, seat: 1 - state.activeSeat }))).toBe('not-your-turn');
      state = applyAction(state, { type: expected, seat: state.activeSeat });
    }
  });

  it('passes to the next seat on a click and goes all the way round', () => {
    let state = game({ players: PLAYERS });
    const order: number[] = [];
    for (let i = 0; i < 8; i++) {
      order.push(state.activeSeat);
      state = step(step(rigged(state, false)));
    }
    const first = state.firstSeat;
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => (first + i) % 4));
    expect(state.survivedTurns).toBe(8);
    expect(state.survivedBySeat).toEqual([2, 2, 2, 2]);
  });

  it('ends the game on a bang', () => {
    const raised = rigged(game({ players: PLAYERS }), true);
    const over = step(raised);
    expect(over.phase).toBe('over');
    expect(over.loserSeat).toBe(raised.activeSeat);
    expect(over.survivedTurns).toBe(0);
    expect(legalAction(over)).toBeNull();
    expect(codeOf(() => applyAction(over, { type: 'pass', seat: raised.activeSeat }))).toBe('game-over');
  });
});

describe('odds', () => {
  it.each(CHAMBER_OPTIONS.flatMap((c) => BULLET_OPTIONS.map((b) => [b, c] as const)))(
    'fires %i in %i, on the first turn and after a long survival streak alike',
    (bullets, chambers) => {
      const turns = 40_000;
      const bangs = { early: 0, late: 0 };
      let state = game({ bullets, chambers, seed: `odds-${bullets}-${chambers}` });
      for (let i = 0; i < turns; i++) {
        const pulled = step(advanceTo(state, 'raised'));
        const fired = pulled.phase === 'over';
        if (fired) bangs[i < turns / 2 ? 'early' : 'late']++;
        state = step(fired ? { ...pulled, phase: 'clicked', loserSeat: null } : pulled);
      }
      const odds = bullets / chambers;
      const tolerance = 4.5 * Math.sqrt((odds * (1 - odds)) / (turns / 2));
      expect(Math.abs(bangs.early / (turns / 2) - odds)).toBeLessThan(tolerance);
      expect(Math.abs(bangs.late / (turns / 2) - odds)).toBeLessThan(tolerance);
    },
  );
});

describe('ready for multiplayer', () => {
  it('replays identically from a seed and an action list', () => {
    const play = () => {
      let state = game({ players: PLAYERS, seed: 'replay' });
      const history = [state];
      while (legalAction(state)) history.push((state = step(state)));
      return history;
    };
    expect(play()).toEqual(play());
  });

  it('survives a JSON round trip mid-game', () => {
    const state = advanceTo(game({ seed: 99 }), 'spun');
    const restored = JSON.parse(JSON.stringify(state)) as GameState;
    expect(restored).toEqual(state);
    expect(step(step(restored))).toEqual(step(step(state)));
  });

  it('never mutates the state it is given', () => {
    let state = game({ seed: 5 });
    while (legalAction(state)) {
      const before = structuredClone(state);
      const next = step(state);
      expect(state).toEqual(before);
      state = next;
    }
  });

  it('hides the cylinder and the RNG from the public view', () => {
    const view = publicView(advanceTo(game(), 'spun'));
    expect(view).not.toHaveProperty('secret');
    expect(legalAction(view)).toEqual({ type: 'raise', seat: view.activeSeat });
  });
});

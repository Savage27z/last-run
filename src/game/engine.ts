import { nextInt, seedRng, type RngState } from './rng';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const CHAMBER_OPTIONS = [6, 8] as const;
export const BULLET_OPTIONS = [1, 2, 3] as const;

export type Chambers = (typeof CHAMBER_OPTIONS)[number];
export type Bullets = (typeof BULLET_OPTIONS)[number];
export type Persona = 'gambler' | 'widow' | 'kid';

export type Player =
  | { name: string; kind: 'human' }
  | { name: string; kind: 'ai'; persona: Persona };

export interface GameConfig {
  /** In seat order. The revolver travels from each seat to the next. */
  players: readonly Player[];
  chambers: Chambers;
  bullets: Bullets;
  seed: number | string;
}

/**
 * table:   the revolver lies in front of the active player
 * held:    picked up, not yet spun
 * spun:    this turn's chamber is decided
 * raised:  at the head, trigger not yet pulled
 * clicked: survived, still holding it
 * over:    it fired
 */
export type Phase = 'table' | 'held' | 'spun' | 'raised' | 'clicked' | 'over';
export type ActionType = 'pickUp' | 'spin' | 'raise' | 'pull' | 'pass';

export interface Action {
  type: ActionType;
  seat: number;
}

export interface PublicState {
  readonly players: readonly Player[];
  readonly chambers: Chambers;
  readonly bullets: Bullets;
  readonly phase: Phase;
  readonly activeSeat: number;
  readonly firstSeat: number;
  /** Clicks so far, across the whole table. Drives the train's progress. */
  readonly survivedTurns: number;
  /** Clicks so far for each seat. */
  readonly survivedBySeat: readonly number[];
  /** Set once the game is over. */
  readonly loserSeat: number | null;
}

/** The authoritative state. Plain JSON: it can be saved, sent and replayed. */
export interface GameState extends PublicState {
  readonly secret: {
    readonly rng: RngState;
    /** One entry per chamber, true where a bullet sits. */
    readonly cylinder: readonly boolean[];
    /** Index of the chamber under the hammer. */
    readonly position: number;
  };
}

export type RuleErrorCode = 'bad-config' | 'game-over' | 'not-your-turn' | 'wrong-phase';

export class RuleError extends Error {
  readonly code: RuleErrorCode;

  constructor(code: RuleErrorCode, message: string) {
    super(message);
    this.name = 'RuleError';
    this.code = code;
  }
}

const ACTION_FOR_PHASE: Record<Exclude<Phase, 'over'>, ActionType> = {
  table: 'pickUp',
  held: 'spin',
  spun: 'raise',
  raised: 'pull',
  clicked: 'pass',
};

export function createGame(config: GameConfig): GameState {
  const { players, chambers, bullets } = config;
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new RuleError('bad-config', `Needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players, got ${players.length}`);
  }
  if (!CHAMBER_OPTIONS.includes(chambers)) {
    throw new RuleError('bad-config', `Chambers must be 6 or 8, got ${chambers}`);
  }
  if (!BULLET_OPTIONS.includes(bullets)) {
    throw new RuleError('bad-config', `Bullets must be 1, 2 or 3, got ${bullets}`);
  }

  let rng = seedRng(config.seed);
  const cylinder = Array.from({ length: chambers }, (_, i) => i < bullets);
  for (let i = chambers - 1; i > 0; i--) {
    let j: number;
    [j, rng] = nextInt(rng, i + 1);
    [cylinder[i], cylinder[j]] = [cylinder[j]!, cylinder[i]!];
  }
  let firstSeat: number;
  [firstSeat, rng] = nextInt(rng, players.length);

  return {
    players: players.map((player) => ({ ...player })),
    chambers,
    bullets,
    phase: 'table',
    activeSeat: firstSeat,
    firstSeat,
    survivedTurns: 0,
    survivedBySeat: players.map(() => 0),
    loserSeat: null,
    secret: { rng, cylinder, position: 0 },
  };
}

/** The only legal action right now, or null once the game is over. */
export function legalAction(state: PublicState): Action | null {
  if (state.phase === 'over') return null;
  return { type: ACTION_FOR_PHASE[state.phase], seat: state.activeSeat };
}

/** Returns the next state and never changes the one passed in. Throws RuleError on an illegal action. */
export function applyAction(state: GameState, action: Action): GameState {
  const legal = legalAction(state);
  if (!legal) throw new RuleError('game-over', 'The game is over');
  if (action.seat !== legal.seat) {
    throw new RuleError('not-your-turn', `Seat ${action.seat} acted on seat ${legal.seat}'s turn`);
  }
  if (action.type !== legal.type) {
    throw new RuleError('wrong-phase', `Cannot ${action.type} now, expected ${legal.type}`);
  }

  switch (action.type) {
    case 'pickUp':
      return { ...state, phase: 'held' };
    case 'spin': {
      const [position, rng] = nextInt(state.secret.rng, state.chambers);
      return { ...state, phase: 'spun', secret: { ...state.secret, position, rng } };
    }
    case 'raise':
      return { ...state, phase: 'raised' };
    case 'pull':
      if (state.secret.cylinder[state.secret.position]) {
        return { ...state, phase: 'over', loserSeat: state.activeSeat };
      }
      return {
        ...state,
        phase: 'clicked',
        survivedTurns: state.survivedTurns + 1,
        survivedBySeat: state.survivedBySeat.map((n, seat) => (seat === state.activeSeat ? n + 1 : n)),
      };
    case 'pass':
      return { ...state, phase: 'table', activeSeat: (state.activeSeat + 1) % state.players.length };
  }
}

/** What players, AI and renderers may see: everything except the cylinder and the RNG. */
export function publicView(state: GameState): PublicState {
  const { secret: _secret, ...visible } = state;
  return visible;
}

/** Chance that any single turn fires. Constant, because every turn spins fresh. */
export function bangOdds(state: Pick<PublicState, 'bullets' | 'chambers'>): number {
  return state.bullets / state.chambers;
}

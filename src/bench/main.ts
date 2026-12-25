import {
  applyAction,
  bangOdds,
  createGame,
  legalAction,
  type ActionType,
  type Bullets,
  type Chambers,
  type GameState,
  type Player,
} from '../game';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const setup = $<HTMLFormElement>('setup');
const act = $<HTMLButtonElement>('act');
const reveal = $<HTMLInputElement>('reveal');

const STRANGERS: Player[] = [
  { name: 'The Gambler', kind: 'ai', persona: 'gambler' },
  { name: 'The Widow', kind: 'ai', persona: 'widow' },
  { name: 'The Kid', kind: 'ai', persona: 'kid' },
];
const BUTTON: Record<ActionType, string> = {
  pickUp: 'Pick up the revolver',
  spin: 'Spin the cylinder',
  raise: 'Raise it',
  pull: 'Pull the trigger',
  pass: 'Pass it on',
};
const AI_STEP_MS = 650;

let state: GameState;
let aiTimer: number | undefined;

const nameOf = (seat: number) => state.players[seat]!.name;

function log(text: string) {
  const item = document.createElement('li');
  item.textContent = text;
  $('log').append(item);
  $('log').scrollTop = $('log').scrollHeight;
}

function describePhase() {
  const name = nameOf(state.activeSeat);
  switch (state.phase) {
    case 'table': return `The revolver is in front of: ${name}`;
    case 'held': return `Holding the revolver: ${name}`;
    case 'spun': return `Cylinder spun by: ${name}`;
    case 'raised': return `Revolver raised by: ${name}`;
    case 'clicked': return `Click. Survived: ${name}`;
    case 'over': return `Bang. Last stop for: ${name}`;
  }
}

function render() {
  const next = legalAction(state);
  const humanTurn = next !== null && state.players[next.seat]!.kind === 'human';
  $('status').textContent = describePhase();
  act.disabled = !humanTurn;
  act.textContent = next === null ? 'Game over' : humanTurn ? BUTTON[next.type] : 'Waiting…';

  $('seats').replaceChildren(
    ...state.players.map((player, seat) => {
      const item = document.createElement('li');
      item.classList.toggle('active', seat === state.activeSeat && next !== null);
      item.classList.toggle('lost', seat === state.loserSeat);
      const detail = document.createElement('span');
      detail.textContent = seat === state.loserSeat ? 'Empty chair' : `Survived ${state.survivedBySeat[seat]}`;
      item.append(player.name, detail);
      return item;
    }),
  );

  const { cylinder, position } = state.secret;
  $('cylinder').textContent = reveal.checked
    ? cylinder.map((loaded, i) => (i === position ? `[${loaded ? '●' : '○'}]` : ` ${loaded ? '●' : '○'} `)).join('') +
      '  [ ] = under the hammer'
    : '';
}

function advance() {
  const action = legalAction(state);
  if (!action) return;
  state = applyAction(state, action);
  if (action.type === 'pull') {
    log(`${nameOf(action.seat)}: ${state.phase === 'over' ? 'BANG' : 'click'}`);
  }
  render();
  scheduleAi();
}

function scheduleAi() {
  clearTimeout(aiTimer);
  if (legalAction(state) && state.players[state.activeSeat]!.kind === 'ai') {
    aiTimer = window.setTimeout(advance, AI_STEP_MS);
  }
}

function newGame() {
  const form = new FormData(setup);
  const seed = String(form.get('seed')).trim() || String(crypto.getRandomValues(new Uint32Array(1))[0]);
  state = createGame({
    players: [
      { name: String(form.get('name')).trim() || 'You', kind: 'human' },
      ...STRANGERS.slice(0, Number(form.get('players')) - 1),
    ],
    chambers: Number(form.get('chambers')) as Chambers,
    bullets: Number(form.get('bullets')) as Bullets,
    seed,
  });
  $('log').replaceChildren();
  $('simulation').textContent = '';
  log(`Seed ${seed}: ${state.bullets} in ${state.chambers}, ${(bangOdds(state) * 100).toFixed(1)}% each turn`);
  log(`First to go: ${nameOf(state.firstSeat)}`);
  render();
  scheduleAi();
}

function simulate() {
  const turns = 100_000;
  const { players, chambers, bullets } = state;
  let bangs = 0;
  let played = 0;
  const base = crypto.getRandomValues(new Uint32Array(1))[0]!;
  for (let match = 0; played < turns; match++) {
    let sim = createGame({ players, chambers, bullets, seed: `${base}-${match}` });
    while (played < turns) {
      const action = legalAction(sim);
      if (!action) break;
      sim = applyAction(sim, action);
      if (action.type === 'pull') {
        played++;
        if (sim.phase === 'over') bangs++;
      }
    }
  }
  $('simulation').textContent =
    `Expected ${(bangOdds(state) * 100).toFixed(2)}%, measured ${((bangs / turns) * 100).toFixed(2)}%`;
}

setup.addEventListener('submit', (event) => {
  event.preventDefault();
  newGame();
});
act.addEventListener('click', advance);
reveal.addEventListener('change', render);
$('simulate').addEventListener('click', simulate);
newGame();

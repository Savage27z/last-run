import * as THREE from 'three';
import type { Character, Role } from '../cast/character';
import type { Expression } from '../cast/face';
import type { Sound } from '../engine/audio';
import type { Clock } from '../engine/clock';
import { blendPose, clamp, damp, ease, newPose, rand, type Pose } from '../engine/math';
import { settings } from '../engine/settings';
import {
  applyAction, bangOdds, createGame, planTurn, publicView, Script, seedRng, STATIONS, stressOf,
  type ActionType, type Cue, type GameState, type Persona, type Player, type RngState,
} from '../game';
import type { Interface, Table } from '../ui/ui';
import { SEAT_DISTANCE, type Place, type World } from './world';
import { brushing, heldBy, openedBy, pinching, raisedBy, raisedInView, restAt, roundAt } from './gunrig';
import type { Input } from './input';
import type { View } from './view';

export const NAMES: Record<Persona, string> = { gambler: 'The Gambler', widow: 'The Widow', kid: 'The Kid' };
const LAYOUT: Record<number, Place[]> = { 1: ['north'], 2: ['west', 'north'], 3: ['west', 'north', 'east'] };
const BOLD: Record<Persona, Expression> = { gambler: 'smirk', widow: 'cold', kid: 'fear' };
const AT_TEMPLE: Record<Persona, Expression> = { gambler: 'resolve', widow: 'grief', kid: 'dread' };

export const stationAt = (turns: number) => STATIONS[Math.min(turns, STATIONS.length - 1)]!;

/** Puts the chosen strangers in their chairs. West comes before north, so the revolver travels clockwise. */
export function seatTable(world: World, strangers: Persona[]): Role[] {
  world.clearSeats();
  const order: Persona[] = strangers.length === 1 ? strangers : (['widow', 'gambler', 'kid'] as const).filter((p) => strangers.includes(p));
  world.seat('player', 'south');
  order.forEach((persona, i) => world.seat(persona, LAYOUT[order.length]![i]!));
  return ['player', ...order];
}

/** What a networked ride needs from the room: which seat is mine, who the others are, and the actions to replay. */
export interface RideNet {
  seat: number;
  seed: number;
  names: string[];
  send: (type: ActionType) => void;
  onAction: (handler: (seat: number, type: ActionType) => void) => void;
}

/** Seats for a networked ride: the local player at their own seat, strangers in the rest. */
function netRoles(world: World, count: number, mine: number): Role[] {
  const others: Persona[] = ['gambler', 'widow', 'kid'];
  let next = 0;
  const roles: Role[] = Array.from({ length: count }, (_, i) => (i === mine ? 'player' : others[next++]!));
  world.clearSeats();
  world.seat('player', 'south');
  const places = LAYOUT[count - 1]!;
  let at = 0;
  for (const role of roles) if (role !== 'player') world.seat(role, places[at++]!);
  return roles;
}
export interface RideResult {
  loser: number;
  roles: Role[];
  state: GameState;
}

/** Plays one ride from the first turn to the shot. The rules engine decides, this performs. */
export class Ride {
  readonly roles: Role[];
  private state: GameState;
  private rng: RngState;
  private script = new Script(Math.random);
  private stress: Partial<Record<Role, number>> = {};
  private gazeLeft: Partial<Record<Role, number>> = {};
  private held = 0;
  private sinceTunnel = 0;
  private quietFor = 0;
  private waitingFor = 0;
  private breathIn = false;
  private over = false;
  private first = true;

  constructor(private world: World, private clock: Clock, private ui: Interface, private sound: Sound, private view: View, private input: Input, table: Table, private net: RideNet | null = null) {
    if (this.net) {
      this.roles = netRoles(world, this.net.names.length, this.net.seat);
      this.net.onAction((seat, type) => {
        this.inbox.push({ seat, type });
        this.waking?.();
        this.waking = null;
      });
    } else this.roles = seatTable(world, table.strangers);
    const players: Player[] = this.roles.map((role, seat) =>
      this.net ? { name: this.net.names[seat] ?? 'Passenger', kind: 'human' } : role === 'player' ? { name: table.name, kind: 'human' } : { name: NAMES[role], kind: 'ai', persona: role });
    const seed = this.net ? this.net.seed : crypto.getRandomValues(new Uint32Array(1))[0]!;
    this.state = createGame({ players, chambers: table.chambers, bullets: table.bullets, seed });
    this.rng = seedRng(seed ^ 0x5bd1e995);
    world.revolver.setChambers(table.chambers);
    world.gun.set(() => restAt(this.active));
    world.journey = 0;
    world.revolver.empty();
    this.layRounds(table.bullets);
    for (const role of this.roles) this.calm(world.cast[role]);
  }

  private get active(): Character {
    return this.world.cast[this.roles[this.state.activeSeat]!];
  }

  private get others(): Persona[] {
    return this.roles.filter((role): role is Persona => role !== 'player');
  }

  private do(type: ActionType) {
    const seat = this.state.activeSeat;
    this.state = applyAction(this.state, { type, seat });
    if (this.net && type !== 'pass' && seat === this.net.seat) this.net.send(type);
  }

  private inbox: { seat: number; type: ActionType }[] = [];
  private waking: (() => void) | null = null;

  /** Waits for the player in `seat` to take their next step. */
  private async nextAction(seat: number): Promise<ActionType> {
    while (true) {
      const at = this.inbox.findIndex((entry) => entry.seat === seat);
      if (at >= 0) return this.inbox.splice(at, 1)[0]!.type;
      await new Promise<void>((wake) => (this.waking = wake));
    }
  }

  private calm(c: Character) {
    c.lean = 0;
    c.tremble = 0;
    c.gunWeight = c.leftWeight = c.grip = c.brush = c.pinch = c.triggerPull = 0;
    c.gun = c.left = null;
    c.sweat.value = 0;
    c.face.stress = 0;
    c.face.expression = 'neutral';
    c.headDip = 0;
    c.breathing = 15;
  }

  async play(): Promise<RideResult> {
    const { clock } = this;
    await clock.wait(2.2);
    this.speakFor(this.pickOne(this.others), 'arrive');
    await clock.wait(3.4);
    while (!this.over) {
      const seat = this.state.activeSeat;
      if (this.net) {
        if (seat === this.net.seat) await this.humanTurn();
        else await this.remoteTurn(seat);
      } else if (this.roles[seat] === 'player') await this.humanTurn();
      else await this.strangerTurn(this.roles[seat] as Persona);
      if (!this.over) await this.betweenTurns();
    }
    return { loser: this.state.loserSeat!, roles: this.roles, state: this.state };
  }

  // Shared moves.

  private async pickUp(c: Character, speed = 1) {
    const { clock, world, sound } = this;
    c.gun = world.gun.pose;
    c.lean = 0.12;
    sound.cloth();
    await clock.tween(0.75 / speed, (k) => {
      c.gunWeight = k;
      c.grip = clamp((k - 0.62) / 0.38, 0, 1);
    });
    this.do('pickUp');
    sound.grab();
    await world.gun.move(heldBy(c), 0.95 / speed);
    c.lean = 0.03;
  }

  private async spin(c: Character, turns: number) {
    const { clock, world, sound } = this;
    c.left = brushing(world.gun.pose, 0);
    await clock.tween(0.45, (k) => {
      c.left = brushing(world.gun.pose, 0);
      c.leftWeight = k;
      c.brush = k;
    });
    this.do('spin');
    const seconds = 1.5 + turns * 0.22;
    world.revolver.spin(seconds, turns);
    await clock.tween(0.2, (k) => (c.left = brushing(world.gun.pose, k)), ease.linear);
    void clock.tween(0.6, (k) => {
      c.leftWeight = 1 - k;
      c.brush = 1 - k;
    }).catch(() => {});
    await clock.wait(seconds - 0.15);
    sound.latch();
  }

  private layRounds(count: number) {
    const { world } = this;
    world.rounds.visible = true;
    world.rounds.children.forEach((round, i) => {
      const pose = roundAt(this.active, i);
      round.visible = i < count;
      round.position.copy(pose.position);
      round.quaternion.copy(pose.quaternion);
      round.scale.setScalar(1);
    });
  }

  /** The first turn only: the cylinder swings out and the rounds go in one at a time, by hand. */
  private async loadRounds(c: Character, pace: number, ready: (i: number) => Promise<void>) {
    const { clock, world, sound } = this;
    const { revolver } = world;
    const count = this.state.bullets;
    sound.cloth();
    await world.gun.move(openedBy(c), 0.9 / pace);
    sound.latch();
    await clock.tween(0.38, (k) => (revolver.open = k), ease.out);
    c.lean = 0.16;
    for (let i = 0; i < count; i++) {
      await ready(i);
      const round = world.rounds.children[i]!;
      const lying = roundAt(c, i);
      const held = newPose();
      const mouth = newPose();
      const follow = (pose: Pose, k: number) => {
        round.position.copy(pose.position);
        round.quaternion.copy(pose.quaternion);
        c.left = pinching(c, pose, k);
      };
      if (i === 0) c.left = pinching(c, lying, 0);
      const back = c.left!;
      const near = pinching(c, lying, 0);
      await clock.tween((i === 0 ? 0.7 : 0.6) / pace, (k) => {
        c.leftWeight = Math.max(c.leftWeight, k);
        c.pinch = 0.45 + 0.3 * k;
        c.left = blendPose(back, near, k, newPose());
        c.left.position.y += Math.sin(k * Math.PI) * 0.03;
      });
      await clock.tween(0.16, (k) => (c.pinch = 0.75 + 0.25 * k));
      sound.pinch();
      await clock.tween(0.85 / pace, (k) => {
        blendPose(lying, revolver.mouth(mouth, 0.05), k, held);
        held.position.y += Math.sin(k * Math.PI) * 0.05;
        follow(held, k);
      });
      const fit = revolver.fit;
      await clock.tween(0.42 / pace, (k) => {
        round.scale.set(1, 1 + (fit - 1) * k, 1 + (fit - 1) * k);
        follow(revolver.mouth(mouth, 0.05 * (1 - k)), 1);
      }, ease.in);
      round.visible = false;
      revolver.seat();
      sound.load(0);
      await clock.wait(0.12);
      revolver.index(0.28);
      const from = c.left!;
      const away = c.toWorld({ position: new THREE.Vector3(0.05, 0.05, -0.02), quaternion: new THREE.Quaternion() });
      const off = { position: from.position.clone().add(away.position.sub(c.group.position)), quaternion: from.quaternion };
      await clock.tween(0.3, (k) => {
        c.pinch = 1 - 0.55 * k;
        c.left = blendPose(from, off, k, newPose());
      });
    }
    await clock.wait(0.35 / pace);
    void clock.tween(0.55, (k) => {
      c.leftWeight = 1 - k;
      c.pinch = 0.45 * (1 - k);
    }).catch(() => {});
    await clock.tween(0.2, (k) => (revolver.open = 1 - k), ease.in);
    revolver.empty();
    sound.shut();
    c.lean = 0.03;
    await world.gun.move(heldBy(c), 0.8 / pace);
  }

  private async lower(c: Character) {
    const { clock, world, sound } = this;
    c.lean = 0.12;
    await world.gun.move(() => restAt(c), 1.15);
    sound.setDown();
    await clock.tween(0.5, (k) => {
      c.grip = 1 - k;
      c.gunWeight = 1 - k;
    });
    c.gun = null;
    c.lean = 0;
  }

  /** The trigger breaks. Returns true on a bang. */
  private fire(c: Character): boolean {
    this.do('pull');
    c.triggerPull = 0;
    if (this.state.phase === 'over') {
      this.over = true;
      return true;
    }
    this.world.revolver.release();
    this.sound.click();
    return false;
  }

  // Turns.

  private async strangerTurn(persona: Persona) {
    const { clock, world, view, sound } = this;
    const c = world.cast[persona];
    let plan;
    [plan, this.rng] = planTurn(persona, this.stressFor(persona), this.rng);
    view.suggest(c.headPosition, 0.55);
    this.look(persona, world.gun.pose.position, 3);
    c.face.expression = 'wary';
    await clock.wait(plan.beforePickUp);
    this.speakFor(persona, 'pickUp', plan.talkative);
    await this.pickUp(c, persona === 'widow' ? 0.8 : 1);
    if (this.first) {
      this.first = false;
      view.suggest(world.gun.pose.position, 0.9);
      this.look(persona, world.gun.pose.position, 12);
      await this.loadRounds(c, persona === 'gambler' ? 1.1 : persona === 'widow' ? 0.85 : 0.95, () => clock.wait(rand(0.1, 0.5)));
      view.suggest(c.headPosition, 0.7);
    }
    await clock.wait(plan.beforeSpin);
    await this.spin(c, plan.spinTurns);
    this.speakFor(persona, 'spin', plan.talkative * 0.6);
    await clock.wait(plan.beforeRaise * 0.5);
    if (Math.random() < 0.22) await this.tunnel();
    await clock.wait(plan.beforeRaise * 0.5);

    this.do('raise');
    view.suggest(c.headPosition, 0.8);
    this.look(persona, view.eye, 20);
    c.face.expression = BOLD[persona];
    c.tremble = plan.tremble;
    c.breathing = 22 + plan.tremble * 12;
    sound.cloth();
    await world.gun.move(raisedBy(c), 1.35);
    this.speakFor(persona, 'raise', plan.talkative);
    this.duck(0.45);
    sound.heart = 0.25;
    await clock.wait(plan.atTemple);
    c.face.expression = plan.closesEyes ? 'dread' : AT_TEMPLE[persona];
    const squeeze = (k: number) => {
      world.revolver.pull = c.triggerPull = k;
      sound.strain(k);
    };
    if (plan.falters) {
      await clock.tween(plan.pullSeconds * 0.5, (k) => squeeze(k * 0.5));
      await clock.wait(0.3);
      await clock.tween(0.35, (k) => squeeze(0.5 * (1 - k)));
      this.speakFor(persona, 'falter');
      c.headDip = 0.2;
      await clock.wait(2.2);
      c.headDip = 0;
    }
    await clock.tween(plan.pullSeconds, squeeze, (t) => (t < 0.35 ? t * 1.4 : 0.49 + ((t - 0.35) / 0.65) ** 1.4 * 0.51));
    if (this.fire(c)) return;

    sound.heart = 0;
    this.duck(0);
    c.face.blinkNow();
    await clock.wait(0.55);
    c.face.expression = 'relief';
    c.breathing = 26;
    c.headDip = persona === 'kid' ? 0.32 : 0.1;
    sound.breathe(false, 0.09, 1.2);
    await clock.wait(0.7);
    this.speakFor(persona, 'relief', plan.talkative + 0.2);
    c.tremble *= 0.5;
    await this.lower(c);
    c.headDip = 0;
    c.breathing = 17;
    await clock.wait(0.4);
    this.speakFor(persona, 'pass', plan.talkative * 0.45);
    c.face.expression = persona === 'gambler' ? 'smirk' : 'neutral';
  }

  /** Someone else's turn, replayed as their actions arrive. */
  private async remoteTurn(seat: number) {
    const { clock, world, view, sound } = this;
    const role = this.roles[seat]!;
    const c = world.cast[role];
    for (const other of this.roles) if (other !== role) this.look(other, world.gun.pose.position, 60);
    let act = await this.nextAction(seat);
    if (act === 'pickUp') {
      await this.pickUp(c, 0.9);
      act = await this.nextAction(seat);
    }
    if (act === 'spin') {
      await this.spin(c, rand(3, 5));
      act = await this.nextAction(seat);
    }
    if (act === 'raise') {
      this.do('raise');
      view.suggest(c.headPosition, 0.8);
      this.look(role, view.eye, 30);
      c.tremble = 0.35;
      c.breathing = 26;
      sound.cloth();
      await world.gun.move(raisedBy(c), 1.35);
      this.duck(0.45);
      sound.heart = 0.25;
      await clock.wait(rand(1.2, 2.6));
      act = await this.nextAction(seat);
    }
    if (act !== 'pull') return;
    const squeeze = (k: number) => {
      world.revolver.pull = c.triggerPull = k;
      sound.strain(k);
    };
    await clock.tween(rand(1.1, 1.9), squeeze, (t) => (t < 0.35 ? t * 1.4 : 0.49 + ((t - 0.35) / 0.65) ** 1.4 * 0.51));
    if (this.fire(c)) return;
    sound.heart = 0;
    this.duck(0);
    await clock.wait(0.55);
    c.face.expression = 'relief';
    c.breathing = 24;
    c.headDip = 0.14;
    sound.breathe(false, 0.09, 1.2);
    await clock.wait(0.7);
    c.tremble *= 0.5;
    await this.lower(c);
    c.headDip = 0;
    c.breathing = 17;
    await clock.wait(0.4);
    c.face.expression = 'neutral';
  }

  private async humanTurn() {
    const { clock, world, view, sound } = this;
    const me = world.cast.player;
    view.suggest(world.gun.pose.position, 1);
    await this.press('Take the revolver');
    this.speakFor(this.pickOne(this.others), 'watchPick', 0.35);
    await this.pickUp(me, 1.1);
    if (this.first) {
      this.first = false;
      const count = this.state.bullets;
      const names = count === 1 ? ['Load the round'] : ['Load the first round', count === 2 ? 'Load the last round' : 'Load the second round', 'Load the last round'];
      const down = me.toWorld({ position: new THREE.Vector3(0.05, 0.93, 0.46), quaternion: new THREE.Quaternion() }).position;
      view.suggest(down, 1);
      await this.loadRounds(me, 1.1, (i) => this.press(names[i]!));
    }
    view.suggest(world.gun.pose.position.clone().add(new THREE.Vector3(0, 0.05, 0)), 1);
    await this.press('Spin the cylinder');
    await this.spin(me, rand(3.5, 6));
    if (Math.random() < 0.25) await this.tunnel();
    await this.press('Raise it');

    this.do('raise');
    const facing = world.cast[this.others[Math.floor(this.others.length / 2)]!].headPosition.clone();
    view.suggest(facing.add(new THREE.Vector3(0.22, -0.02, 0)), 1);
    for (const role of this.others) this.look(role, view.eye, 30);
    sound.cloth();
    sound.breathe(true, 0.14, 1.3);
    me.tremble = 0.25 + this.held * 0.05;
    void clock.tween(1.5, (k) => {
      view.raised = k;
      view.fear = k * 0.7;
      sound.focus = k * 0.75;
      sound.heart = 0.15 + k * 0.5;
      this.world.stage.narrow = k * 0.62;
    }).catch(() => {});
    await world.gun.move(raisedInView(view.eye), 1.5);
    this.speakFor(this.pickOne(this.others), 'watchRaise', 0.6);
    view.suggest(null);
    await this.squeezeByHand(me);
    if (this.fire(me)) return;

    this.held += 1;
    view.flinch(0.6);
    sound.heart = 0.85;
    await clock.wait(0.45);
    sound.breathe(false, 0.24, 1.5);
    const from = { narrow: this.world.stage.narrow, focus: sound.focus };
    void clock.tween(1.8, (k) => {
      view.raised = 1 - k;
      view.fear = 1 - k;
      sound.focus = from.focus * (1 - k);
      sound.heart = 0.85 * (1 - k);
      this.world.stage.narrow = from.narrow * (1 - k);
    }).catch(() => {});
    me.tremble = 0.5;
    await clock.wait(0.5);
    await world.gun.move(heldBy(me), 1.0);
    this.speakFor(this.pickOne(this.others), 'watchClick', 0.55);
    for (const role of this.others) this.gazeLeft[role] = 0;
    await this.press('Pass it on');
    await this.lower(me);
    me.tremble = 0;
  }

  /** Hold to pull. It gives at first, then fights back, and slips forward if you let go. */
  private async squeezeByHand(me: Character) {
    const { clock, world, view, sound, input } = this;
    this.ui.prompt('Hold to pull the trigger', true);
    input.take();
    let pull = 0;
    let last = clock.time;
    this.waitingFor = 0;
    await clock.until(() => {
      const dt = clock.time - last;
      last = clock.time;
      if (input.held) {
        const give = pull < 0.36 ? 0.62 : pull < 0.42 ? 0.2 : pull < 0.74 ? 0.36 : pull < 0.82 ? 0.14 : 0.24;
        pull += give * dt * (0.85 + Math.sin(clock.time * 31) * 0.3);
        this.waitingFor = 0;
      } else {
        pull = Math.max(0, pull - dt * 1.5);
        this.waitingFor += dt;
        this.nag();
      }
      world.revolver.pull = me.triggerPull = Math.min(1, pull);
      this.ui.pull(Math.min(1, pull));
      sound.strain(pull);
      view.fear = 0.7 + pull * 0.5;
      sound.focus = 0.75 + pull * 0.25;
      sound.heart = 0.65 + pull * 0.35;
      world.stage.narrow = 0.62 + pull * 0.38;
      return pull >= 1;
    });
    this.ui.prompt(null);
  }

  private async press(text: string) {
    const { clock, input, ui } = this;
    ui.prompt(text);
    input.take();
    this.waitingFor = 0;
    let last = clock.time;
    await clock.until(() => {
      this.waitingFor += clock.time - last;
      last = clock.time;
      this.nag();
      return input.take();
    });
    ui.prompt(null);
  }

  private nag() {
    if (this.waitingFor < 11) return;
    this.waitingFor = 0;
    this.speakFor(this.pickOne(this.others), 'waiting');
  }

  // The train as a clock.

  private async betweenTurns() {
    const { clock, world, sound, ui } = this;
    const turns = this.state.survivedTurns;
    world.journey = 1 - Math.exp(-turns / 7);
    this.do('pass');
    this.sinceTunnel += 1;
    sound.slide(1.15);
    void this.station(stationAt(turns), turns).catch(() => {});
    await world.gun.slide(this.active, 1.15);
    for (const role of this.others) this.gazeLeft[role] = 0;
    ui.hush();
    if (this.sinceTunnel >= 3 || (this.sinceTunnel >= 2 && Math.random() < 0.5)) {
      await clock.wait(4.5);
      await this.tunnel();
    } else {
      await clock.wait(0.9);
      if (turns >= 5) this.speakFor(this.pickOne(this.others), 'late', 0.25);
    }
  }

  private async station(name: string, turns: number) {
    const { clock, world, sound, ui } = this;
    world.passStation();
    sound.whistle();
    ui.station(name, turns === 1 ? '1 turn survived' : `${turns} turns survived`);
    await clock.wait(0.5);
    world.glowFromStation(true);
    await clock.wait(3.6);
    world.glowFromStation(false);
  }

  /** The car goes black. When the light comes back, someone is closer. */
  private async tunnel() {
    if (this.sinceTunnel < 1) return;
    this.sinceTunnel = 0;
    const { clock, world, sound } = this;
    sound.tunnelMouth();
    sound.tunnel = 1;
    world.sway.lurch(rand(0.5, 0.9) * (Math.random() < 0.5 ? -1 : 1), 0.3);
    world.exterior.enterTunnel();
    const flicker = settings.calmLights ? (k: number) => k : (k: number) => (k < 0.75 ? clamp(k + Math.sin(k * 61) * 0.5, 0, 1) : k);
    await clock.tween(0.75, (k) => {
      world.power = 1 - flicker(k);
      world.dark = k;
    }, ease.linear);
    const closer = this.pickOne(this.others);
    const c = world.cast[closer];
    await clock.wait(1.1);
    c.lean = Math.min(0.42, Math.max(c.lean, 0.02) + 0.17);
    this.look(closer, this.view.eye, 9);
    c.face.expression = closer === 'kid' ? 'fear' : closer === 'widow' ? 'cold' : 'smirk';
    sound.creak();
    await clock.wait(rand(1.6, 2.8));
    world.exterior.leaveTunnel();
    sound.tunnel = 0;
    sound.tunnelMouth();
    await clock.tween(0.6, (k) => {
      world.power = flicker(k);
      world.dark = 1 - k;
    }, ease.linear);
    this.view.suggest(c.headPosition, 0.9);
    await clock.wait(0.7);
    this.speakFor(closer, 'tunnel', 0.75);
    await clock.wait(1.4);
    void clock.wait(9).then(() => { if (!this.over && this.active !== c) c.lean = Math.max(0.08, c.lean - 0.1); }).catch(() => {});
  }

  // People.

  private speakFor(persona: Persona, cue: Cue, chance = 1) {
    if (Math.random() > chance || (this.quietFor > 0 && chance < 1)) return;
    const line = this.script.pick(persona, cue);
    const seconds = 1.5 + line.length * 0.052;
    this.quietFor = seconds + 0.6;
    this.ui.say(NAMES[persona], line, seconds);
    this.world.cast[persona].face.speak(seconds * 0.62);
    this.sound.breathe(true, 0.035, 0.4);
  }

  private pickOne<T>(list: T[]): T {
    return list[Math.floor(Math.random() * list.length)]!;
  }

  private stressFor(persona: Persona) {
    return stressOf(persona, this.state.survivedTurns, bangOdds(publicView(this.state)));
  }

  private duck(k: number) {
    void this.clock.tween(0.8, (t) => (this.sound.focus = this.sound.focus + (k * 0.6 - this.sound.focus) * t)).catch(() => {});
  }

  private look(role: Role, at: THREE.Vector3, seconds: number) {
    this.world.cast[role].gaze = at.clone();
    this.gazeLeft[role] = seconds;
  }

  /** Runs every frame: where people look, how worn down they are, and what the player hears of them. */
  update(dt: number) {
    const { world, view, sound } = this;
    this.quietFor -= dt;
    view.leaning = this.input.leaning;
    const holder = this.roles[this.state.activeSeat]!;
    for (const persona of this.others) {
      const c = world.cast[persona];
      const own = this.state.survivedBySeat[this.roles.indexOf(persona)]!;
      const base = this.stressFor(persona);
      const goal = Math.min(1, base * (holder === persona ? 1 : 0.55));
      const now = (this.stress[persona] = damp(this.stress[persona] ?? 0, goal, 0.8, dt));
      c.face.stress = now;
      c.sweat.value = damp(c.sweat.value, clamp(own * 0.17 + base * 0.45, 0, persona === 'widow' ? 0.55 : 1), 0.25, dt);
      if (holder !== persona) c.breathing = damp(c.breathing, 14 + now * 9, 0.5, dt);

      this.gazeLeft[persona] = (this.gazeLeft[persona] ?? 0) - dt;
      if (this.gazeLeft[persona]! <= 0) {
        const stare = persona === 'widow' ? 0.55 : persona === 'gambler' ? 0.35 : 0.25;
        const roll = Math.random();
        const target = roll < stare ? view.eye : roll < 0.78 ? (holder === 'player' ? view.eye : world.cast[holder].headPosition) : world.gun.pose.position;
        c.gaze = target.clone();
        this.gazeLeft[persona] = persona === 'widow' ? rand(3, 7) : persona === 'kid' ? rand(0.6, 2.2) : rand(1.6, 4);
      }
    }
    // Eyes stay with whoever has the revolver to their head.
    if (this.state.phase === 'raised' && holder !== 'player') {
      for (const persona of this.others) if (persona !== holder) world.cast[persona].gaze = world.cast[holder].headPosition.clone();
    }
    // Leaning in lets you hear them breathe.
    if (view.leaning) {
      const near = this.others.map((p) => world.cast[p]).sort((a, b) => this.angleTo(a) - this.angleTo(b))[0]!;
      const inward = Math.cos(near.breath * 1.4) > 0 && near.breath > 0;
      if (inward !== this.breathIn) {
        this.breathIn = inward;
        sound.breathe(inward, 0.05 + near.face.stress * 0.06, 0.9);
      }
    }
  }

  private angleTo(c: Character) {
    const camera = this.world.stage.camera;
    return c.headPosition.clone().sub(camera.position).angleTo(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion));
  }
}

/** What the car looks like after the shot: one chair pushed back, nobody in it. */
export function leaveEmptyChair(world: World, result: RideResult) {
  const role = result.roles[result.loser]!;
  const others = result.roles.length - 1;
  const place: Place = role === 'player' ? 'south' : LAYOUT[others]![result.loser - 1]!;
  const gone = world.cast[role];
  gone.group.visible = false;
  gone.gun = gone.left = null;
  const chair = world.chairs.get(place)!;
  chair.position.multiplyScalar((SEAT_DISTANCE + 0.2) / SEAT_DISTANCE);
  chair.rotation.y += 0.42;
  const rest = restAt(gone);
  rest.position.multiplyScalar(0.72);
  rest.position.y = restAt(gone).position.y;
  rest.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1.1));
  world.gun.set(() => rest);
  world.revolver.pull = 0;
  const empty = new THREE.Vector3(chair.position.x, 1.05, chair.position.z);
  for (const other of result.roles) {
    if (other === role) continue;
    const c = world.cast[other];
    c.gaze = empty.clone();
    c.lean = 0;
    c.tremble = other === 'kid' ? 0.9 : 0.3;
    c.headDip = 0.12;
    c.face.expression = other === 'kid' ? 'shock' : other === 'widow' ? 'grief' : 'wary';
  }
  world.blood.show(place);
  world.lamp.push(0.9, 0.5);
  world.sway.lurch(0.4);
  return empty;
}

import * as THREE from 'three';
import { Assets } from './engine/assets';
import { Sound } from './engine/audio';
import { Cancelled, Clock } from './engine/clock';
import { record, saveRecord, settings } from './engine/settings';
import { Stage } from './engine/stage';
import { LINES, type Persona } from './game';
import { onDisplay } from './play/gunrig';
import { Input } from './play/input';
import { leaveEmptyChair, NAMES, Ride, seatTable, stationAt, type RideNet } from './play/ride';
import { View } from './play/view';
import { MODELS, World } from './play/world';
import { Friends, type Session } from './ui/friends';
import { Interface, type Table } from './ui/ui';

const ui = new Interface();
const clock = new Clock();
const sound = new Sound();

async function boot() {
  const surface = document.getElementById('stage')!;
  const stage = new Stage(surface);
  stage.setQuality(settings.quality);
  const assets = new Assets((k) => ui.loading(k));
  const [environment] = await Promise.all([assets.environment('warm_restaurant_night', stage.renderer), assets.preload(MODELS)]);
  stage.scene.environment = environment;
  const world = new World(assets, stage, clock);
  await assets.settle();
  const view = new View(stage);
  const input = new Input(stage.renderer.domElement);
  sound.setVolume(settings.volume);

  world.sway.onJoint = (strength) => sound.joint(strength);
  world.table.onSlide = (speed) => sound.clink(speed);
  world.revolver.onTick = (speed) => sound.tick(speed);
  input.onTurn = (dx, dy) => view.turn(dx, dy);
  input.onPoint = (x, y) => view.point(x, y);

  const friends = new Friends(() => ui.table().name, () => {});
  let ride: Ride | null = null;
  let paused = false;
  let playing = false;

  const showTable = (table: Table) => {
    seatTable(world, table.strangers);
    world.revolver.setChambers(table.chambers);
    world.gun.set(onDisplay);
    world.rounds.visible = true;
    world.standRounds(table.bullets);
    world.blood.clear();
    world.revolver.open = 0;
    world.revolver.empty();
    for (const role of Object.values(world.cast)) role.gaze = null;
    world.cast.player.group.visible = false;
  };
  ui.onTable = showTable;
  ui.onPaper = () => sound.paper();
  ui.onSettings = () => {
    sound.setVolume(settings.volume);
    stage.setQuality(settings.quality);
  };

  const pause = (on: boolean) => {
    if (!playing || paused === on) return;
    paused = on;
    ui.paused(on);
    sound.pause(on);
    if (on) input.stop();
    else input.start();
  };
  input.onPause = () => pause(true);
  if (input.touch) {
    const lean = document.getElementById('lean')!;
    const toggle = (on: boolean) => {
      input.leaning = on;
      lean.classList.toggle('on', on);
    };
    lean.onpointerdown = (e) => {
      e.preventDefault();
      toggle(true);
    };
    lean.onpointerup = lean.onpointercancel = lean.onpointerleave = () => toggle(false);
    document.getElementById('pausebtn')!.onclick = () => pause(true);
  }
  ui.onPauseChoice(
    () => pause(false),
    () => {
      pause(false);
      input.stop();
      clock.cancelAll();
    },
  );

  const reset = () => {
    world.power = 1;
    world.dark = 0;
    world.journey = 0;
    world.glowFromStation(false);
    world.exterior.leaveTunnel();
    stage.narrow = 0;
    view.raised = view.fear = 0;
    view.leaning = false;
    view.suggest(null);
    sound.focus = sound.heart = sound.tunnel = sound.deaf = 0;
    sound.musicOn = true;
    world.revolver.pull = 0;
    ui.prompt(null);
    ui.hush();
    world.blood.clear();
  };

  /** One ride, from the rounds going in to the ticket. */
  const board = async (table: Table, rideNet: RideNet | null = null): Promise<'again' | 'change'> => {
    ui.black(true, 0.5);
    input.start();
    playing = true;
    await clock.wait(0.7);
    reset();
    ride = new Ride(world, clock, ui, sound, view, input, table, rideNet);
    view.sitDown();
    await clock.wait(0.6);
    ui.hud.hidden = false;
    ui.touchVisible(true);
    ui.black(false, 1.8);

    const result = await ride.play();
    const lost = result.loser === 0;
    ui.black(true, 0);
    ui.prompt(null);
    ui.hush();
    sound.bang();
    sound.musicOn = false;
    sound.focus = 0;
    ride = null;
    playing = false;
    input.stop();
    stage.narrow = 0;
    view.raised = view.fear = 0;
    await clock.wait(4.6);

    const empty = leaveEmptyChair(world, result);
    if (lost) view.cut([0.72, 1.36, -1.42], [0.0, 0.88, 0.75], 46, 0.06);
    else view.cut([empty.x * -0.12 + 0.05, 1.33, 0.86], [empty.x * 0.92, 0.98, empty.z * 0.92], 46, 0.05);
    ui.black(false, 3);
    void clock.tween(7, (k) => (sound.deaf = 1 - k)).catch(() => {});
    await clock.wait(4.2);
    const left = result.roles.filter((r, i): r is Persona => i !== result.loser && r !== 'player');
    if (left.length > 0) {
      const who = left[Math.floor(Math.random() * left.length)]!;
      const lines = LINES[who].after;
      ui.hud.hidden = false;
      ui.say(NAMES[who], lines[Math.floor(Math.random() * lines.length)]!, 3.4);
      world.cast[who].face.speak(1.8);
      await clock.wait(3.8);
    } else {
      await clock.wait(1.2);
    }

    const turns = result.state.survivedTurns;
    record.rides += 1;
    if (!lost) record.survived += 1;
    record.longest = Math.max(record.longest, turns);
    saveRecord();
    const name = result.state.players[result.loser]!.name;
    return ui.end(
      { verdict: lost ? 'This was your stop.' : 'You are still on the train.', name, station: stationAt(turns + 1), table, turns, number: record.rides },
      () => sound.stamp(),
      rideNet === null,
    );
  };

  /** A networked ride: the same table, with each human seat driven by the person in it. */
  const friendsBoard = async (session: Session) => {
    const { net, chambers, bullets, seed } = session;
    const names = net.names.map((n) => n || 'Passenger');
    const rideNet: RideNet = {
      seat: net.seat,
      seed,
      names,
      send: (type) => net.send({ t: 'act', type }),
      onAction: (handler) => {
        net.onMessage = (from, msg) => {
          if (msg.t !== 'act') return;
          const seat = net.members.findIndex((m) => m.id === from);
          if (seat >= 0) handler(seat, msg.type as Parameters<typeof handler>[1]);
        };
      },
    };
    try {
      await board({ name: names[net.seat] ?? 'Passenger', strangers: [], chambers, bullets }, rideNet);
    } finally {
      net.close();
    }
  };

  const fast = import.meta.env.DEV && new URLSearchParams(location.search).has('fast');
  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const real = Math.min(1, (now - last) / 1000);
    last = now;
    if (paused || document.hidden) return;
    const dt = Math.min(real, fast ? 0.34 : 1 / 20);
    clock.tick(dt);
    ride?.update(dt);
    const heads = Object.values(world.cast).filter((c) => c.group.visible && c.role !== 'player').map((c) => c.headPosition);
    view.update(dt, world.sway, [...heads, world.gun.pose.position]);
    world.update(dt);
    stage.pulse = Math.sin(world.sway.time * 9) * sound.heart;
    sound.journey = world.journey;
    sound.update();
    ui.tick(dt);
    stage.render(dt, real);
  };

  if (import.meta.env.DEV) Object.assign(window, { game: { world, stage, view, clock, sound, ui, input, THREE, get ride() { return ride; } } });

  showTable(ui.table());
  view.cut([1.02, 1.62, 1.5], [-0.38, 0.9, -0.25], 44, 0.09);
  world.update(1 / 60);
  view.update(1 / 60, world.sway, []);
  stage.render(1 / 60, 1);
  Object.assign(window, { ready: true });
  await ui.ready();
  await sound.start();
  requestAnimationFrame(frame);
  ui.black(false, 2.5);

  for (;;) {
    reset();
    showTable(ui.table());
    view.cut([1.02, 1.62, 1.5], [-0.38, 0.9, -0.25], 44, 0.09);
    const choice = await Promise.race([
      ui.menu().then((table) => ({ table, session: null })),
      friends.wait().then((session) => ({ table: null, session })),
    ]);
    try {
      if (choice.session) await friendsBoard(choice.session);
      else while ((await board(choice.table!)) === 'again');
    } catch (error) {
      if (!(error instanceof Cancelled)) throw error;
    }
    ride = null;
    playing = false;
    input.stop();
    ui.black(false, 1);
  }
}

boot().catch((error: unknown) => {
  console.error(error);
  const noGraphics = error instanceof Error && /WebGL/i.test(error.message);
  ui.fail(noGraphics ? 'This browser has 3D graphics turned off. Turn on hardware acceleration and reload.' : 'Some of the game did not load. Check your connection and reload.');
});

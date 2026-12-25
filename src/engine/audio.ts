import { clamp, rand } from './math';

const CHORDS = [[50, 57, 62, 65], [43, 58, 62, 67], [45, 55, 61, 64], [50, 57, 62, 65], [46, 58, 62, 65], [43, 55, 58, 62], [45, 57, 61, 67], [38, 57, 62, 65]];
const MELODY = [[77, 0, 76], [74, 0, 70], [73, 76, 0], [74, 0, 0], [77, 79, 77], [74, 0, 70], [69, 73, 76], [74, 0, 0]];
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface Hit {
  freq: number;
  q?: number;
  gain: number;
  decay: number;
  attack?: number;
  at?: number;
  type?: BiquadFilterType;
  to?: number;
}

/** Every sound in the game, made with Web Audio from noise and oscillators. No samples. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private world!: GainNode;
  private muffler!: BiquadFilterNode;
  private hands!: GainNode;
  private room!: ConvolverNode;
  private music!: GainNode;
  private rumble!: GainNode;
  private rumbleTone!: BiquadFilterNode;
  private roar!: GainNode;
  private wind!: GainNode;
  private noise!: AudioBuffer;
  private volume = 0.8;
  private nextBar = 0;
  private bar = 0;
  private nextBeat = 0;
  private wasPull = 0;
  /** 0 to 1: narrows the world to a heartbeat. */
  focus = 0;
  heart = 0;
  journey = 0;
  tunnel = 0;
  /** 1 right after a shot: nothing but the ringing. */
  deaf = 0;
  musicOn = true;

  async start() {
    if (this.ctx) return this.ctx.resume();
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.ratio.value = 8;
    limiter.release.value = 0.18;
    this.master = this.gain(this.volume, limiter);
    limiter.connect(ctx.destination);
    this.world = this.gain(1);
    this.muffler = ctx.createBiquadFilter();
    this.muffler.type = 'lowpass';
    this.muffler.frequency.value = 18000;
    this.world.connect(this.muffler).connect(this.master);
    this.hands = this.gain(1, this.master);
    this.room = ctx.createConvolver();
    this.room.buffer = this.impulse(0.7, 3.2);
    this.room.connect(this.gain(0.32, this.world));

    this.rumbleTone = this.filter('lowpass', 150, 0.4);
    this.rumble = this.gain(0.55, this.world);
    this.loop(0.42).connect(this.rumbleTone).connect(this.rumble);
    const body = this.filter('bandpass', 62, 2.2);
    this.loop(0.6).connect(body).connect(this.gain(0.9, this.rumble));
    this.roar = this.gain(0, this.world);
    this.loop(0.9).connect(this.filter('bandpass', 420, 0.5)).connect(this.roar);
    this.wind = this.gain(0, this.world);
    const whistle = this.filter('bandpass', 700, 9);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    lfo.connect(this.gain(240, whistle.frequency));
    lfo.start();
    this.loop(1).connect(whistle).connect(this.wind);

    this.music = this.gain(0.5);
    const radio = this.filter('bandpass', 950, 0.45);
    this.music.connect(radio).connect(this.world);
    radio.connect(this.gain(0.6, this.room));
    this.nextBar = ctx.currentTime + 0.6;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  pause(paused: boolean) {
    if (paused) void this.ctx?.suspend();
    else void this.ctx?.resume();
  }

  update() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const soft = (p: AudioParam, v: number, k = 0.25) => p.setTargetAtTime(v, t, k);
    soft(this.muffler.frequency, 18000 * (260 / 18000) ** (this.focus * 0.92));
    soft(this.world.gain, (1 - this.focus * 0.45) * (1 - this.deaf), this.deaf > 0.95 ? 0.01 : 0.25);
    soft(this.rumbleTone.frequency, 150 + this.tunnel * 420);
    soft(this.rumble.gain, 0.55 + this.tunnel * 0.5 - this.journey * 0.14);
    soft(this.roar.gain, this.tunnel * 0.34, 0.12);
    soft(this.wind.gain, this.journey * 0.09 + this.tunnel * 0.05, 1);
    soft(this.music.gain, this.musicOn ? 0.5 * (1 - this.journey * 0.72) * (1 - this.tunnel * 0.7) : 0, 0.8);
    if (t > this.nextBar - 0.3) this.playBar();
    if (this.heart > 0.02 && t > this.nextBeat) {
      const rate = 62 + this.heart * 74;
      this.nextBeat = t + 60 / rate;
      this.thump(58, 0.85 * this.heart, 0);
      this.thump(47, 0.6 * this.heart, 0.16 - this.heart * 0.03);
    }
  }

  // The carriage.

  joint(strength: number) {
    const loud = 0.17 * strength * (1 + this.tunnel);
    for (const at of [0, 0.13]) {
      this.hit({ freq: 210 + rand(-20, 20), q: 1.4, gain: loud * (at ? 0.75 : 1), decay: 0.09, at }, this.world);
      this.hit({ freq: 1500, q: 0.8, gain: loud * 0.18, decay: 0.03, at }, this.world);
    }
    if (Math.random() < 0.16) this.creak();
  }

  creak() {
    const { ctx } = this.live() ?? {};
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const f = rand(70, 130);
    osc.frequency.setValueAtTime(f, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(f * rand(0.8, 1.35), ctx.currentTime + 0.5);
    const g = this.gain(0, this.room);
    g.gain.setTargetAtTime(0.05, ctx.currentTime, 0.1);
    g.gain.setTargetAtTime(0, ctx.currentTime + 0.35, 0.08);
    osc.connect(this.filter('bandpass', rand(600, 1100), 7)).connect(g);
    osc.start();
    osc.stop(ctx.currentTime + 0.9);
  }

  clink(speed: number) {
    const g = clamp(speed * 1.6, 0.03, 0.16);
    this.hit({ freq: 900, q: 0.7, gain: g * 0.5, decay: 0.2, attack: 0.05 }, this.world);
    this.bell(rand(2600, 3400), g * 0.35, 0.35, 0.1);
  }

  whistle() {
    const { ctx } = this.live() ?? {};
    if (!ctx) return;
    const t = ctx.currentTime;
    const out = this.gain(0, this.room);
    out.connect(this.gain(0.25, this.world));
    out.gain.setTargetAtTime(0.075, t, 0.25);
    out.gain.setTargetAtTime(0, t + 1.9, 0.5);
    for (const f of [311, 370, 466, 554]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * 0.97, t);
      osc.frequency.linearRampToValueAtTime(f, t + 0.3);
      osc.frequency.linearRampToValueAtTime(f * 0.94, t + 3);
      osc.connect(out);
      osc.start(t);
      osc.stop(t + 4);
    }
  }

  tunnelMouth() {
    this.hit({ freq: 110, q: 0.6, gain: 1.1, decay: 0.7 }, this.world);
    this.hit({ freq: 700, q: 0.5, gain: 0.4, decay: 0.5, attack: 0.04 }, this.world);
  }

  // The revolver.

  grab() {
    this.hit({ freq: 1900, q: 3, gain: 0.3, decay: 0.05 });
    this.hit({ freq: 520, q: 2, gain: 0.35, decay: 0.09, at: 0.015 });
    this.bell(1180, 0.04, 0.18, 0.02);
  }

  setDown() {
    this.hit({ freq: 180, q: 1.2, gain: 0.8, decay: 0.11 });
    this.hit({ freq: 1300, q: 2, gain: 0.25, decay: 0.05, at: 0.01 });
  }

  slide(seconds: number) {
    this.hit({ freq: 420, to: 170, q: 0.9, gain: 0.34, decay: seconds * 0.8, attack: 0.06 });
    this.hit({ freq: 1700, to: 700, q: 1.6, gain: 0.08, decay: seconds * 0.7, attack: 0.05 });
  }

  tick(speed: number) {
    this.hit({ freq: 2500 + speed * 900, q: 5, gain: 0.16 + speed * 0.1, decay: 0.022 });
    this.hit({ freq: 780, q: 3, gain: 0.09, decay: 0.03 });
  }

  latch() {
    this.hit({ freq: 1500, q: 2.5, gain: 0.45, decay: 0.045 });
    this.hit({ freq: 340, q: 1.5, gain: 0.45, decay: 0.09, at: 0.012 });
  }

  cloth() {
    this.hit({ freq: 1400, to: 700, q: 0.5, gain: 0.07, decay: 0.35, attack: 0.14 });
  }

  load(at: number) {
    this.hit({ freq: 1100, q: 3, gain: 0.35, decay: 0.05, at });
    this.hit({ freq: 420, q: 2, gain: 0.4, decay: 0.09, at: at + 0.05 });
    this.bell(1900, 0.03, 0.22, at);
  }

  /** Fingers closing on brass. */
  pinch() {
    this.hit({ freq: 2600, q: 3, gain: 0.09, decay: 0.03 });
    this.bell(2700, 0.012, 0.12, 0);
  }

  /** The cylinder snapped home. */
  shut() {
    this.hit({ freq: 1900, q: 2, gain: 0.6, decay: 0.05 });
    this.hit({ freq: 520, q: 1.6, gain: 0.65, decay: 0.1, at: 0.008 });
    this.hit({ freq: 190, q: 1.2, gain: 0.5, decay: 0.14, at: 0.01 });
    this.bell(1650, 0.04, 0.35, 0.005);
  }

  /** Call while the trigger moves: metal under load, then the two notches of the hammer. */
  strain(pull: number) {
    const before = this.wasPull;
    this.wasPull = pull;
    if (pull <= before) return;
    if (Math.floor(pull * 34) !== Math.floor(before * 34)) {
      this.hit({ freq: rand(900, 1500) + pull * 900, q: 9, gain: 0.05 + pull * 0.09, decay: 0.02 });
      if (Math.random() < pull * 0.7) this.hit({ freq: 240 + pull * 160, q: 12, gain: 0.16 * pull, decay: 0.07 });
    }
    for (const notch of [0.42, 0.8]) if (before < notch && pull >= notch) this.latch();
  }

  click() {
    this.wasPull = 0;
    this.hit({ freq: 2900, q: 1.6, gain: 0.95, decay: 0.03 });
    this.hit({ freq: 1250, q: 3, gain: 0.8, decay: 0.05 });
    this.hit({ freq: 210, q: 1.4, gain: 0.7, decay: 0.08 });
    this.bell(2140, 0.07, 0.3, 0);
  }

  bang() {
    const live = this.live();
    if (!live) return;
    const { ctx, t } = live;
    this.wasPull = 0;
    this.heart = 0;
    this.hit({ freq: 1800, to: 180, q: 0.3, gain: 2.6, decay: 0.32, type: 'lowpass' });
    this.hit({ freq: 90, q: 0.7, gain: 2, decay: 0.4 });
    this.deaf = 1;
    for (const [f, g] of [[4180, 0.05], [6240, 0.022]] as const) {
      const ring = ctx.createOscillator();
      ring.frequency.value = f;
      const out = this.gain(0, this.master);
      out.gain.setTargetAtTime(g, t + 0.12, 0.05);
      out.gain.setTargetAtTime(0, t + 1.6, 1.5);
      ring.connect(out);
      ring.start(t);
      ring.stop(t + 9);
    }
  }

  // People.

  breathe(inward: boolean, gain = 0.1, seconds = 1) {
    this.hit({ freq: inward ? 900 : 620, to: inward ? 1500 : 380, q: 0.8, gain, decay: seconds * 0.45, attack: seconds * 0.45 });
  }

  // Menus.

  paper() {
    this.hit({ freq: 3200, to: 1700, q: 0.6, gain: 0.12, decay: 0.12, attack: 0.02 });
  }

  stamp() {
    this.hit({ freq: 120, q: 0.9, gain: 1.3, decay: 0.13 });
    this.hit({ freq: 900, q: 1, gain: 0.35, decay: 0.04 });
  }

  // Building blocks.

  private live() {
    return this.ctx && this.ctx.state === 'running' ? { ctx: this.ctx, t: this.ctx.currentTime } : null;
  }

  private gain(value: number, to?: AudioNode | AudioParam) {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    if (to) g.connect(to as AudioNode);
    return g;
  }

  private filter(type: BiquadFilterType, frequency: number, q: number) {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  private loop(rate: number) {
    const source = this.ctx!.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.playbackRate.value = rate;
    source.start(0, Math.random() * 3);
    return source;
  }

  private hit({ freq, to, q = 1, gain, decay, attack = 0.001, at = 0, type = 'bandpass' }: Hit, out: AudioNode | undefined = this.hands) {
    const live = this.live();
    if (!live) return;
    const t = live.t + at;
    const source = live.ctx.createBufferSource();
    source.buffer = this.noise;
    const f = this.filter(type, freq, q);
    if (to) {
      f.frequency.setValueAtTime(freq, t);
      f.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
    }
    const g = this.gain(0, out);
    g.connect(this.room);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.setTargetAtTime(0, t + attack, decay / 2.5);
    source.connect(f).connect(g);
    source.start(t, Math.random() * 3);
    source.stop(t + attack + decay * 3);
  }

  private bell(freq: number, gain: number, decay: number, at: number) {
    const live = this.live();
    if (!live) return;
    const t = live.t + at;
    for (const [ratio, level] of [[1, 1], [2.76, 0.45], [5.4, 0.2]] as const) {
      const osc = live.ctx.createOscillator();
      osc.frequency.value = freq * ratio;
      const g = this.gain(0, this.room);
      g.gain.setValueAtTime(gain * level, t);
      g.gain.setTargetAtTime(0, t, decay / 3 / ratio ** 0.4);
      osc.connect(g);
      osc.start(t);
      osc.stop(t + decay * 2);
    }
  }

  private thump(freq: number, gain: number, at: number) {
    const live = this.live();
    if (!live) return;
    const t = live.t + at;
    const osc = live.ctx.createOscillator();
    osc.frequency.setValueAtTime(freq * 1.5, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.7, t + 0.14);
    const g = this.gain(0, this.master);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.012);
    g.gain.setTargetAtTime(0, t + 0.03, 0.05);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + 0.4);
  }

  /** A slow waltz on a tired piano. It loses notes as the train nears the last stop. */
  private playBar() {
    const beat = 60 / (76 - this.journey * 14);
    const start = this.nextBar;
    const i = this.bar++ % CHORDS.length;
    const chord = CHORDS[i]!;
    this.nextBar += beat * 3;
    if (!this.musicOn) return;
    const keep = 1 - this.journey * 0.62;
    this.key(chord[0]!, start, 0.4, 2.6);
    for (const b of [1, 2]) if (Math.random() < keep) for (const n of chord.slice(1)) this.key(n, start + beat * b + rand(0, 0.025), 0.11, 0.7);
    MELODY[i]!.forEach((n, b) => {
      if (n && Math.random() < keep * 0.85) this.key(n, start + beat * b + rand(0, 0.04), 0.24, 1.8);
    });
  }

  private key(midi: number, at: number, gain: number, decay: number) {
    const ctx = this.ctx!;
    const f = hz(midi) * (1 + Math.sin(at * 0.9) * 0.003);
    for (const [ratio, level] of [[1, 1], [2.003, 0.4], [3.01, 0.16], [4.03, 0.06]] as const) {
      const osc = ctx.createOscillator();
      osc.frequency.value = f * ratio;
      const g = this.gain(0, this.music);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(gain * level, at + 0.008);
      g.gain.setTargetAtTime(0, at + 0.01, decay / 2.6 / ratio ** 0.6);
      osc.connect(g);
      osc.start(at);
      osc.stop(at + decay * 2);
    }
  }

  private impulse(seconds: number, power: number) {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** power;
    }
    return buffer;
  }
}

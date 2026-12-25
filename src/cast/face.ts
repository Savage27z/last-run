import * as THREE from 'three';
import { damp, rand } from '../engine/math';

type Weights = Record<string, number>;
const both = (name: string, v: number): Weights => ({ [`${name}Left`]: v, [`${name}Right`]: v });

export const EXPRESSIONS = {
  neutral: { ...both('MouthPress', 0.12) },
  wary: { ...both('BrowDown', 0.35), ...both('EyeSquint', 0.3), ...both('MouthPress', 0.4) },
  fear: { BrowInnerUp: 0.85, ...both('BrowOuterUp', 0.25), ...both('EyeWide', 0.5), ...both('MouthStretch', 0.45), ...both('MouthFrown', 0.35), JawOpen: 0.06 },
  dread: { BrowInnerUp: 1, ...both('BrowDown', 0.3), ...both('EyeBlink', 0.9), ...both('EyeSquint', 0.7), ...both('CheekSquint', 0.5), ...both('MouthPress', 0.8), ...both('MouthStretch', 0.4), MouthRollLower: 0.4 },
  resolve: { ...both('BrowDown', 0.55), ...both('EyeSquint', 0.35), ...both('MouthPress', 0.7), MouthShrugLower: 0.25 },
  relief: { BrowInnerUp: 0.55, ...both('EyeBlink', 0.45), JawOpen: 0.2, ...both('MouthSmile', 0.18) },
  smirk: { MouthSmileLeft: 0.6, MouthSmileRight: 0.2, ...both('CheekSquint', 0.3), BrowOuterUpRight: 0.4, ...both('EyeSquint', 0.25) },
  grief: { BrowInnerUp: 0.8, ...both('MouthFrown', 0.6), ...both('EyeBlink', 0.3), MouthShrugLower: 0.35 },
  cold: { ...both('EyeBlink', 0.16), ...both('MouthFrown', 0.2), ...both('MouthPress', 0.3) },
  shock: { ...both('EyeWide', 0.9), BrowInnerUp: 0.7, ...both('BrowOuterUp', 0.5), JawOpen: 0.3 },
} satisfies Record<string, Weights>;
export type Expression = keyof typeof EXPRESSIONS;

const VISEMES = ['AA_VI_10_aa', 'AA_VI_11_E', 'AA_VI_13_O', 'AA_VI_14_U', 'AA_VI_01_PP', 'AA_VI_02_FF'];

/** Drives the 35 facial blendshapes: expression, blinking, speech, swallowing and small twitches. */
export class Face {
  expression: Expression = 'neutral';
  /** Extra weight of `fear` over the expression, 0 to 1. */
  stress = 0;
  /** Blinks per second when calm. */
  blinkRate = 0.24;
  lidDrop = 0;
  /** 0 to 1 while a swallow travels down the throat. */
  swallow = 0;
  private index = new Map<string, number>();
  private now: Float64Array;
  private influences: number[];
  private blink = 0;
  private nextBlink = 1;
  private double = false;
  private speech = 0;
  private syllable = 0;
  private viseme = 0;
  private nextSwallow = rand(3, 9);
  private twitch: { key: string; left: number } = { key: '', left: 0 };

  constructor(meshes: THREE.Mesh[]) {
    const dictionary = meshes[0]?.morphTargetDictionary ?? {};
    for (const [name, i] of Object.entries(dictionary)) this.index.set(name.replace(/^AK_\d+_/, ''), i);
    this.influences = meshes[0]?.morphTargetInfluences ?? [];
    for (const mesh of meshes) mesh.morphTargetInfluences = this.influences;
    this.now = new Float64Array(this.influences.length);
  }

  speak(seconds: number) {
    this.speech = seconds;
  }

  blinkNow() {
    this.nextBlink = 0;
  }

  update(dt: number) {
    const goal = new Float64Array(this.now.length);
    const add = (weights: Weights, k: number) => {
      for (const [name, value] of Object.entries(weights)) {
        const i = this.index.get(name);
        if (i !== undefined) goal[i]! += value * k;
      }
    };
    add(EXPRESSIONS[this.expression], 1 - this.stress * 0.35);
    add(EXPRESSIONS.fear, this.stress * 0.55);

    this.twitch.left -= dt;
    if (this.twitch.left < -rand(1, 6) / (0.4 + this.stress)) {
      const options = ['CheekSquintLeft', 'EyeSquintRight', 'MouthStretchLeft', 'BrowDownRight', 'NoseSneerLeft', 'MouthPressRight'];
      this.twitch = { key: options[Math.floor(Math.random() * options.length)]!, left: rand(0.08, 0.35) };
    }
    if (this.twitch.left > 0) add({ [this.twitch.key]: 0.22 + this.stress * 0.4 }, 1);

    if (this.speech > 0) {
      this.speech -= dt;
      this.syllable -= dt;
      if (this.syllable <= 0) {
        this.syllable = rand(0.07, 0.16);
        this.viseme = Math.floor(Math.random() * VISEMES.length);
      }
      const i = this.index.get(VISEMES[this.viseme]!);
      if (i !== undefined) goal[i]! += 0.55;
    }

    this.nextSwallow -= dt * (1 + this.stress * 1.6);
    if (this.nextSwallow < 0) this.nextSwallow = rand(6, 14);
    this.swallow = this.nextSwallow < 0.7 && this.speech <= 0 ? Math.sin((1 - this.nextSwallow / 0.7) * Math.PI) : 0;
    add({ ...both('MouthPress', 0.8), MouthRollLower: 0.3, MouthShrugLower: 0.35 }, this.swallow);

    for (let i = 0; i < goal.length; i++) this.now[i] = damp(this.now[i]!, goal[i]!, this.speech > 0 ? 18 : 7, dt);

    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blink = 1;
      this.nextBlink = this.double ? 0.24 : rand(0.4, 1.6) / (this.blinkRate * (1 + this.stress * 1.4));
      this.double = !this.double && Math.random() < 0.18;
    }
    this.blink = Math.max(0, this.blink - dt * 6.5);
    const shut = Math.sin(Math.min(1, this.blink * 1.25) * Math.PI) ** 0.7;

    for (let i = 0; i < goal.length; i++) this.influences[i] = Math.min(1, Math.max(0, this.now[i]!));
    for (const side of ['EyeBlinkLeft', 'EyeBlinkRight']) {
      const i = this.index.get(side);
      if (i !== undefined) this.influences[i] = Math.min(1, Math.max(this.influences[i]! + this.lidDrop, shut || 0));
    }
  }
}

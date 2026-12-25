export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  volume: number;
  sensitivity: number;
  quality: Quality;
  subtitles: boolean;
  calmLights: boolean;
}

export interface Record_ {
  rides: number;
  survived: number;
  longest: number;
}

const DEFAULTS: Settings = { volume: 0.8, sensitivity: 1, quality: matchMedia('(pointer: coarse)').matches ? 'low' : 'medium', subtitles: true, calmLights: false };
const NO_RIDES: Record_ = { rides: 0, survived: 0, longest: 0 };

function read<T extends object>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? '{}') };
  } catch {
    return { ...fallback };
  }
}

function write(key: string, value: object) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows can refuse storage. The game still plays, it just will not remember.
  }
}

export const settings = read('last-stop.settings', DEFAULTS);
export const saveSettings = () => write('last-stop.settings', settings);
export const record = read('last-stop.record', NO_RIDES);
export const saveRecord = () => write('last-stop.record', record);

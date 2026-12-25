/** A mulberry32 generator whose whole state is one uint32, so it can live inside a saved or networked game state. */
export type RngState = number;

export function seedRng(seed: number | string): RngState {
  if (typeof seed === 'number') return seed >>> 0;
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash = Math.imul(hash ^ seed.charCodeAt(i), 0x01000193);
  }
  return hash >>> 0;
}

export function nextUint32(state: RngState): [value: number, next: RngState] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [(t ^ (t >>> 14)) >>> 0, next];
}

/** Uniform integer in [0, max). Rejects the uneven tail, so there is no modulo bias. */
export function nextInt(state: RngState, max: number): [value: number, next: RngState] {
  if (!Number.isInteger(max) || max < 1 || max > 2 ** 32) {
    throw new RangeError(`max must be an integer from 1 to 2^32, got ${max}`);
  }
  const limit = 2 ** 32 - (2 ** 32 % max);
  let [value, next] = nextUint32(state);
  while (value >= limit) [value, next] = nextUint32(next);
  return [value % max, next];
}

import { describe, expect, it } from 'vitest';
import { nextInt, nextUint32, seedRng } from '../src/game';

describe('rng', () => {
  it('repeats the same sequence for the same seed', () => {
    const run = (seed: number | string) => {
      let state = seedRng(seed);
      return Array.from({ length: 50 }, () => {
        let value: number;
        [value, state] = nextUint32(state);
        return value;
      });
    };
    expect(run('night train')).toEqual(run('night train'));
    expect(run(7)).toEqual(run(7));
    expect(run('night train')).not.toEqual(run('night trail'));
  });

  it.each([2, 3, 4, 6, 8])('is uniform over %i outcomes', (max) => {
    const draws = 120_000;
    const counts = new Array<number>(max).fill(0);
    let state = seedRng(1234);
    for (let i = 0; i < draws; i++) {
      let value: number;
      [value, state] = nextInt(state, max);
      counts[value]!++;
    }
    const expected = draws / max;
    const chiSquare = counts.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
    expect(chiSquare).toBeLessThan(27);
  });

  it.each([0, -1, 1.5, NaN])('rejects a max of %s', (max) => {
    expect(() => nextInt(1, max)).toThrow(RangeError);
  });
});

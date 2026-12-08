import {describe, expect, it} from 'vitest';
import {niceTicks, stepDecimals} from './scale';

describe('niceTicks', () => {
  it('starts at zero for positive values and leaves room above the largest', () => {
    expect(niceTicks(0.2, 0.49)).toEqual([0, 0.2, 0.4, 0.6]);
  });

  it('spans both sides of zero when values have mixed signs', () => {
    const ticks = niceTicks(-0.29, 0.28);
    expect(ticks).toContain(0);
    expect(ticks[0]).toBeLessThanOrEqual(-0.29);
    expect(ticks.at(-1)!).toBeGreaterThanOrEqual(0.28);
  });

  it('ends at zero for negative values', () => {
    const ticks = niceTicks(-0.29, -0.26);
    expect(ticks.at(-1)).toBe(0);
    expect(ticks[0]).toBeLessThan(-0.29);
  });

  it('uses even steps and survives an empty or flat range', () => {
    const ticks = niceTicks(0, 1.6);
    const steps = ticks.slice(1).map((tick, i) => Number((tick - ticks[i]).toFixed(10)));
    expect(new Set(steps).size).toBe(1);
    expect(niceTicks(0, 0).length).toBeGreaterThan(1);
  });
});

describe('stepDecimals', () => {
  it('counts the decimals a step needs', () => {
    expect(stepDecimals(5)).toBe(0);
    expect(stepDecimals(0.5)).toBe(1);
    expect(stepDecimals(0.25)).toBe(2);
    expect(stepDecimals(0.05)).toBe(2);
  });
});

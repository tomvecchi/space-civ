import { describe, expect, it } from 'vitest';
import { AU_KM } from './coordinates';
import {
  BRACHISTOCHRONE_ACCELERATIONS_G,
  brachistochroneLeg,
  brachistochroneTable,
  formatDeltaV,
  formatDuration,
  lightTimeS,
  separationAU,
  SPEED_OF_LIGHT_M_S,
  STANDARD_GRAVITY_M_S2,
} from './brachistochrone';

const AU_M = AU_KM * 1000;

describe('brachistochrone legs', () => {
  /**
   * The whole table lives in the non-relativistic regime except its top-right corner, so the
   * closed Newtonian forms T = 2√(d/a) and Δv = 2√(a·d) are the real check on the hyperbolic
   * algebra — if the relativistic expressions don't collapse onto these, something is wrong.
   */
  it.each([
    [1, 0.01],
    [5, 0.1],
    [30, 1],
  ])('matches the Newtonian form at %s AU and %s g', (distanceAU, accelerationG) => {
    const distanceM = distanceAU * AU_M;
    const a = accelerationG * STANDARD_GRAVITY_M_S2;
    const leg = brachistochroneLeg(distanceM, accelerationG);
    // As ratios, not absolutes: the relativistic result is *supposed* to drift from the Newtonian
    // one, by O(v²/c²) — about 6e-5 on the 30 AU / 1 g row, which peaks at 0.022c.
    expect(leg.travelTimeS / (2 * Math.sqrt(distanceM / a))).toBeCloseTo(1, 3);
    expect(leg.deltaVMS / (2 * Math.sqrt(a * distanceM))).toBeCloseTo(1, 3);
  });

  /** Sanity anchor anyone can check by hand: 1 g to Mars at a typical ~0.5 AU gets quoted as "about two days". */
  it('puts a 1 g hop across 0.5 AU at a couple of days', () => {
    const leg = brachistochroneLeg(0.5 * AU_M, 1);
    expect(leg.travelTimeS / 86_400).toBeGreaterThan(1.8);
    expect(leg.travelTimeS / 86_400).toBeLessThan(2.2);
  });

  it('never exceeds c, however hard the burn', () => {
    for (const distanceAU of [1, 100, 10_000, 1e6]) {
      const leg = brachistochroneLeg(distanceAU * AU_M, 10);
      expect(leg.peakSpeedMS).toBeLessThan(SPEED_OF_LIGHT_M_S);
      expect(leg.peakSpeedFractionC).toBeLessThan(1);
    }
  });

  /** Time dilation only ever shortens the trip as felt aboard, and the coordinate time is the one that can't beat light. */
  it('keeps ship time under coordinate time, and coordinate time over light-time', () => {
    for (const distanceAU of [0.1, 40, 5000]) {
      for (const g of BRACHISTOCHRONE_ACCELERATIONS_G) {
        const leg = brachistochroneLeg(distanceAU * AU_M, g);
        expect(leg.shipTimeS).toBeLessThanOrEqual(leg.travelTimeS);
        expect(leg.travelTimeS).toBeGreaterThan(lightTimeS(distanceAU));
      }
    }
  });

  /** A relativistic rocket's Δv is rapidity, which is unbounded — a 10 g crossing of 10,000 AU needs more than c's worth. */
  it('reports rapidity, not coordinate velocity, once the burn goes relativistic', () => {
    const leg = brachistochroneLeg(10_000 * AU_M, 10);
    expect(leg.peakSpeedFractionC).toBeGreaterThan(0.8);
    expect(leg.deltaVMS).toBeGreaterThan(2 * SPEED_OF_LIGHT_M_S);
  });

  /** The small-k branch of `acosh1p`: at 0.01 g over 0.001 AU, k ≈ 1e-16, where `Math.acosh(1 + k)` returns visible garbage. */
  it('stays accurate at the tiny separations a moon system produces', () => {
    const distanceM = 1e-4 * AU_M;
    const a = 0.01 * STANDARD_GRAVITY_M_S2;
    const leg = brachistochroneLeg(distanceM, 0.01);
    expect(leg.deltaVMS / (2 * Math.sqrt(a * distanceM))).toBeCloseTo(1, 9);
    expect(leg.shipTimeS / leg.travelTimeS).toBeCloseTo(1, 9);
  });

  it('degenerates gracefully when both ends are the same object', () => {
    const leg = brachistochroneLeg(0, 1);
    expect(leg.travelTimeS).toBe(0);
    expect(leg.deltaVMS).toBe(0);
    expect(leg.peakSpeedMS).toBe(0);
  });

  it('gets faster and thirstier as the drive gets stronger', () => {
    const table = brachistochroneTable(20);
    expect(table).toHaveLength(BRACHISTOCHRONE_ACCELERATIONS_G.length);
    for (let i = 1; i < table.length; i++) {
      expect(table[i].travelTimeS).toBeLessThan(table[i - 1].travelTimeS);
      expect(table[i].deltaVMS).toBeGreaterThan(table[i - 1].deltaVMS);
    }
  });
});

describe('separation', () => {
  it('is the straight-line distance between two heliocentric points', () => {
    expect(separationAU({ x: 3, y: 0, z: 0 }, { x: 0, y: 4, z: 0 })).toBeCloseTo(5, 12);
    expect(separationAU({ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3 })).toBe(0);
  });
});

describe('formatting', () => {
  it('picks a unit that leaves the value readable', () => {
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(90)).toBe('1.5 min');
    expect(formatDuration(7200)).toBe('2.0 h');
    expect(formatDuration(86_400 * 3.5)).toBe('3.5 d');
    expect(formatDuration(365.25 * 86_400 * 12)).toBe('12 yr');
    expect(formatDuration(0)).toBe('0 s');
  });

  it('switches Δv to fractions of c once km/s stops meaning anything', () => {
    expect(formatDeltaV(12_340)).toBe('12.3 km/s');
    expect(formatDeltaV(4_560_000)).toBe('4,560 km/s');
    expect(formatDeltaV(SPEED_OF_LIGHT_M_S)).toBe('1.00 c');
  });
});

import { describe, expect, it } from 'vitest';
import { LAND_CELL_M, landscapeParameters, TOWN_SPACING_M, townFraction } from './landscape';

const OPTIONS = { densityPerKm2: 5_000, seed: 42 };
const small = landscapeParameters({ lengthM: 2_000, widthM: 200, periodic: false }, OPTIONS);
const large = landscapeParameters({ lengthM: 200_000, widthM: 20_000, periodic: false }, OPTIONS);

describe('landscapeParameters', () => {
  it('keeps cells a fixed size on the ground, however big the strip', () => {
    expect(small.acrossCells).toBeCloseTo(200 / LAND_CELL_M);
    expect(large.acrossCells).toBeCloseTo(20_000 / LAND_CELL_M);
    expect(large.alongCells).toBeCloseTo(200_000 / LAND_CELL_M);
  });

  it('keeps towns, woods and lakes a fixed size too, so a bigger habitat has more of them rather than bigger ones', () => {
    // A hundred times longer and wider: ten thousand times the town lattice cells to put towns in.
    const latticeCells = (p: typeof small): number => p.featuresAlong[0] * p.featuresAcross[0];
    expect(latticeCells(large) / latticeCells(small)).toBeCloseTo(10_000);
    expect(large.featuresAcross[0]).toBeCloseTo(20_000 / TOWN_SPACING_M);
  });

  it('runs one river the whole length, narrow on a big strip and never more than a slice of a small one', () => {
    expect(large.riverCycles).toEqual(small.riverCycles);
    // Half-widths in −1…1 across units: 30 m of a 10 km half-strip, but capped on a 100 m one.
    expect(large.riverHalfWidth).toBeCloseTo(30 / 10_000);
    expect(small.riverHalfWidth).toBeCloseTo(0.075);
  });

  it('closes a ring on whole numbers, so cells and features meet at the seam', () => {
    const ring = landscapeParameters({ lengthM: 6_283.19, widthM: 196, periodic: true }, OPTIONS);
    expect(Number.isInteger(ring.alongCells)).toBe(true);
    expect(ring.featuresAlong.every(Number.isInteger)).toBe(true);
    expect(ring.riverCycles.every(Number.isInteger)).toBe(true);
  });

  it('copes with a megastructure: a Bishop ring is millions of cells round, still well inside float precision', () => {
    const bishop = landscapeParameters({ lengthM: 2 * Math.PI * 1_000_000, widthM: 500_000, periodic: true }, OPTIONS);
    expect(bishop.alongCells).toBeGreaterThan(600_000);
    // The shader works in float32: 2^24 is where whole numbers stop being exact.
    expect(bishop.alongCells).toBeLessThan(2 ** 24);
  });
});

describe('townFraction', () => {
  it('grows with density, from none to about half', () => {
    expect(townFraction(40)).toBe(0);
    expect(townFraction(30_000)).toBeCloseTo(0.5);
    expect(townFraction(15_000)).toBeGreaterThan(townFraction(1_000));
  });
});

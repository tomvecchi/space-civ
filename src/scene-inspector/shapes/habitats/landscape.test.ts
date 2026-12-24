import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CLOUD_MIN_CEILING_M,
  cloudyStrips,
  hasClouds,
  LAND_BIOMES,
  LAND_CELL_M,
  LAND_LAYOUTS,
  landBiome,
  landLayout,
  landMaterial,
  landscapeParameters,
  TOWN_SPACING_M,
  townFraction,
  varyLandByHull,
  type LandBiome,
  type LandLayout,
  type LandscapeParameters,
} from './landscape';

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

describe('landLayout', () => {
  it('rolls every layout across enough habitats, the unplanned scatter most often', () => {
    const counts = new Map<LandLayout, number>();
    for (let seed = 0; seed < 4_000; seed++) counts.set(landLayout(seed), (counts.get(landLayout(seed)) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual([...LAND_LAYOUTS].sort());
    const most = [...counts.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
    expect(most[0]).toBe('scattered');
  });

  it('is the same for the same seed, and scattered when none is asked for', () => {
    expect(landLayout(1234)).toBe(landLayout(1234));
    expect(small.layout).toBe('scattered');
    expect(landscapeParameters({ lengthM: 2_000, widthM: 200, periodic: false }, { ...OPTIONS, layout: 'patchwork' }).layout).toBe('patchwork');
  });

  it('leaves how much is town to the density, whatever the layout', () => {
    const fraction = (layout: LandLayout): number =>
      landscapeParameters({ lengthM: 2_000, widthM: 200, periodic: false }, { ...OPTIONS, layout }).urbanFraction;
    for (const layout of LAND_LAYOUTS) expect(fraction(layout)).toBe(townFraction(OPTIONS.densityPerKm2));
  });
});

describe('layout water', () => {
  const strip = { lengthM: 20_000, widthM: 2_000, periodic: true };
  const of = (layout: LandLayout, extra = {}) => landscapeParameters(strip, { ...OPTIONS, layout, ...extra });

  it("broadens a riverside city's river, natural or equatorial", () => {
    expect(of('riverside').riverHalfWidth).toBeCloseTo(3 * of('scattered').riverHalfWidth);
    const equatorial = { water: 'equatorial' as const, curvatureRadiusM: 4_000 };
    expect(of('riverside', equatorial).riverHalfWidth).toBeGreaterThan(of('scattered', equatorial).riverHalfWidth);
  });

  it('never lets a riverside river take over a narrow strip', () => {
    const narrow = landscapeParameters({ lengthM: 2_000, widthM: 200, periodic: false }, { ...OPTIONS, layout: 'riverside' });
    expect(narrow.riverHalfWidth).toBeLessThanOrEqual(0.2);
  });

  it("straightens a patchwork's river into a canal, and leaves the others winding", () => {
    expect(of('patchwork').riverMeander).toBe(0);
    expect(of('banded').riverMeander).toBe(of('scattered').riverMeander);
    expect(of('scattered').riverMeander).toBeGreaterThan(0);
  });
});

describe('landBiome', () => {
  it('rolls every biome across enough habitats, temperate most often', () => {
    const counts = new Map<LandBiome, number>();
    for (let seed = 0; seed < 4_000; seed++) counts.set(landBiome(seed), (counts.get(landBiome(seed)) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual([...LAND_BIOMES].sort());
    expect([...counts.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0]).toBe('temperate');
  });

  it('rolls each hull of a complex separately', () => {
    const hulls = (seed: number) => Array.from({ length: 8 }, (_, hull) => landBiome(seed, hull));
    const mixed = Array.from({ length: 50 }, (_, seed) => new Set(hulls(seed)).size > 1).filter(Boolean).length;
    expect(mixed).toBeGreaterThan(45);
    expect(landBiome(77)).toBe(landBiome(77, 0));
  });
});

describe('varyLandByHull', () => {
  const strip = { lengthM: 2_000, widthM: 200, periodic: true };
  const hullOf = (biome?: LandBiome) => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BufferGeometry(), landMaterial(strip, { ...OPTIONS, layout: 'banded', biome })));
    return root;
  };
  const landOf = (root: THREE.Object3D) => ((root.children[0] as THREE.Mesh).material as THREE.Material).userData.landscape as LandscapeParameters;

  it('leaves the first hull alone and gives every other its own seed, keeping the layout', () => {
    const first = hullOf('boreal');
    expect(varyLandByHull(first, 0)).toEqual([]);
    const copy = first.clone(true);
    const made = varyLandByHull(copy, 3);
    expect(made).toHaveLength(1);
    expect(landOf(copy).seed).not.toBe(landOf(first).seed);
    expect(landOf(copy).layout).toBe('banded');
    expect(landOf(copy).biome).toBe(landBiome(OPTIONS.seed, 3));
  });

  it("re-rolls the biome only where the original's was rolled", () => {
    const copy = hullOf().clone(true);
    varyLandByHull(copy, 2);
    expect(landOf(copy).biome).toBe('temperate');
  });
});

describe('water biomes', () => {
  it("deepen a sphere's equatorial river into a sea, where the land can't hold one", () => {
    const strip = { lengthM: 25_000, widthM: 6_000, periodic: true };
    const equatorial = { ...OPTIONS, water: 'equatorial' as const, curvatureRadiusM: 4_000 };
    const dry = landscapeParameters(strip, { ...equatorial, biome: 'temperate' }).riverHalfWidth;
    expect(landscapeParameters(strip, { ...equatorial, biome: 'archipelago' }).riverHalfWidth).toBeGreaterThan(3 * dry);
  });

  it('leave a natural river as it is', () => {
    const strip = { lengthM: 20_000, widthM: 2_000, periodic: true };
    expect(landscapeParameters(strip, { ...OPTIONS, biome: 'skerries' }).riverHalfWidth).toBe(
      landscapeParameters(strip, { ...OPTIONS, biome: 'temperate' }).riverHalfWidth,
    );
  });
});

describe('interior clouds', () => {
  it('need a couple of kilometres of headroom', () => {
    expect(hasClouds(CLOUD_MIN_CEILING_M)).toBe(true);
    expect(hasClouds(CLOUD_MIN_CEILING_M - 1)).toBe(false);
  });

  it('cover the run of levels from the first with the headroom to the last', () => {
    expect(cloudyStrips([300, 300, 300])).toBeUndefined();
    expect(cloudyStrips([300, 300, 4_000])).toEqual([2, 2]);
    expect(cloudyStrips([2_500, 2_500, 6_000])).toEqual([0, 2]);
  });
});

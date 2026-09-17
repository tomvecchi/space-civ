import { describe, expect, it } from 'vitest';
import { asteroidComposition, G0, maxSpinRadiusM, maxUsefulSpinRadiusM } from './asteroidComposition';
import {
  comfortSpinRadiusM,
  DECK_MIN_GRAVITY_FRACTION,
  DECK_SPACING_M,
  INTERNAL_LOAD_KG_PER_M2,
  MULTI_LEVEL_PROBABILITY,
  ROTATING_DENSITY_FLOOR_PER_KM2,
  ROTATING_DENSITY_LOG_SIGMA,
  ROTATING_DENSITY_REFERENCE_AREA_KM2,
  ROTATING_DENSITY_REFERENCE_PER_KM2,
  ROTATING_GEOMETRY,
  SHIELDING_KG_PER_M2,
} from './habitatCatalog';
import {
  buildsMultiLevel,
  habitatRadiatingCapacityWPerM2,
  MIN_MULTI_LEVEL_RADIUS_M,
  massBudgetSpinRadiusM,
  ringStructuralMassKgPerM2,
  rotatingFloorAreaM2,
  rotatingMassBreakdownKg,
  rotatingMedianDensityPerKm2,
  rotatingPopulationDensity,
  rotatingSpinRadiusM,
  terrariumGravity,
  zeroGOccupancy,
  zeroGThermalLoad,
} from './habitatSizing';
import {
  HABITAT_GROUPS,
  HABITAT_LABEL,
  HABITAT_TYPE_INDEX,
  HABITAT_TYPE_ORDER,
  type HabitatType,
  ROTATING_DENSITY_MAX_PER_KM2,
  ROTATING_DENSITY_MIN_PER_KM2,
  ZEROG_OCCUPANCY_FLOOR,
  ZEROG_OCCUPANCY_REFERENCE_RADIUS_M,
  ZEROG_THERMAL_LOAD_MAX,
  ZEROG_THERMAL_LOAD_MIN,
} from './habitatCatalog';
import { habitatMetrics } from './habitatSizing';
import { classifyMinorPlanet } from './minorPlanetClassification';
import {
  accessibilityCost,
  generateHabitat,
  hohmannTransitYears,
  transferDeltaVKmS,
  undevelopedFraction,
} from './proceduralHabitat';
import { HABITAT_FAMILY, HABITAT_VOCATION } from './habitatCatalog';
import type { SimplifiedSpectralType } from './proceduralSpectralType';

/**
 * These pin the implementation against the worked numbers in notes/sizing.md and
 * notes/distribution.md. Those documents are the specification for this whole subsystem, so a
 * failure here means the code and the design notes have drifted apart — worth resolving in the
 * notes first, then the code.
 */

describe('material ceilings', () => {
  it('reproduces the two tier r_max values from sizing.md', () => {
    // "Fiber-tier ... r_max ≈ 90–95 km" and "Metal-tier (Fe-Ni) ... r_max ≈ 1.96 km".
    expect(maxSpinRadiusM('fiber') / 1000).toBeCloseTo(90.6, 1);
    expect(maxSpinRadiusM('metal') / 1000).toBeCloseTo(1.96, 2);
  });
});

describe('spin-comfort floor', () => {
  it('puts the 1 g / 2 rpm floor at 224 m', () => {
    expect(comfortSpinRadiusM(G0)).toBeCloseTo(224, 0);
  });

  /**
   * distribution.md's minimum-host-diameter table, recomputed here through the same mass budget
   * the generator's gate uses. Densities are that table's own representative bulk values (C-type
   * 1.56, S-type 2.48 g/cm³); the generator derives density from its porosity model instead, so
   * this checks the shared formula rather than the generator's exact per-object numbers.
   *
   * These sit ~5-8% above the shielding-only figures the table was originally built from, because
   * the budget now also carries INTERNAL_LOAD_KG_PER_M2 on every floor. Structure is *not* what
   * moves them — at a 224 m hull it is under a third of a percent of the shielding (asserted
   * below), which is exactly the regime notes/sizing.md called a rounding error.
   */
  it.each([
    ['stanfordTorus', 1560, 140],
    ['bernalSphere', 1560, 207],
    ['kalpana', 1560, 222],
    ['hempsell', 1560, 233],
    ['diskworld', 1560, 167],
    ['stanfordTorus', 2480, 120],
    ['bernalSphere', 2480, 177],
  ] as const)('puts %s on a %d kg/m³ host at ~%d m', (type, bulkDensity, expectedDiameterM) => {
    const geometry = ROTATING_GEOMETRY[type];
    const budget = rotatingMassBreakdownKg(geometry, comfortSpinRadiusM(G0), maxSpinRadiusM('fiber'), false);
    const diameterM = 2 * ((3 * budget.totalKg) / (4 * Math.PI * bulkDensity)) ** (1 / 3);
    expect(diameterM).toBeCloseTo(expectedDiameterM, -0.5);
    // Structure is negligible this small — the floor is still a shielding-and-soil budget.
    expect(budget.structuralKg / budget.shieldingKg).toBeLessThan(0.005);
    // ...and the shielding term alone still round-trips back to exactly the 224 m floor.
    expect(massBudgetSpinRadiusM(budget.shieldingKg, geometry.shieldedCoefficient, 1)).toBeCloseTo(224, 0);
  });

  it('pushes O\'Neills up by 2^(1/3) because they are built in matched pairs', () => {
    const geometry = ROTATING_GEOMETRY.oneillClassic;
    const perHull = rotatingMassBreakdownKg(geometry, comfortSpinRadiusM(G0), maxSpinRadiusM('fiber'), false).totalKg;
    const diameterM = 2 * ((3 * perHull * 2) / (4 * Math.PI * 1560)) ** (1 / 3);
    expect(diameterM).toBeCloseTo(372, -0.5);
  });
});

describe('structural mass', () => {
  /** The defining property: a hull's structure weighs exactly as much as the payload it carries at r_max/2 — notes/sizing.md's "material is being wasted" point, and the Limiting factor row's threshold. */
  it.each(['fiber', 'metal'] as const)('costs one payload of structure at half %s r_max', (tier) => {
    const maxRadiusM = maxSpinRadiusM(tier);
    const radiusM = maxRadiusM / 2;
    expect(ringStructuralMassKgPerM2(SHIELDING_KG_PER_M2, radiusM, radiusM, maxRadiusM)).toBeCloseTo(
      SHIELDING_KG_PER_M2,
      6,
    );
  });

  it('is a rounding error on a small hull and dominant near the ceiling', () => {
    const maxRadiusM = maxSpinRadiusM('fiber');
    const share = (fraction: number) => {
      const radiusM = maxRadiusM * fraction;
      return ringStructuralMassKgPerM2(SHIELDING_KG_PER_M2, radiusM, radiusM, maxRadiusM) / SHIELDING_KG_PER_M2;
    };
    expect(share(0.1)).toBeCloseTo(1 / 9, 6);
    expect(share(0.5)).toBeCloseTo(1, 6);
    expect(share(0.9)).toBeCloseTo(9, 6);
  });

  it('diverges at the material ceiling, so nothing is ever built there', () => {
    const maxRadiusM = maxSpinRadiusM('metal');
    expect(ringStructuralMassKgPerM2(SHIELDING_KG_PER_M2, maxRadiusM, maxRadiusM, maxRadiusM)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  /**
   * The cap that keeps the solve from degenerating. Spare host mass has no competing use, so
   * without it a rich host spends without limit creeping toward the asymptote — this asserts the
   * plateau instead, and that the structure there really is one shielding's worth.
   */
  it.each(['fiber', 'metal'] as const)('plateaus a rich %s host at half r_max', (tier) => {
    const ceilingM = maxUsefulSpinRadiusM(tier);
    expect(ceilingM).toBeCloseTo(maxSpinRadiusM(tier) / 2, 6);
    const composition = asteroidComposition('rich', tier === 'metal' ? 'M' : 'C', 180);
    const radiusM = rotatingSpinRadiusM('stanfordTorus', composition, 1, false);
    expect(radiusM).toBe(ceilingM);
    const mass = rotatingMassBreakdownKg(ROTATING_GEOMETRY.stanfordTorus, radiusM, maxSpinRadiusM(tier), false);
    // Hull structure is one shielding's worth; the rest of the structural term holds up the soil.
    expect(mass.structuralKg / mass.shieldingKg).toBeGreaterThan(1);
    expect(mass.structuralKg / mass.shieldingKg).toBeLessThan(1.5);
  });

  it('rises monotonically with the spin radius, which is what lets the solve bisect', () => {
    const geometry = ROTATING_GEOMETRY.kalpana;
    const maxRadiusM = maxSpinRadiusM('fiber');
    let previous = 0;
    for (let radiusM = 500; radiusM < maxRadiusM * 0.95; radiusM += 500) {  // past the useful cap too
      const total = rotatingMassBreakdownKg(geometry, radiusM, maxRadiusM, true).totalKg;
      expect(total).toBeGreaterThan(previous);
      previous = total;
    }
  });
});

describe('multi-level cylinders', () => {
  const LEVELLED = ['kalpana', 'hempsell', 'oneillCeiling'] as const;
  const SINGLE = ['stanfordTorus', 'bernalSphere', 'diskworld', 'oneillClassic', 'oneillEndWindows'] as const;

  it.each(LEVELLED)('%s stacks levels', (type) => expect(ROTATING_GEOMETRY[type].multiDeck).toBe(true));

  /** The sunlit cylinders are deliberately excluded: a floor hung inward would shade the one below it. */
  it.each(SINGLE)('%s does not', (type) => expect(ROTATING_GEOMETRY[type].multiDeck).toBeUndefined());

  /** One spacing has to fit between R and 0.8R, so nothing below R = 5 km gains a level. */
  it.each([
    [4_999, 0],
    [5_000, 1],
    [10_000, 2],
    [maxSpinRadiusM('fiber'), 18],
  ])('fits %d m of spin radius with %d extra levels', (spinRadiusM, expectedLevels) => {
    const geometry = ROTATING_GEOMETRY.kalpana;
    const outerOnly = geometry.habitableCoefficient * spinRadiusM ** 2;
    const stacked = rotatingFloorAreaM2(geometry, spinRadiusM, true);
    const lengthM = geometry.lengthCoefficient! * spinRadiusM;
    let expectedArea = outerOnly;
    for (let level = 1; level <= expectedLevels; level++) {
      expectedArea += 2 * Math.PI * (spinRadiusM - level * DECK_SPACING_M) * lengthM;
    }
    expect(stacked).toBeCloseTo(expectedArea, 0);
  });

  it('never puts a level below the 0.8 g line', () => {
    for (const spinRadiusM of [6_000, 23_400, 47_000, maxSpinRadiusM('fiber')]) {
      const levels = Math.floor(((1 - DECK_MIN_GRAVITY_FRACTION) * spinRadiusM) / DECK_SPACING_M);
      const innermostM = spinRadiusM - levels * DECK_SPACING_M;
      expect(innermostM / spinRadiusM).toBeGreaterThanOrEqual(DECK_MIN_GRAVITY_FRACTION);
    }
  });

  /**
   * The choice the roll is deciding between: both are legitimate builds of the same rock, and
   * stacking always wins on area, which is exactly why it can't be left to the mass economics.
   */
  it('trades spin radius for floors — stacking is smaller but roomier', () => {
    const composition = asteroidComposition('trade', 'C', 6);
    const single = rotatingSpinRadiusM('kalpana', composition, 1, false);
    const stacked = rotatingSpinRadiusM('kalpana', composition, 1, true);
    expect(stacked).toBeLessThan(single);
    expect(rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, stacked, true)).toBeGreaterThan(
      rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, single, false),
    );
  });

  /**
   * Required mass steps up when the first level appears, so a budget landing inside that step used
   * to solve to just under the threshold — paying the stacking intent's price for a single floor
   * smaller than the single-level design would have built. The intent must fall back instead.
   */
  it('never builds smaller than the single-level design when no level fits', () => {
    for (let hostKm = 1.5; hostKm <= 2.6; hostKm += 0.02) {
      const composition = asteroidComposition('edge', 'C', hostKm);
      const single = rotatingSpinRadiusM('kalpana', composition, 1, false);
      const stacked = rotatingSpinRadiusM('kalpana', composition, 1, true);
      const levels = stacked >= MIN_MULTI_LEVEL_RADIUS_M ? 1 : 0;
      if (levels === 0) expect(stacked).toBeCloseTo(single, 6);
      expect(rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, stacked, true)).toBeGreaterThanOrEqual(
        rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, single, false) - 1,
      );
    }
  });

  it('only offers the choice to types that can stack, and only above 5 km', () => {
    expect(MIN_MULTI_LEVEL_RADIUS_M).toBeCloseTo(5000, 6);
    expect(buildsMultiLevel('anything', 'stanfordTorus')).toBe(false);
    expect(buildsMultiLevel('anything', 'oneillClassic')).toBe(false);
    expect(buildsMultiLevel('anything', 'millennialSphere')).toBe(false);
  });

  it('splits the stacking types near the configured probability, deterministically', () => {
    const sample = 4000;
    for (const type of LEVELLED) {
      let stacked = 0;
      for (let index = 0; index < sample; index++) if (buildsMultiLevel(`host-${index}`, type)) stacked++;
      expect(stacked / sample).toBeCloseTo(MULTI_LEVEL_PROBABILITY, 1);
    }
    // Deterministic per object, and independent per type.
    expect(buildsMultiLevel('host-7', 'kalpana')).toBe(buildsMultiLevel('host-7', 'kalpana'));
  });

  it('charges every floor the same internal load, the 1 g surface included', () => {
    const maxRadiusM = maxSpinRadiusM('fiber');
    const spinRadiusM = 20_000;
    const breakdown = rotatingMassBreakdownKg(ROTATING_GEOMETRY.kalpana, spinRadiusM, maxRadiusM, true);
    expect(breakdown.internalKg).toBeCloseTo(
      rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, spinRadiusM, true) * INTERNAL_LOAD_KG_PER_M2,
      0,
    );
  });
});

describe('geometry area ratios', () => {
  /** distribution.md's "habitable area / shielded area" column — the efficiency ranking the within-family weights rest on. */
  it.each([
    ['stanfordTorus', 0.32],
    ['bernalSphere', 0.34],
    ['oneillClassic', 0.8],
    ['oneillEndWindows', 1.0],
    ['oneillCeiling', 0.89],
    ['kalpana', 0.57],
    ['hempsell', 0.62],
    ['diskworld', 0.5],
  ] as const)('%s delivers %f m² habitable per shielded m²', (type, expected) => {
    const geometry = ROTATING_GEOMETRY[type];
    expect(geometry.habitableCoefficient / geometry.shieldedCoefficient).toBeCloseTo(expected, 2);
  });
});

describe('zero-g thermal crossover', () => {
  it('puts the Millennial Sphere volume/thermal crossover at ~226 m in deep space and ~185 m at 1 AU', () => {
    // R_crossover = 3 · (net radiating capacity) · V_person / P_person.
    const crossover = (distanceAU: number) => (3 * habitatRadiatingCapacityWPerM2(distanceAU) * 1000) / 5000;
    expect(crossover(30)).toBeCloseTo(226, -0.5);
    expect(crossover(1)).toBeCloseTo(185, -0.5);
  });
});

describe('Robinson terrarium size band', () => {
  /**
   * distribution.md's bands: raw rock 0.5–2.7 km, raw Fe-Ni 1.4–22.6 km. The lower edge is where
   * the material-limited spin drops to the 2 rpm comfort ceiling; the upper is where cavity
   * gravity falls below 0.1 g.
   */
  const gravityAt = (spectralType: SimplifiedSpectralType, diameterKm: number) =>
    terrariumGravity({ ...asteroidComposition('test', spectralType, diameterKm), diameterKm });

  it('starts a rock terrarium near 490 m, where the binding limit switches', () => {
    // Below the band the rock could sustain a spin nobody would want to live in, so the 2 rpm
    // comfort ceiling binds; above it, material strength does. The crossover is the band's floor.
    const comfortLimit = (diameterKm: number) => (diameterKm * 1000) / 4 / comfortSpinRadiusM(1);
    expect(gravityAt('C', 0.4)).toBeCloseTo(comfortLimit(0.4), 6);
    expect(gravityAt('C', 0.6)).toBeLessThan(comfortLimit(0.6) - 1);
    expect(gravityAt('C', 0.488)).toBeCloseTo(comfortLimit(0.488), 1);
  });

  it('ends a rock terrarium near 2.7 km, where gravity falls below 0.1 g', () => {
    expect(gravityAt('C', 2.66) / G0).toBeCloseTo(0.1, 2);
    expect(gravityAt('C', 10) / G0).toBeCloseTo(0.027, 2);
  });

  it('reaches a more respectable gravity on a metal host', () => {
    expect(gravityAt('M', 10) / G0).toBeCloseTo(0.23, 2);
    expect(gravityAt('M', 22.5) / G0).toBeCloseTo(0.1, 2);
  });
});

describe('rotating population density', () => {
  /** A sample at one habitat size, so only the per-object draw varies. 50 km² is the reference area and close to the dataset's median habitat. */
  const sampleAt = (floorAreaKm2: number, count = 20_000) =>
    Array.from({ length: count }, (_, n) => rotatingPopulationDensity(`density-${n}`, floorAreaKm2)).sort(
      (left, right) => left - right,
    );
  const sample = sampleAt(ROTATING_DENSITY_REFERENCE_AREA_KM2);
  const quantile = (fraction: number) => sample[Math.floor(fraction * sample.length)];

  it('stays inside the stated bounds', () => {
    expect(sample[0]).toBeGreaterThanOrEqual(ROTATING_DENSITY_MIN_PER_KM2);
    expect(sample[sample.length - 1]).toBeLessThanOrEqual(ROTATING_DENSITY_MAX_PER_KM2);
  });

  it('centres on the reference density at the reference area', () => {
    expect(quantile(0.5) / ROTATING_DENSITY_REFERENCE_PER_KM2).toBeGreaterThan(0.9);
    expect(quantile(0.5) / ROTATING_DENSITY_REFERENCE_PER_KM2).toBeLessThan(1.1);
  });

  it('reaches both extremes while keeping them uncommon', () => {
    // The point of the distribution: a habitat can be unusually crowded or unusually empty for its
    // size, but the ordinary mixed interior is still what you land on most of the time.
    // 3x the median is 1.34 sigma out at ROTATING_DENSITY_LOG_SIGMA, so ~9% each side.
    const median = quantile(0.5);
    expect(sample.filter((density) => density > median * 3).length / sample.length).toBeGreaterThan(0.04);
    expect(sample.filter((density) => density > median * 3).length / sample.length).toBeLessThan(0.15);
    expect(sample.filter((density) => density < median / 3).length / sample.length).toBeGreaterThan(0.04);
    expect(sample.filter((density) => density < median / 3).length / sample.length).toBeLessThan(0.15);
    // Piling up on a clamped bound would mean the spread is mis-set.
    expect(sample.filter((d) => d <= ROTATING_DENSITY_MIN_PER_KM2 + 1).length / sample.length).toBeLessThan(0.01);
  });

  it('is deterministic per object and independent of the sizing roll', () => {
    expect(rotatingPopulationDensity('433 Eros', 50)).toBe(rotatingPopulationDensity('433 Eros', 50));
    expect(rotatingPopulationDensity('433 Eros', 50)).not.toBe(rotatingPopulationDensity('1 Ceres', 50));
  });

  it('decouples density from geometry, so the same type spans a wide range at one size', () => {
    // Two Stanford tori of the same size should still differ by close to an order of magnitude —
    // the whole point of replacing the per-type constants.
    const tori = Array.from({ length: 500 }, (_, n) => rotatingPopulationDensity(`torus-${n}`, 50));
    expect(Math.max(...tori) / Math.min(...tori)).toBeGreaterThan(8);
  });

  /**
   * The size gradient. Without it a 135,000 km² cylinder could roll Manhattan's density and hold
   * 4.1 billion people — the implausibility this replaced.
   */
  it('thins out as habitats get bigger', () => {
    const medians = [1, 50, 1_000, 100_000, 1_000_000].map((area) => rotatingMedianDensityPerKm2(area));
    for (let index = 1; index < medians.length; index++) expect(medians[index]).toBeLessThan(medians[index - 1]);
    // A country-sized habitat settles onto the floor — garden suburb, not a packed city...
    expect(rotatingMedianDensityPerKm2(1_000_000)).toBeGreaterThan(ROTATING_DENSITY_FLOOR_PER_KM2);
    expect(rotatingMedianDensityPerKm2(1_000_000)).toBeLessThan(ROTATING_DENSITY_FLOOR_PER_KM2 * 1.2);
    // ...but France/Japan sparseness (120–330/km²) stays reachable, about 2σ down, so uncommon
    // rather than typical. That is the whole point of the floor.
    const twoSigmaDown = rotatingMedianDensityPerKm2(1_000_000) / 10 ** (2 * ROTATING_DENSITY_LOG_SIGMA);
    expect(twoSigmaDown).toBeGreaterThan(100);
    expect(twoSigmaDown).toBeLessThan(350);
    // ...and a town-sized one still reads as a town.
    expect(rotatingMedianDensityPerKm2(10)).toBeGreaterThan(5_000);
    expect(rotatingMedianDensityPerKm2(10)).toBeLessThan(12_000);
  });

  it('keeps the same relative variety at every size', () => {
    for (const area of [10, 1_000, 100_000]) {
      const at = sampleAt(area, 4_000);
      // p90/p10 of a log-normal is 10^(2 x 1.2816 x sigma) = 8.1 at the configured spread.
      const spread = at[Math.floor(0.9 * at.length)] / at[Math.floor(0.1 * at.length)];
      expect(spread).toBeGreaterThan(6);
      expect(spread).toBeLessThan(11);
    }
  });

  /** Total residents must still rise with area — thinner, but not so much thinner that building bigger loses people. */
  it('never makes a bigger habitat hold fewer people', () => {
    let previous = 0;
    for (let area = 1; area < 2e6; area *= 1.5) {
      const population = area * rotatingMedianDensityPerKm2(area);
      expect(population).toBeGreaterThan(previous);
      previous = population;
    }
  });
});

/** One Millennial Sphere on a fixed host, so only the per-object thermal-load draw varies. */
function habitatMetricsFor(identity: string, composition: ReturnType<typeof asteroidComposition>) {
  return habitatMetrics(identity, 'millennialSphere', composition, 2.7, 2.4);
}

/** Radiating area of a sphere of the given radius — what the occupancy term is measured against. */
const shellArea = (radiusM: number) => 4 * Math.PI * radiusM ** 2;

describe('zero-g thermal load', () => {
  // At the reference radius occupancy is 1, so this is the bare per-object draw.
  const sample = Array.from({ length: 20_000 }, (_, n) =>
    zeroGThermalLoad(`load-${n}`, shellArea(ZEROG_OCCUPANCY_REFERENCE_RADIUS_M)),
  ).sort((left, right) => left - right);
  const share = (predicate: (load: number) => boolean) => sample.filter(predicate).length / sample.length;

  it('stays inside the stated bounds', () => {
    expect(sample[0]).toBeGreaterThanOrEqual(ZEROG_THERMAL_LOAD_MIN);
    expect(sample[sample.length - 1]).toBeLessThanOrEqual(ZEROG_THERMAL_LOAD_MAX);
  });

  it('has a median of 1 at the reference radius — a small sphere is built up to its thermal limit', () => {
    expect(sample[Math.floor(sample.length / 2)]).toBeCloseTo(1, 1);
    expect(share((load) => load > 0.85 && load < 1.2)).toBeGreaterThan(0.25);
  });

  /**
   * The size term. Population is thermally limited, so it grows as R² while volume grows as R³ —
   * room per resident already rises on its own. What this fixes is the median habitat sitting at
   * exactly its ceiling, which made population track host mass exactly and put 115 billion people
   * in a single object.
   */
  it('thins out as spheres get bigger, and never rises above the reference', () => {
    const at = (radiusKm: number) => zeroGOccupancy(shellArea(radiusKm * 1000));
    expect(at(1)).toBeCloseTo(1, 6);
    expect(at(0.2)).toBeCloseTo(1, 6); // clamped: a sphere below the reference is not *more* than full
    for (const [smaller, bigger] of [[1, 10], [10, 100], [100, 300]] as const) {
      expect(at(bigger)).toBeLessThan(at(smaller));
    }
    expect(at(266)).toBeGreaterThan(ZEROG_OCCUPANCY_FLOOR);
    expect(at(266)).toBeLessThan(0.12);
    expect(at(1e9)).toBeCloseTo(ZEROG_OCCUPANCY_FLOOR, 4);
  });

  it('leaves room per resident rising with size, never falling', () => {
    let previous = 0;
    for (let radiusM = 500; radiusM < 5e5; radiusM *= 1.3) {
      const volumeM3 = (4 / 3) * Math.PI * radiusM ** 3;
      const perResident = volumeM3 / (zeroGOccupancy(shellArea(radiusM)) * shellArea(radiusM));
      expect(perResident).toBeGreaterThan(previous);
      previous = perResident;
    }
  });

  it('is two-sided: a tight upper half, a longer sparse tail', () => {
    // Exceeding the limit takes external radiator arrays, so it is bounded and uncommon; falling
    // short of it takes nothing at all, so that tail runs further.
    expect(share((load) => load > 1.2)).toBeGreaterThan(0.15);
    expect(share((load) => load > 1.2)).toBeLessThan(0.4);
    expect(share((load) => load < 0.5)).toBeGreaterThan(0.05);
    expect(share((load) => load < 0.5)).toBeLessThan(0.25);
  });

  it('actually moves a sphere\'s population', () => {
    const composition = asteroidComposition('load-test', 'C', 1);
    const populations = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(
      (id) => habitatMetricsFor(id, composition).population ?? 0,
    );
    expect(Math.max(...populations) / Math.min(...populations)).toBeGreaterThan(2);
  });
});

describe('accessibility cost', () => {
  /** distribution.md's Δv table — the ordering matters far more than the absolute values. */
  it.each([
    [1.1, 0.05, 3, 3.0],
    [1.5, 0.35, 10, 12.1],
    [1.2, 0.2, 25, 15.9],
    [2.2, 0.1, 5, 10.7],
    [3.3, 0.15, 10, 14.3],
    [5.2, 0.05, 12, 15.4],
    [8.0, 0.4, 15, 18.2],
    [44, 0.08, 5, 15.6],
  ])('reaches a=%f e=%f i=%f° for ~%f km/s', (a, e, i, expected) => {
    expect(transferDeltaVKmS(a, e, i)).toBeCloseTo(expected, 1);
  });

  it('reproduces the Hohmann transit times, including the 53-year Kuiper crossing', () => {
    expect(hohmannTransitYears(2.2)).toBeCloseTo(1.0, 1);
    expect(hohmannTransitYears(5.2)).toBeCloseTo(2.7, 1);
    expect(hohmannTransitYears(44)).toBeCloseTo(53.4, 0);
  });

  it('leaves the inner system nearly flat while the Kuiper belt runs away, at k = 0.25', () => {
    const innerBelt = accessibilityCost(2.2, 0.1, 5);
    const kbo = accessibilityCost(44, 0.08, 5);
    expect(innerBelt).toBeCloseTo(11.0, 1);
    expect(kbo).toBeCloseTo(28.9, 1);
    // "The Kuiper belt comes out roughly 2.6× the inner belt's cost: remote, not prohibitive."
    expect(kbo / innerBelt).toBeCloseTo(2.6, 1);
  });

  it('makes Centaurs expensive through eccentricity and inclination, not distance', () => {
    const centaur = accessibilityCost(8, 0.4, 15);
    expect(centaur).toBeCloseTo(19.4, 1);
    // Only ~1.2 km/s of that total is the transit-time term.
    expect(0.25 * hohmannTransitYears(8)).toBeLessThan(1.5);
  });
});

describe('undeveloped fraction', () => {
  it('is a thin residue in the inner system and a large minority past Neptune', () => {
    expect(undevelopedFraction(accessibilityCost(1.1, 0.05, 3))).toBeLessThan(0.005);
    expect(undevelopedFraction(accessibilityCost(2.2, 0.1, 5))).toBeCloseTo(0.01, 2);
    expect(undevelopedFraction(accessibilityCost(5.2, 0.05, 12))).toBeCloseTo(0.05, 2);
    expect(undevelopedFraction(accessibilityCost(44, 0.08, 5))).toBeCloseTo(0.2, 2);
  });

  it('leaves every region majority-developed, the scattered disc included', () => {
    for (const [a, e, i] of [[1.1, 0.05, 3], [2.6, 0.12, 8], [5.2, 0.05, 12], [12, 0.4, 16], [44, 0.08, 5], [65, 0.6, 20]] as const) {
      expect(undevelopedFraction(accessibilityCost(a, e, i))).toBeLessThan(0.5);
    }
  });

  it('rises monotonically with cost', () => {
    let previous = -1;
    for (let cost = 0; cost < 70; cost += 0.5) {
      const fraction = undevelopedFraction(cost);
      expect(fraction).toBeGreaterThanOrEqual(previous);
      previous = fraction;
    }
  });
});

/** Draws a synthetic population that mirrors the real dataset's shape — overwhelmingly main-belt, median diameter of a few km — so the aggregate targets in distribution.md's "Expected global shape" can be checked. */
function samplePopulation(count: number, a: number, e: number, iDeg: number) {
  const results = [];
  for (let n = 0; n < count; n++) {
    // Spread diameters log-uniformly across the range the dataset actually spans.
    const diameterKm = 10 ** (-1.3 + (n % 97) / 97 * 2.6);
    const spectralTypes: SimplifiedSpectralType[] = ['C', 'S', 'B', 'X', 'P', 'D', 'K', 'T', 'M', 'Q', 'V'];
    const spectralType = spectralTypes[n % spectralTypes.length];
    results.push(
      generateHabitat(`sample-${n}`, spectralType, diameterKm, a, e, iDeg, classifyMinorPlanet(a, e)),
    );
  }
  return results;
}

describe('expected global shape', () => {
  it('develops ~97%+ of main-belt objects, and far more of the scattered disc than not', () => {
    const belt = samplePopulation(3000, 2.6, 0.12, 8);
    const beltUndeveloped = belt.filter((h) => h.type === 'undeveloped').length / belt.length;
    expect(beltUndeveloped).toBeLessThan(0.03);

    // Still by far the emptiest region, but no longer mostly empty — see the halving in Layer 0.
    const sdo = samplePopulation(3000, 65, 0.6, 20);
    const sdoUndeveloped = sdo.filter((h) => h.type === 'undeveloped').length / sdo.length;
    expect(sdoUndeveloped).toBeGreaterThan(0.2);
    expect(sdoUndeveloped).toBeLessThan(0.5);
  });

  it('keeps mining a minority everywhere inside the Kuiper belt', () => {
    // The map should not resolve to a quarry: mining is a phase objects pass through, and the
    // ceiling here is what keeps it from dominating what you land on when clicking around.
    for (const [a, e, i] of [[1.15, 0.25, 12], [2.6, 0.12, 8], [5.2, 0.06, 13], [12, 0.4, 16]] as const) {
      const sample = samplePopulation(3000, a, e, i);
      const mining = sample.filter((h) => h.type === 'miningComplex' || h.type === 'miningRemains').length;
      expect(mining / sample.length).toBeLessThan(0.2);
    }
  });

  it('splits habitats roughly evenly between rotating and zero-g', () => {
    const belt = samplePopulation(6000, 2.6, 0.12, 8);
    const habitats = belt.filter((h) => h.type !== 'undeveloped' && HABITAT_VOCATION[h.type] === 'habitat');
    const rotating = habitats.filter((h) => HABITAT_FAMILY[h.type] === 'rotating').length;
    const share = rotating / habitats.length;
    expect(habitats.length).toBeGreaterThan(500);
    // Even by construction; the realised split lands a little zero-g-heavy because both extremes
    // of the size range are gated to zero-g. distribution.md calls ~55/45 a healthy landing.
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.55);
  });

  it('confines industrial installations to the inner system', () => {
    const neo = samplePopulation(2000, 1.1, 0.15, 6);
    const trojan = samplePopulation(2000, 5.2, 0.05, 12);
    const industrialIn = (sample: ReturnType<typeof samplePopulation>) =>
      sample.filter((h) => h.type === 'solarDatacenter' || h.type === 'beamedEnergyComplex').length;
    expect(industrialIn(neo)).toBeGreaterThan(0);
    expect(industrialIn(trojan)).toBe(0);
  });

  it('never puts anything but a tented type on a body over 100 km', () => {
    for (let n = 0; n < 300; n++) {
      const habitat = generateHabitat(`big-${n}`, 'C', 150 + n, 2.8, 0.1, 6, 'mbo');
      expect(['tentedCraters', 'tentedAsteroid', 'miningComplex', 'miningRemains', 'undeveloped']).toContain(habitat.type);
    }
  });

  it('keeps Robinson terraria rare', () => {
    const belt = samplePopulation(6000, 2.6, 0.12, 8);
    const terraria = belt.filter((h) => h.type === 'robinsonTerrarium').length;
    expect(terraria / belt.length).toBeLessThan(0.01);
  });
});

describe('habitat type wire format', () => {
  /**
   * HABITAT_TYPE_ORDER's indices are written into public/data/minor-planets-habitats.bin, one byte
   * per object, so it is a persisted format rather than a display list: reordering it silently
   * remaps every object in the shipped asset. These guard that.
   */
  it('covers every habitat type exactly once', () => {
    const labelled = Object.keys(HABITAT_LABEL) as HabitatType[];
    expect([...HABITAT_TYPE_ORDER].sort()).toEqual([...labelled].sort());
    expect(new Set(HABITAT_TYPE_ORDER).size).toBe(HABITAT_TYPE_ORDER.length);
  });

  it('round-trips type to index and back', () => {
    for (const type of HABITAT_TYPE_ORDER) {
      expect(HABITAT_TYPE_ORDER[HABITAT_TYPE_INDEX[type]]).toBe(type);
    }
  });

  it('fits in the one byte per object the asset allocates', () => {
    expect(HABITAT_TYPE_ORDER.length).toBeLessThanOrEqual(256);
  });

  it('puts every type in exactly one filter-panel group', () => {
    const grouped = HABITAT_GROUPS.flatMap((group) => group.types);
    expect([...grouped].sort()).toEqual([...HABITAT_TYPE_ORDER].sort());
  });
});

describe('determinism', () => {
  it('always resolves the same object to the same habitat', () => {
    const first = generateHabitat('433 Eros', 'S', 16.8, 1.458, 0.223, 10.83, 'neo');
    const second = generateHabitat('433 Eros', 'S', 16.8, 1.458, 0.223, 10.83, 'neo');
    expect(second.type).toBe(first.type);
    expect(second.metrics.population).toBe(first.metrics.population);
    expect(second.metrics.parameters).toEqual(first.metrics.parameters);
  });

  it('gives every inhabited type a positive population and every type its parameters', () => {
    const seen = new Set<string>();
    for (const [a, e, i] of [[1.1, 0.1, 5], [2.6, 0.12, 8], [3.3, 0.2, 15], [5.2, 0.05, 12], [44, 0.08, 5]] as const) {
      for (const habitat of samplePopulation(2000, a, e, i)) {
        if (seen.has(habitat.type)) continue;
        seen.add(habitat.type);
        if (habitat.type === 'undeveloped') {
          expect(habitat.metrics.parameters).toHaveLength(0);
          continue;
        }
        expect(habitat.metrics.parameters.length).toBeGreaterThan(0);
        for (const parameter of habitat.metrics.parameters) {
          expect(parameter.value).not.toMatch(/NaN|Infinity|undefined/);
        }
        if (HABITAT_VOCATION[habitat.type] === 'habitat') {
          expect(habitat.metrics.population).toBeGreaterThan(0);
          expect(Number.isFinite(habitat.metrics.population)).toBe(true);
        }
      }
    }
    // The sweep should exercise most of the catalogue, not one or two lucky types.
    expect(seen.size).toBeGreaterThan(10);
  });
});

import { describe, expect, it } from 'vitest';
import type { DeckPlan } from './habitatSizing';
import { validateHabitatDesign } from './habitatDesignValidation';
import { asteroidComposition, G0, materialTier, maxSpinRadiusM, maxUsefulSpinRadiusM } from './asteroidComposition';
import {
  comfortSpinRadiusM,
  CABIN_AIR_DENSITY_KG_PER_M3,
  DECK_MIN_GRAVITY_FRACTION,
  DECK_SPACING_MAX_M,
  DECK_SPACING_MIN_M,
  DEFAULT_CEILING_HEIGHT_M,
  DUMBBELL_FLOOR_SPACING_M,
  DUMBBELL_TETHER_RADIUS_RATIO,
  FLOOR_FIXED_LOAD_KG_PER_M2,
  FULL_AIR_COLUMN_KG_PER_M2,
  internalLoadKgPerM2,
  MULTI_LEVEL_PROBABILITY,
  AMBIENT_LIGHTING_W_PER_M2,
  MILLENNIAL_COMPARTMENT_WALL_FACTOR,
  POWER_PER_RESIDENT_W,
  SPHERE_PACKING_RATIO_13,
  ROTATING_DENSITY_FLOOR_PER_KM2,
  ROTATING_DENSITY_LOG_SIGMA,
  ROTATING_DENSITY_REFERENCE_AREA_KM2,
  ROTATING_DENSITY_REFERENCE_PER_KM2,
  ROTATING_GEOMETRY,
  SHIELDING_KG_PER_M2,
  TENTED_DENSITY_FLOOR_PER_KM2,
  TENTED_DENSITY_MAX_PER_KM2,
  TENTED_DENSITY_MIN_PER_KM2,
  TENTED_DENSITY_REFERENCE_AREA_KM2,
  TENTED_DENSITY_REFERENCE_PER_KM2,
  MILLENNIAL_MIN_RADIUS_M,
  MODULAR_MIN_MODULES,
  SOLAR_POWER_MAX_AU,
  MODULAR_VOLUME_PER_RESIDENT_M3,
  MIRROR_MAX_LEVELS,
} from './habitatCatalog';
import {
  canStackAtRadiusM,
  deckPlanFor,
  dumbbellDeckMassKg,
  dumbbellFloorAreaM2,
  designPowerW,
  habitatLightingW,
  habitatPowerW,
  mirrorLitAreaM2,
  solarPower,
  millennialSphereAirMassKg,
  millennialSphereMassKg,
  millennialSphereRadiusM,
  pressureWallKgPerM2,
  dumbbellClusterMassKg,
  dumbbellSphereRadiusM,
  dumbbellTetherM,
  habitatRadiatingCapacityWPerM2,
  minMultiLevelRadiusM,
  massBudgetSpinRadiusM,
  ringStructuralMassKgPerM2,
  rotatingFloorAreaM2,
  rotatingMassBreakdownKg,
  rotatingMedianDensityPerKm2,
  rotatingPopulationDensity,
  rotatingSpinRadiusM,
  tentedMedianDensityPerKm2,
  tentedPopulationDensity,
  tetherMassRatio,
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
  HABITAT_SUNLIT,
  SYNTHETIC_ONLY_TYPES,
} from './habitatCatalog';
import { habitatDesign } from './habitatSizing';
import { habitatRows } from './habitatRows';
import type { DumbbellDesign, RotatingDesign } from './habitatDesign';
import { minorMoonHabitat } from './minorMoonHabitat';
import { classifyMinorPlanet } from './minorPlanetClassification';
import { SETTLED_WORLDS, settledWorldFor } from './settledWorlds';
import {
  accessibilityCost,
  generateHabitat,
  hohmannTransitYears,
  transferDeltaVKmS,
  undevelopedFraction,
} from './proceduralHabitat';
import { HABITAT_FAMILY, HABITAT_VOCATION } from './habitatCatalog';
import { seededRandom } from './proceduralSeed';
import type { SimplifiedSpectralType } from './proceduralSpectralType';

/**
 * These pin the implementation against the worked numbers in notes/sizing.md and
 * notes/distribution.md. Those documents are the specification for this whole subsystem, so a
 * failure here means the code and the design notes have drifted apart — worth resolving in the
 * notes first, then the code.
 */

/**
 * The 1 km ceiling every rotating type had before the height became a per-habitat draw, stacked and
 * not. The tests below that pin notes/sizing.md's worked numbers are all written against it, because
 * that is the ceiling those numbers were computed at — the draw is exercised separately, in
 * "multi-level cylinders".
 */
const FLAT_1KM: DeckPlan = { ceilingHeightM: DEFAULT_CEILING_HEIGHT_M, stacked: false };
const STACKED_1KM: DeckPlan = { ceilingHeightM: DEFAULT_CEILING_HEIGHT_M, stacked: true };

describe('material ceilings', () => {
  it('reproduces the three asteroid tier r_max values from sizing.md', () => {
    // "Fiber-tier ... r_max ≈ 90.6 km", "Polymer-tier (PBO) ... ≈ 151.6 km", "Metal-tier (maraging steel) ... ≈ 10.8 km".
    expect(maxSpinRadiusM('fiber') / 1000).toBeCloseTo(90.6, 1);
    expect(maxSpinRadiusM('polymer') / 1000).toBeCloseTo(151.6, 1);
    expect(maxSpinRadiusM('metal') / 1000).toBeCloseTo(10.83, 2);
  });

  it('builds D/P/T from PBO, M/X from maraging steel, and the rest from fibre', () => {
    for (const spectralType of ['D', 'P', 'T'] as const) expect(materialTier(spectralType)).toBe('polymer');
    for (const spectralType of ['M', 'X'] as const) expect(materialTier(spectralType)).toBe('metal');
    for (const spectralType of ['C', 'B', 'K', 'S', 'Q', 'V'] as const) expect(materialTier(spectralType)).toBe('fiber');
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
   * the budget now also carries `internalLoadKgPerM2` on every floor. Structure is *not* what
   * moves them — at a 224 m hull it is under a third of a percent of the shielding (asserted
   * below), which is exactly the regime notes/sizing.md called a rounding error.
   */
  it.each([
    // The torus moved down from 140 / 120 m when its round tube was flattened to a valley-shaped bowl
    // under a glass arch: a fifth less to shield for the same land.
    ['stanfordTorus', 1560, 131],
    // The Bernal moved up from 207 / 177 m when its land widened from ±20° to ±38°: more floor, more
    // internal load to carry, so a slightly bigger host to pay for the smallest one.
    ['bernalSphere', 1560, 213],
    ['kalpana', 1560, 222],
    // The Hempsell moved down from 233 m when its ceiling was capped at 0.25R: 56 m at this hull, not
    // 1 km, so its floor carries less air.
    ['hempsell', 1560, 228],
    ['diskworld', 1560, 167],
    ['stanfordTorus', 2480, 112],
    ['bernalSphere', 2480, 183],
  ] as const)('puts %s on a %d kg/m³ host at ~%d m', (type, bulkDensity, expectedDiameterM) => {
    const geometry = ROTATING_GEOMETRY[type];
    const budget = rotatingMassBreakdownKg(geometry, comfortSpinRadiusM(G0), maxSpinRadiusM('fiber'), FLAT_1KM);
    const diameterM = 2 * ((3 * budget.totalKg) / (4 * Math.PI * bulkDensity)) ** (1 / 3);
    expect(diameterM).toBeCloseTo(expectedDiameterM, -0.5);
    // Structure is negligible this small — the floor is still a shielding-and-soil budget.
    expect(budget.structuralKg / budget.shieldingKg).toBeLessThan(0.005);
    // ...and the shielding term alone still round-trips back to exactly the 224 m floor.
    expect(massBudgetSpinRadiusM(budget.shieldingKg, geometry.shieldedCoefficient, 1)).toBeCloseTo(224, 0);
  });

  it('pushes O\'Neills up by 2^(1/3) because they are built in matched pairs', () => {
    const geometry = ROTATING_GEOMETRY.oneillClassic;
    const perHull = rotatingMassBreakdownKg(geometry, comfortSpinRadiusM(G0), maxSpinRadiusM('fiber'), FLAT_1KM).totalKg;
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
    const radiusM = rotatingSpinRadiusM('stanfordTorus', composition, 1, FLAT_1KM);
    expect(radiusM).toBe(ceilingM);
    const mass = rotatingMassBreakdownKg(ROTATING_GEOMETRY.stanfordTorus, radiusM, maxSpinRadiusM(tier), FLAT_1KM);
    // Hull structure is one shielding's worth; the rest of the structural term holds up the soil.
    expect(mass.structuralKg / mass.shieldingKg).toBeGreaterThan(1);
    expect(mass.structuralKg / mass.shieldingKg).toBeLessThan(1.5);
  });

  it('rises monotonically with the spin radius, which is what lets the solve bisect', () => {
    const geometry = ROTATING_GEOMETRY.kalpana;
    const maxRadiusM = maxSpinRadiusM('fiber');
    let previous = 0;
    for (let radiusM = 500; radiusM < maxRadiusM * 0.95; radiusM += 500) {  // past the useful cap too
      const total = rotatingMassBreakdownKg(geometry, radiusM, maxRadiusM, STACKED_1KM).totalKg;
      expect(total).toBeGreaterThan(previous);
      previous = total;
    }
  });
});

describe('multi-level cylinders', () => {
  const LEVELLED = ['kalpana', 'hempsell'] as const;
  const SINGLE = ['stanfordTorus', 'bernalSphere', 'diskworld', 'oneillClassic'] as const;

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
    const stacked = rotatingFloorAreaM2(geometry, spinRadiusM, STACKED_1KM);
    const lengthM = geometry.lengthCoefficient! * spinRadiusM;
    let expectedArea = outerOnly;
    for (let level = 1; level <= expectedLevels; level++) {
      expectedArea += 2 * Math.PI * (spinRadiusM - level * DEFAULT_CEILING_HEIGHT_M) * lengthM;
    }
    expect(stacked).toBeCloseTo(expectedArea, 0);
  });

  it('never puts a level below the 0.8 g line', () => {
    for (const spinRadiusM of [6_000, 23_400, 47_000, maxSpinRadiusM('fiber')]) {
      const levels = Math.floor(((1 - DECK_MIN_GRAVITY_FRACTION) * spinRadiusM) / DEFAULT_CEILING_HEIGHT_M);
      const innermostM = spinRadiusM - levels * DEFAULT_CEILING_HEIGHT_M;
      expect(innermostM / spinRadiusM).toBeGreaterThanOrEqual(DECK_MIN_GRAVITY_FRACTION);
    }
  });

  /**
   * The choice the roll is deciding between: both are legitimate builds of the same rock, and
   * stacking always wins on area, which is exactly why it can't be left to the mass economics.
   */
  it('trades spin radius for floors — stacking is smaller but roomier', () => {
    const composition = asteroidComposition('trade', 'C', 6);
    const single = rotatingSpinRadiusM('kalpana', composition, 1, FLAT_1KM);
    const stacked = rotatingSpinRadiusM('kalpana', composition, 1, STACKED_1KM);
    expect(stacked).toBeLessThan(single);
    expect(rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, stacked, STACKED_1KM)).toBeGreaterThan(
      rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, single, FLAT_1KM),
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
      const single = rotatingSpinRadiusM('kalpana', composition, 1, FLAT_1KM);
      const stacked = rotatingSpinRadiusM('kalpana', composition, 1, STACKED_1KM);
      const levels = stacked >= minMultiLevelRadiusM(DEFAULT_CEILING_HEIGHT_M) ? 1 : 0;
      if (levels === 0) expect(stacked).toBeCloseTo(single, 6);
      expect(rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, stacked, STACKED_1KM)).toBeGreaterThanOrEqual(
        rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, single, FLAT_1KM) - 1,
      );
    }
  });

  it('only offers the choice to types that can stack', () => {
    for (const type of SINGLE) {
      expect(deckPlanFor('anything', type).stacked).toBe(false);
      // ...and they keep the catalogue's fixed ceiling rather than drawing one.
      expect(deckPlanFor('anything', type).ceilingHeightM).toBe(DEFAULT_CEILING_HEIGHT_M);
    }
    expect(deckPlanFor('anything', 'millennialSphere').stacked).toBe(false);
  });

  /**
   * The threshold moves with the ceiling — `5 × spacing` — which is the whole reason the range
   * matters more than the population numbers suggest. At the sourced 1 km it takes a 5 km hull to
   * earn a second floor; at 100 m a 500 m hull does.
   */
  it.each([
    [DECK_SPACING_MIN_M, 500],
    [200, 1_000],
    [DECK_SPACING_MAX_M, 5_000],
  ])('needs %d m of radius per 5 for a %d m ceiling', (ceilingHeightM, expectedMinRadiusM) => {
    expect(minMultiLevelRadiusM(ceilingHeightM)).toBeCloseTo(expectedMinRadiusM, 6);
    const geometry = ROTATING_GEOMETRY.kalpana;
    const plan: DeckPlan = { ceilingHeightM, stacked: true };
    const justUnder = rotatingFloorAreaM2(geometry, expectedMinRadiusM - 1, plan);
    const justOver = rotatingFloorAreaM2(geometry, expectedMinRadiusM, plan);
    // One level appears exactly at the threshold and not a metre below it.
    expect(justUnder).toBeCloseTo(geometry.habitableCoefficient * (expectedMinRadiusM - 1) ** 2, 0);
    expect(justOver).toBeGreaterThan(geometry.habitableCoefficient * expectedMinRadiusM ** 2);
  });

  /**
   * The gate in proceduralHabitat asks whether a host can pay for a 224 m hull using single-level
   * accounting, and that shortcut is only sound while no level can fit at 224 m. The shallowest
   * ceiling in the range is what makes it tightest, so this is the invariant that keeps the gate
   * honest if the range is ever widened downward.
   */
  it('keeps the eligibility gate above the smallest radius that can stack', () => {
    expect(minMultiLevelRadiusM(DECK_SPACING_MIN_M)).toBeGreaterThan(comfortSpinRadiusM(G0));
  });

  it('splits the stacking types near the configured probability, deterministically', () => {
    const sample = 4000;
    for (const type of LEVELLED) {
      let stacked = 0;
      for (let index = 0; index < sample; index++) if (deckPlanFor(`host-${index}`, type).stacked) stacked++;
      expect(stacked / sample).toBeCloseTo(MULTI_LEVEL_PROBABILITY, 1);
    }
    // Deterministic per object, and independent per type.
    expect(deckPlanFor('host-7', 'kalpana')).toEqual(deckPlanFor('host-7', 'kalpana'));
  });

  /**
   * The ceiling draw: inside the range, log-uniform, and rounded to a figure someone could have
   * written down. Log-uniform is what keeps the arcology end populated — uniform in linear space
   * would put two thirds of all cylinders above 400 m and make a 100 m ceiling vanishingly rare.
   */
  it('draws the ceiling log-uniformly across the range', () => {
    const sample = 6000;
    const heights: number[] = [];
    for (let index = 0; index < sample; index++) {
      heights.push(deckPlanFor(`ceiling-${index}`, 'kalpana').ceilingHeightM);
    }
    for (const height of heights) {
      expect(height).toBeGreaterThanOrEqual(DECK_SPACING_MIN_M);
      expect(height).toBeLessThanOrEqual(DECK_SPACING_MAX_M);
      expect(height % 10).toBe(0);
    }
    // Log-uniform: the geometric mean sits at √(100 × 1000) ≈ 316 m, and each decade-half gets half
    // the draws. A linear-uniform draw would put the mean at 550 and only ~24% below 316.
    const geometricMean = Math.exp(heights.reduce((s, h) => s + Math.log(h), 0) / sample);
    expect(geometricMean).toBeGreaterThan(290);
    expect(geometricMean).toBeLessThan(345);
    expect(heights.filter((h) => h < 316).length / sample).toBeCloseTo(0.5, 1);
  });

  /** Both halves of the plan come off one stream, and the stacking roll stays first so which habitats stack is unchanged by the ceiling draw existing. */
  it('leaves the stacking roll as the first draw of its own stream', () => {
    for (let index = 0; index < 200; index++) {
      const identity = `order-${index}`;
      expect(deckPlanFor(identity, 'kalpana').stacked).toBe(
        seededRandom(identity, 'habitatLevels')() < MULTI_LEVEL_PROBABILITY,
      );
    }
  });

  /** A shallower ceiling is a lighter floor, because the only part of the load that moves is the air standing on it. */
  it('charges a shallow ceiling less air than a deep one', () => {
    expect(internalLoadKgPerM2(DECK_SPACING_MAX_M)).toBeCloseTo(4_200, 6);
    expect(internalLoadKgPerM2(DECK_SPACING_MIN_M)).toBeCloseTo(3_120, 6);
    const maxRadiusM = maxSpinRadiusM('fiber');
    const shallow = rotatingMassBreakdownKg(ROTATING_GEOMETRY.kalpana, 20_000, maxRadiusM, {
      ceilingHeightM: DECK_SPACING_MIN_M,
      stacked: true,
    });
    const deep = rotatingMassBreakdownKg(ROTATING_GEOMETRY.kalpana, 20_000, maxRadiusM, STACKED_1KM);
    // Far more floor (a level every 100 m rather than every 1 km) at a lower load per m².
    expect(shallow.internalKg).toBeGreaterThan(deep.internalKg);
    expect(shallow.internalKg / rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, 20_000, { ceilingHeightM: DECK_SPACING_MIN_M, stacked: true })).toBeCloseTo(3_120, 6);
  });

  it('charges every floor the same internal load, the 1 g surface included', () => {
    const maxRadiusM = maxSpinRadiusM('fiber');
    const spinRadiusM = 20_000;
    const breakdown = rotatingMassBreakdownKg(ROTATING_GEOMETRY.kalpana, spinRadiusM, maxRadiusM, STACKED_1KM);
    expect(breakdown.internalKg).toBeCloseTo(
      rotatingFloorAreaM2(ROTATING_GEOMETRY.kalpana, spinRadiusM, STACKED_1KM) * internalLoadKgPerM2(DEFAULT_CEILING_HEIGHT_M),
      0,
    );
  });
});

describe('geometry area ratios', () => {
  /** distribution.md's "habitable area / shielded area" column — the efficiency ranking the within-family weights rest on. */
  it.each([
    // Was 0.32 as a round tube; the bowl-and-arch profile sheds a fifth of the shielding for the same deck.
    ['stanfordTorus', 0.40],
    // Was 0.34 at the old ±20° band; the ±38° band is sin 38° of the sphere.
    ['bernalSphere', 0.62],
    ['oneillClassic', 0.8],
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

describe('dumbbell tether', () => {
  const rMax = maxSpinRadiusM('fiber');

  /** The constant-stress taper result. A tether is the one rotating structure that can pass r_max — at exponential cost, which is what makes the type self-limiting rather than capped. */
  it.each([
    [0.1, 0.1],
    [1, 1.41],
    [2, 4.06],
    [5, 33.3],
    [10, 587],
  ])('costs %sx r_max of tether about %sx its payload', (multiple, expected) => {
    expect(tetherMassRatio(multiple * rMax, rMax)).toBeCloseTo(expected, expected < 1 ? 2 : -Math.floor(Math.log10(expected)));
  });

  it('stays finite where the exponential would overflow, so the solve can still compare it', () => {
    expect(Number.isFinite(tetherMassRatio(1e6 * rMax, rMax))).toBe(true);
  });

  it('keeps the whole sphere inside the same gravity band the cylinders use', () => {
    const innerGravity = 1 - 2 / DUMBBELL_TETHER_RADIUS_RATIO;
    expect(innerGravity).toBeCloseTo(DECK_MIN_GRAVITY_FRACTION, 6);
    for (const radiusM of [50, 1_000, 40_000]) {
      const tetherM = dumbbellTetherM(radiusM);
      expect((tetherM - 2 * radiusM) / tetherM).toBeGreaterThanOrEqual(DECK_MIN_GRAVITY_FRACTION - 1e-9);
    }
  });

  /** The point of charging the tether: growth self-limits instead of hitting a wall. */
  it('makes sphere radius grow far slower than the budget', () => {
    const small = dumbbellSphereRadiusM(1e12, 4, rMax);
    const large = dumbbellSphereRadiusM(1e17, 4, rMax);
    // Shells alone would scale as the square root — 100,000x the budget would be 316x the radius.
    expect(large / small).toBeGreaterThan(10);
    expect(large / small).toBeLessThan(100);
  });

  it('never spends more than the host has', () => {
    for (const budgetKg of [1e10, 1e13, 1e16, 1e19]) {
      for (const spheres of [2, 5, 10]) {
        const radiusM = dumbbellSphereRadiusM(budgetKg, spheres, rMax);
        expect(dumbbellClusterMassKg(radiusM, spheres, rMax)).toBeLessThanOrEqual(budgetKg * 1.000001);
      }
    }
  });

  /**
   * The decks are charged the same internal load a cylinder's floors are, at the dumbbell's own
   * 100 m ceiling. They used to be free, which is what let the type buy floor at 0.61 m²/t against a
   * Kalpana's 0.08 and hold 77% of the rotating population.
   */
  it('charges its decks the same internal load a cylinder floor pays', () => {
    for (const [radiusM, spheres] of [[250, 2], [1_000, 4], [5_000, 10]] as const) {
      const floorAreaM2 = dumbbellFloorAreaM2(radiusM, spheres);
      expect(floorAreaM2).toBeCloseTo(((4 / 3) * Math.PI * radiusM ** 3 * spheres) / DUMBBELL_FLOOR_SPACING_M, -3);
      expect(dumbbellDeckMassKg(radiusM, spheres)).toBeCloseTo(
        floorAreaM2 * internalLoadKgPerM2(DUMBBELL_FLOOR_SPACING_M),
        -3,
      );
    }
  });

  /** Shells go as r², decks as r³, so the decks overtake the shells at a sphere just under a kilometre — the crossover past which the type stops getting cheaper per resident as it grows. */
  it('lets the decks overtake the shells at about 960 m', () => {
    const shellKg = (radiusM: number, spheres: number) => spheres * 4 * Math.PI * radiusM ** 2 * SHIELDING_KG_PER_M2;
    const ratio = (radiusM: number) => dumbbellDeckMassKg(radiusM, 4) / shellKg(radiusM, 4);
    expect(ratio(500)).toBeLessThan(1);
    expect(ratio(2_000)).toBeGreaterThan(1);
    // The crossover is SHIELDING / (internalLoad / (3 × spacing)) — independent of sphere count.
    const crossoverM = SHIELDING_KG_PER_M2 / (internalLoadKgPerM2(DUMBBELL_FLOOR_SPACING_M) / (3 * DUMBBELL_FLOOR_SPACING_M));
    expect(crossoverM).toBeCloseTo(961.5, 0);
    expect(ratio(crossoverM)).toBeCloseTo(1, 6);
  });

  /**
   * What charging the decks actually fixes: the type's scaling. Floor area per tonne is now *bounded*
   * by `1/internalLoad`, because past the ~960 m crossover the decks are most of the mass and a tonne
   * of deck is a fixed amount of floor however large the cluster is. With the decks free it was
   * unbounded — a tonne bought `r/300` times as much floor as its shell area, so it grew without
   * limit with radius, which is how the type came to hold 77% of the rotating population.
   */
  it('holds floor-per-tonne under the deck-load bound that free decks broke', () => {
    const bound = 1000 / internalLoadKgPerM2(DUMBBELL_FLOOR_SPACING_M);
    const shellKg = (radiusM: number) => 4 * 4 * Math.PI * radiusM ** 2 * SHIELDING_KG_PER_M2;

    let charged = 0;
    let free = 0;
    for (let exponent = 10; exponent <= 20; exponent += 0.5) {
      const budgetKg = 10 ** exponent;
      const radiusM = dumbbellSphereRadiusM(budgetKg, 4, rMax);
      const floorAreaM2 = dumbbellFloorAreaM2(radiusM, 4);
      charged = Math.max(charged, floorAreaM2 / (dumbbellClusterMassKg(radiusM, 4, rMax) / 1000));
      // The old accounting, for contrast: shells and tether only, no deck term anywhere.
      const freeKg = shellKg(radiusM) * (1 + tetherMassRatio(dumbbellTetherM(radiusM), rMax));
      free = Math.max(free, floorAreaM2 / (freeKg / 1000));
    }
    // Charged, a tonne of cluster never buys more floor than a tonne of pure deck load would; free,
    // it bought four times that at the radii where the shell was a rounding error against the decks.
    expect(charged).toBeLessThan(bound);
    expect(free).toBeGreaterThan(bound * 3);
  });

  /**
   * The decks carry no hoop-tension term, unlike a cylinder's rings — a deck inside a sphere is a
   * plate carried by the shell, and the tether is what prices it. That matters because
   * `ringStructuralMassKgPerM2` diverges at `T = r_max`: charging it here would put a hard wall
   * exactly where the type's tapered tether is supposed to have only a bill.
   */
  it('still lets a tether pass r_max, which is the whole point of the type', () => {
    const radiusM = dumbbellSphereRadiusM(1e19, 2, rMax);
    expect(dumbbellTetherM(radiusM)).toBeGreaterThan(rMax);
    expect(Number.isFinite(dumbbellClusterMassKg(radiusM, 2, rMax))).toBe(true);
  });

  /** V/h is exact for a sphere sliced into level floors — the same relation the cylinders have, which is what makes the two types comparable at all. */
  it('turns sphere volume into floor area at exactly V/h', () => {
    const radiusM = 4_000;
    const volumeM3 = (4 / 3) * Math.PI * radiusM ** 3;
    // Integrating pi(r^2 - x^2) over the diameter, in steps of the floor spacing.
    let summed = 0;
    for (let x = -radiusM + DUMBBELL_FLOOR_SPACING_M / 2; x < radiusM; x += DUMBBELL_FLOOR_SPACING_M) {
      summed += Math.PI * (radiusM ** 2 - x ** 2);
    }
    expect(summed).toBeCloseTo(volumeM3 / DUMBBELL_FLOOR_SPACING_M, -6);
  });

  /** The reason for a floor rule at all: small spheres are arcologies, big ones are suburbs. */
  it('puts small spheres at the density clamp and large ones near the floor', () => {
    const floorKm2 = (radiusM: number) => ((4 / 3) * Math.PI * radiusM ** 3) / DUMBBELL_FLOOR_SPACING_M / 1e6;
    expect(rotatingMedianDensityPerKm2(floorKm2(200))).toBeGreaterThan(15_000);
    expect(rotatingMedianDensityPerKm2(floorKm2(40_000))).toBeLessThan(1_100);
  });

  it('charges a metal-tier host far more for the same reach', () => {
    const reachM = 5_000;
    expect(tetherMassRatio(reachM, maxSpinRadiusM('metal'))).toBeGreaterThan(
      tetherMassRatio(reachM, rMax) * 5,
    );
  });
});

describe('minor moons and hand-placed worlds', () => {
  /** Jupiter and Saturn, as public/data/planets.json has them. */
  const jupiter = { a: 5.2026, e: 0.0485, iDeg: 1.303, omDeg: 100.47, wDeg: 273.87, ma0Deg: 20.02, epochJD: 2451545 };
  const saturn = { ...jupiter, a: 9.5415, e: 0.0556, iDeg: 2.489 };

  it('gives a minor moon a real habitat', () => {
    const habitat = minorMoonHabitat('Pasiphae', 3, jupiter);
    expect(habitat.type).toBeTruthy();
    expect(habitat.composition!.diameterKm).toBeCloseTo(6, 6);
  });

  /**
   * The substitution that makes this work: every orbital term reads the *parent's* heliocentric
   * orbit. A moon's own 0.008 AU path around Saturn says nothing about its composition or its
   * accessibility, and feeding it in would classify every irregular satellite as a near-Earth body.
   */
  it('reads the parent planet\'s orbit, not the moon\'s own', () => {
    // The classification that drives everything comes from the host, and lands where captured
    // satellites actually come from: Jupiter's irregulars in the Trojan regime, the rest Centaur.
    expect(classifyMinorPlanet(jupiter.a, jupiter.e)).toBe('trojan');
    expect(classifyMinorPlanet(saturn.a, saturn.e)).toBe('centaur');
    // A moon's own orbit is ~0.008 AU, which would classify every irregular satellite in the solar
    // system as a near-Earth object. That is the mistake this substitution exists to avoid.
    expect(classifyMinorPlanet(0.008, 0.1)).toBe('neo');

    // Individual draws can coincide — the Trojan and Centaur weight tables are both D/P-dominated —
    // so the signal is in the mix, not in any one moon.
    const mix = (parent: typeof jupiter) => {
      const counts = new Map<string, number>();
      for (let n = 0; n < 2_000; n++) {
        const type = minorMoonHabitat(`moon-${n}`, 5, parent).composition!.spectralType;
        counts.set(type, (counts.get(type) ?? 0) + 1);
      }
      return counts;
    };
    const atJupiter = mix(jupiter);
    const atSaturn = mix(saturn);
    // Centaurs carry noticeably more P and less D than Trojans do.
    expect((atSaturn.get('P') ?? 0) / 2_000).toBeGreaterThan((atJupiter.get('P') ?? 0) / 2_000);
    expect((atSaturn.get('D') ?? 0) / 2_000).toBeLessThan((atJupiter.get('D') ?? 0) / 2_000);
  });

  it('is deterministic per moon', () => {
    expect(minorMoonHabitat('Himalia', 85, jupiter).type).toBe(minorMoonHabitat('Himalia', 85, jupiter).type);
    expect(minorMoonHabitat('Himalia', 85, jupiter).type).not.toBe(undefined);
  });

  /** The authored table is the one place the model is hand-written, so an unfilled entry has to read as "no settlement", never as a population of zero. */
  it('treats an unassigned world as unsettled rather than empty', () => {
    for (const world of Object.values(SETTLED_WORLDS)) {
      if (world.population === 0) continue;
      expect(world.population).toBeGreaterThan(0);
    }
    expect(settledWorldFor('earth')?.population ?? 0).toBe(SETTLED_WORLDS.earth.population);
    expect(settledWorldFor('not-a-body')).toBeUndefined();
  });

  it('covers every planet and major moon, so nothing has to be looked up to add an entry', () => {
    const ids = Object.keys(SETTLED_WORLDS);
    for (const id of ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']) {
      expect(ids).toContain(id);
    }
    // 8 planets + the 20 curated major moons.
    expect(ids).toHaveLength(28);
    expect(ids.filter((id) => id.startsWith('moon-'))).toHaveLength(20);
  });
});

describe('macroporosity draw', () => {
  const sample = (spectral: 'C' | 'S' | 'M', diameterKm: number, count = 4_000) =>
    Array.from({ length: count }, (_, n) => asteroidComposition(`rock-${n}`, spectral, diameterKm).macroporosity).sort(
      (left, right) => left - right,
    );

  /** Two 10 km C-types are not both exactly 35% void — porosity records an individual body's collisional history, which a size-and-type curve cannot know. */
  it('scatters bodies of the same size and type', () => {
    const xs = sample('C', 10);
    expect(xs.at(-1)! - xs[0]).toBeGreaterThan(0.2);
    const median = xs[Math.floor(xs.length / 2)];
    expect(median).toBeGreaterThan(0.3);
    expect(median).toBeLessThan(0.45);
  });

  it('stays inside physical bounds', () => {
    for (const spectral of ['C', 'S', 'M'] as const) {
      for (const diameterKm of [0.05, 1, 10, 150, 400]) {
        const xs = sample(spectral, diameterKm, 500);
        expect(xs[0]).toBeGreaterThanOrEqual(0.02);
        expect(xs.at(-1)!).toBeLessThanOrEqual(0.65);
      }
    }
  });

  it('is deterministic per body', () => {
    expect(asteroidComposition('433 Eros', 'S', 17).macroporosity).toBe(
      asteroidComposition('433 Eros', 'S', 17).macroporosity,
    );
    expect(asteroidComposition('433 Eros', 'S', 17).macroporosity).not.toBe(
      asteroidComposition('1 Ceres', 'S', 17).macroporosity,
    );
  });

  /** The point of the draw for Asteroid Caves: the gate used to be all-or-nothing per spectral type, since the curve put stony bodies exactly on the 25% threshold. */
  it('turns the cave porosity gate into a real roll for borderline types', () => {
    const passRate = (spectral: 'C' | 'S') =>
      sample(spectral, 10).filter((porosity) => porosity >= 0.25).length / 4_000;
    expect(passRate('S')).toBeGreaterThan(0.2);
    expect(passRate('S')).toBeLessThan(0.8);
    // C-types sit well clear of the threshold, so they still almost always qualify.
    expect(passRate('C')).toBeGreaterThan(0.8);
  });

  it('leaves monoliths solid', () => {
    const monoliths = Array.from({ length: 4_000 }, (_, n) => asteroidComposition(`m-${n}`, 'S', 5)).filter(
      (composition) => composition.isMonolithic,
    );
    expect(monoliths.length).toBeGreaterThan(0);
    for (const composition of monoliths) expect(composition.macroporosity).toBeCloseTo(0.03, 6);
  });
});

describe('millennial sphere pressure wall', () => {
  const rMax = maxSpinRadiusM('fiber');

  /** Linear in radius at constant pressure — the property that makes it bite only at the top end. */
  it('scales with radius, not with area', () => {
    expect(pressureWallKgPerM2(2 * 1000, rMax) / pressureWallKgPerM2(1000, rMax)).toBeCloseTo(2, 6);
    expect(pressureWallKgPerM2(10 * 1000, rMax) / pressureWallKgPerM2(1000, rMax)).toBeCloseTo(10, 6);
  });

  /** 13-in-a-sphere packing, two levels: wall area rises as (13k²)^d while each wall thins as k^d. */
  it('discounts the wall for nested compartments', () => {
    expect(MILLENNIAL_COMPARTMENT_WALL_FACTOR).toBeCloseTo((13 * SPHERE_PACKING_RATIO_13 ** 3) ** 2, 6);
    expect(MILLENNIAL_COMPARTMENT_WALL_FACTOR).toBeCloseTo(0.383, 3);
  });

  /** Where the wall overtakes the 10 t/m² shielding it sits inside — the zero-g echo of the rotating types' structural crossover. */
  it.each(['fiber', 'metal'] as const)('puts the shielding crossover at 5.06x %s r_max', (tier) => {
    const tierMax = maxSpinRadiusM(tier);
    const crossoverM = 5.06 * tierMax;
    expect(pressureWallKgPerM2(crossoverM, tierMax)).toBeCloseTo(SHIELDING_KG_PER_M2, -2);
  });

  /**
   * The atmosphere is a mass import like any other, and this type was the only one not paying for it.
   * Every other pressurised habitat buys its air through `internalLoadKgPerM2`'s `ρ·h` term on each
   * floor, and that accounting is exact rather than approximate — which this checks against a
   * dumbbell, whose decks enclose its spheres' whole volume.
   */
  it('charges the sphere for its air, exactly as a floored habitat already does', () => {
    for (const radiusM of [600, 5_880, 25_000]) {
      const volumeM3 = (4 / 3) * Math.PI * radiusM ** 3;
      expect(millennialSphereAirMassKg(radiusM)).toBeCloseTo(volumeM3 * CABIN_AIR_DENSITY_KG_PER_M3, -3);
    }
    // A dumbbell's per-deck air term already sums to ρ·V over its spheres: floor area is V/h and each
    // m² is charged ρ·h. So the two types were never inconsistent in *intent*, only in coverage.
    const sphereRadiusM = 1_000;
    const airViaDecks =
      dumbbellFloorAreaM2(sphereRadiusM, 4) * (internalLoadKgPerM2(DUMBBELL_FLOOR_SPACING_M) - 3_000);
    const airDirect = 4 * (4 / 3) * Math.PI * sphereRadiusM ** 3 * CABIN_AIR_DENSITY_KG_PER_M3;
    expect(airViaDecks).toBeCloseTo(airDirect, -3);
  });

  /**
   * Both r³ terms overtake the r² shielding, and the air gets there two orders of magnitude earlier —
   * at 25 km against the wall's 458 km. How far the air wins by is a fact about the material: fiber's
   * thin wall loses to its own air by 18×, maraging steel's 8× thicker one only by ~2×.
   */
  it('is beaten by its own air long before its pressure wall', () => {
    const airCrossoverM = (3 * SHIELDING_KG_PER_M2) / CABIN_AIR_DENSITY_KG_PER_M3;
    expect(airCrossoverM).toBeCloseTo(25_000, 0);
    const shellAreaAt = (radiusM: number) => 4 * Math.PI * radiusM ** 2;
    expect(millennialSphereAirMassKg(airCrossoverM)).toBeCloseTo(
      shellAreaAt(airCrossoverM) * SHIELDING_KG_PER_M2,
      -6,
    );
    // Air-to-wall is a fixed ratio at every radius, scaling with the tier's r_max.
    const airOverWall = (tier: 'fiber' | 'metal', radiusM: number) =>
      millennialSphereAirMassKg(radiusM) / (shellAreaAt(radiusM) * pressureWallKgPerM2(radiusM, maxSpinRadiusM(tier)));
    expect(airOverWall('fiber', 1_000)).toBeCloseTo(airOverWall('fiber', 400_000), 6);
    expect(airOverWall('fiber', 1_000)).toBeCloseTo(18.3, 1);
    expect(airOverWall('metal', 1_000)).toBeCloseTo(airOverWall('fiber', 1_000) * (maxSpinRadiusM('metal') / rMax), 6);
    expect(airOverWall('metal', 1_000)).toBeGreaterThan(1);
  });

  it('never buys a bigger sphere than shielding alone would, and self-limits', () => {
    for (const budgetKg of [1e12, 1e15, 1e18, 1e21]) {
      const solved = millennialSphereRadiusM(budgetKg, rMax);
      const shieldingOnly = Math.sqrt(budgetKg / (SHIELDING_KG_PER_M2 * 4 * Math.PI));
      expect(solved).toBeLessThanOrEqual(shieldingOnly);
      expect(millennialSphereMassKg(solved, rMax)).toBeLessThanOrEqual(budgetKg * 1.000001);
    }
    // A 10^9x richer host buys far less than the 10^4.5x radius shielding alone would imply.
    const ratio = millennialSphereRadiusM(1e21, rMax) / millennialSphereRadiusM(1e12, rMax);
    expect(ratio).toBeLessThan(10_000);
  });

  it('is a rounding error on an ordinary sphere', () => {
    // The median sphere is a couple of km across; the wall is under 1% of its shielding there.
    expect(pressureWallKgPerM2(2_640, rMax) / SHIELDING_KG_PER_M2).toBeLessThan(0.01);
    const budgetKg = millennialSphereMassKg(2_640, rMax);
    expect(millennialSphereRadiusM(budgetKg, rMax) / 2_640).toBeGreaterThan(0.99);
  });

  /** Metal tier has 8.4x less r_max, so it pays 8.4x more wall for the same radius — the same trap it hits everywhere else. */
  it('charges a metal-tier host far more for the same sphere', () => {
    expect(pressureWallKgPerM2(5_000, maxSpinRadiusM('metal')) / pressureWallKgPerM2(5_000, rMax)).toBeCloseTo(
      rMax / maxSpinRadiusM('metal'),
      3,
    );
  });
});

describe('energy use', () => {
  const composition = asteroidComposition('energy', 'C', 8);
  const designFor = (type: HabitatType) => habitatDesign('energy', type, composition, 2.7, 2.4);
  const energyRow = (type: HabitatType) =>
    habitatRows(designFor(type)).find((row) => row.label === 'Energy use');

  it('derives the ambient figure from comfort lighting, not daylight', () => {
    // 500 lux (a bright indoor level) at 160 lm/W, averaged over a 14-hour lit day.
    expect(AMBIENT_LIGHTING_W_PER_M2).toBeCloseTo((500 / 160) * (14 / 24), 2);
    // Direct sunlight is ~100,000 lux; reproducing it would cost two orders of magnitude more.
    expect(AMBIENT_LIGHTING_W_PER_M2).toBeLessThan((100_000 / 160) * (14 / 24) * 0.01);
  });

  it('charges lighting only to the artificially lit types', () => {
    const areaM2 = 1e9;
    // Sunlit designs run on mirrors, whose mass notes/distribution.md establishes never binds.
    expect(habitatLightingW('stanfordTorus', areaM2)).toBe(0);
    expect(habitatLightingW('oneillClassic', areaM2)).toBe(0);
    expect(habitatLightingW('tentedAsteroid', areaM2)).toBe(0);
    expect(habitatLightingW('kalpana', areaM2)).toBeCloseTo(areaM2 * AMBIENT_LIGHTING_W_PER_M2, 0);
    expect(habitatLightingW('hempsell', areaM2)).toBeCloseTo(areaM2 * AMBIENT_LIGHTING_W_PER_M2, 0);
  });

  /** A weightless habitat has no landscape to illuminate — only the packed structure people are in, which scales with population and so already sits inside POWER_PER_RESIDENT_W. */
  it('charges no floor lighting where there is no floor', () => {
    expect(habitatLightingW('millennialSphere', undefined)).toBe(0);
    expect(habitatLightingW('asteroidCaves', undefined)).toBe(0);
    expect(designFor('millennialSphere').habitableAreaM2).toBeUndefined();
  });

  it('totals per-capita draw plus floor lighting', () => {
    expect(habitatPowerW('kalpana', 1_000, 1e6)).toBeCloseTo(
      1_000 * POWER_PER_RESIDENT_W + 1e6 * AMBIENT_LIGHTING_W_PER_M2,
      0,
    );
    expect(habitatPowerW('stanfordTorus', 1_000, 1e6)).toBeCloseTo(1_000 * POWER_PER_RESIDENT_W, 0);
  });

  /** A cylinder's sun mirror lights the innermost level, the one floor sunlight down the axis reaches, for free. */
  describe('a stacking cylinder’s sun mirror', () => {
    const cylinder = { hullCount: 2, spinRadiusM: 5_000, lengthM: 6_500, ceilingHeightM: 200 };

    it('lights the whole floor of a single-level cylinder', () => {
      for (const levelCount of [undefined, 1]) {
        expect(mirrorLitAreaM2('kalpana', { ...cylinder, levelCount })).toBeCloseTo(2 * 2 * Math.PI * 5_000 * 6_500, 0);
      }
    });

    it('lights only the innermost level of a stack, up to MIRROR_MAX_LEVELS', () => {
      for (const type of ['kalpana', 'hempsell'] as const) {
        expect(mirrorLitAreaM2(type, { ...cylinder, levelCount: 6 })).toBeCloseTo(2 * 2 * Math.PI * 4_000 * 6_500, 0);
        expect(mirrorLitAreaM2(type, { ...cylinder, levelCount: MIRROR_MAX_LEVELS })).toBeGreaterThan(0);
        expect(mirrorLitAreaM2(type, { ...cylinder, levelCount: MIRROR_MAX_LEVELS + 1 })).toBe(0);
      }
    });

    it('is on the Kalpana and Hempsell only', () => {
      expect(mirrorLitAreaM2('oneillClassic', { ...cylinder, levelCount: 1 })).toBe(0);
      expect(mirrorLitAreaM2('bishopRing', { ...cylinder, levelCount: 1 })).toBe(0);
    });

    it('takes its floor off the lighting bill, and the power plant with it', () => {
      expect(habitatLightingW('kalpana', 1e9, 4e8)).toBeCloseTo(6e8 * AMBIENT_LIGHTING_W_PER_M2, 0);
      expect(habitatLightingW('kalpana', 1e9, 2e9)).toBe(0);
      // Generated designs: read the credit back off the stored geometry and check it was what sized the arrays.
      for (let index = 0; index < 60; index++) {
        const design = habitatDesign(`mirror-${index}`, index % 2 === 0 ? 'kalpana' : 'hempsell', composition, 1.5, 1.4);
        const geometry = design.geometry as RotatingDesign;
        const litM2 = mirrorLitAreaM2(design.type, geometry);
        expect(litM2 > 0, `${design.type} at ${geometry.levelCount ?? 1} levels`).toBe((geometry.levelCount ?? 1) <= MIRROR_MAX_LEVELS);
        expect(litM2).toBeLessThanOrEqual(design.habitableAreaM2! * (1 + 1e-9));
        expect(designPowerW(design)).toBeCloseTo(habitatPowerW(design.type, design.population!, design.habitableAreaM2, litM2), 0);
        expect(geometry.solarArrayAreaM2).toBeCloseTo(solarPower(designPowerW(design), 1.5).solarArrayAreaM2!, 0);
      }
    });
  });

  it('reports a row for every inhabited type and none for the rest', () => {
    for (const type of ['stanfordTorus', 'kalpana', 'dumbbell', 'millennialSphere'] as const) {
      expect(energyRow(type)).toBeDefined();
    }
    for (const type of ['miningComplex', 'miningRemains', 'undeveloped', 'solarDatacenter'] as const) {
      expect(energyRow(type)).toBeUndefined();
    }
  });

  /** Lighting is a rounding error on a packed habitat and a real share of a sparse one — the reason it is worth surfacing separately at all. */
  it('names the lighting share only where it is material', () => {
    expect(energyRow('stanfordTorus')!.value).not.toContain('lighting');
    const perM2 = (density: number) => AMBIENT_LIGHTING_W_PER_M2 / (AMBIENT_LIGHTING_W_PER_M2 + (density / 1e6) * POWER_PER_RESIDENT_W);
    expect(perM2(30_000)).toBeLessThan(0.02);
    expect(perM2(1_000)).toBeGreaterThan(0.25);
  });

  it('keeps a dumbbell from lighting floors nobody lives on', () => {
    const design = designFor('dumbbell');
    const geometry = design.geometry as DumbbellDesign;
    const builtKm2 = design.habitableAreaM2! / 1e6;
    // Read straight off the design record. This used to parse the rendered 'Density', 'Spheres' and
    // 'Sphere radius' rows back out of their formatted strings, which forced a 2% tolerance to
    // absorb formatDensity's two-significant-figure rounding — the numbers are exact now.
    expect(Math.abs((builtKm2 * geometry.densityPerKm2) / design.population! - 1)).toBeLessThan(1e-9);
    // ...and never more floor than the spheres geometrically hold.
    const capacityM2 =
      ((4 / 3) * Math.PI * geometry.sphereRadiusM ** 3 * geometry.sphereCount) / DUMBBELL_FLOOR_SPACING_M;
    expect(design.habitableAreaM2!).toBeLessThanOrEqual(capacityM2 * 1.001);
  });
});

describe('tented population density', () => {
  const sampleAt = (areaKm2: number, count = 6_000) =>
    Array.from({ length: count }, (_, n) => tentedPopulationDensity(`tented-${n}`, areaKm2)).sort(
      (left, right) => left - right,
    );

  it('centres on the reference density at the reference area', () => {
    const sample = sampleAt(TENTED_DENSITY_REFERENCE_AREA_KM2);
    const median = sample[Math.floor(sample.length / 2)];
    expect(median / TENTED_DENSITY_REFERENCE_PER_KM2).toBeGreaterThan(0.9);
    expect(median / TENTED_DENSITY_REFERENCE_PER_KM2).toBeLessThan(1.1);
  });

  /** notes/types.md pins this type at "low hundreds per km²" — the gradient has to stay inside that across a 7,900× span of enclosed area. */
  it('stays in the low hundreds across the range notes/types.md describes', () => {
    for (const areaKm2 of [6_300, 21_000, 155_000, 50_000_000]) {
      const median = tentedMedianDensityPerKm2(areaKm2);
      expect(median).toBeGreaterThan(100);
      expect(median).toBeLessThan(450);
    }
  });

  /** Tented Asteroid now reaches 0.2 km hosts, far below what that "low hundreds" figure described. Three km² of ground under one membrane is a settlement, not a landscape. */
  it('reads as a dense settlement on a small tented body', () => {
    const areaOf = (diameterKm: number) => Math.PI * diameterKm ** 2;
    expect(tentedMedianDensityPerKm2(areaOf(1))).toBeGreaterThan(2_000);
    expect(tentedPopulationDensity('small', areaOf(0.5))).toBeLessThanOrEqual(TENTED_DENSITY_MAX_PER_KM2);
    // ...and still walks down monotonically to the dwarf planets.
    const ladder = [1, 5, 20, 100, 2_000].map((d) => tentedMedianDensityPerKm2(areaOf(d)));
    for (let i = 1; i < ladder.length; i++) expect(ladder[i]).toBeLessThan(ladder[i - 1]);
  });

  it('thins out with enclosed area, onto a floor', () => {
    const medians = [6_300, 21_000, 155_000, 5_000_000, 50_000_000].map((a) => tentedMedianDensityPerKm2(a));
    for (let i = 1; i < medians.length; i++) expect(medians[i]).toBeLessThan(medians[i - 1]);
    // Decays onto the floor asymptotically — approaches it from above, never reaches it.
    expect(tentedMedianDensityPerKm2(1e12)).toBeGreaterThan(TENTED_DENSITY_FLOOR_PER_KM2);
    expect(tentedMedianDensityPerKm2(1e12)).toBeLessThan(TENTED_DENSITY_FLOOR_PER_KM2 * 1.01);
  });

  it('actually varies between bodies, where it used to be a flat 200/km²', () => {
    const sample = sampleAt(TENTED_DENSITY_REFERENCE_AREA_KM2);
    expect(sample.at(-1)! / sample[0]).toBeGreaterThan(8);
    expect(sample[0]).toBeGreaterThanOrEqual(TENTED_DENSITY_MIN_PER_KM2);
    expect(sample.at(-1)!).toBeLessThanOrEqual(TENTED_DENSITY_MAX_PER_KM2);
  });

  it('is deterministic per object', () => {
    expect(tentedPopulationDensity('134340 Pluto', 5e6)).toBe(tentedPopulationDensity('134340 Pluto', 5e6));
    expect(tentedPopulationDensity('134340 Pluto', 5e6)).not.toBe(tentedPopulationDensity('136472 Makemake', 5e6));
  });

  /** Both surface types share one distribution shape, so the spread — the amount of variety — must match. */
  it('has the same relative spread as the rotating draw', () => {
    const spread = (xs: number[]) => xs[Math.floor(0.9 * xs.length)] / xs[Math.floor(0.1 * xs.length)];
    const tented = spread(sampleAt(TENTED_DENSITY_REFERENCE_AREA_KM2));
    const rotating = spread(
      Array.from({ length: 6_000 }, (_, n) => rotatingPopulationDensity(`tented-${n}`, 50)).sort((a, b) => a - b),
    );
    expect(tented / rotating).toBeCloseTo(1, 1);
  });
});

/** One Millennial Sphere on a fixed host, so only the per-object thermal-load draw varies. */
function sphereDesignFor(identity: string, composition: ReturnType<typeof asteroidComposition>) {
  return habitatDesign(identity, 'millennialSphere', composition, 2.7, 2.4);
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
      (id) => sphereDesignFor(id, composition).population ?? 0,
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

/**
 * A fixed table of generated habitats, one per type, pinned to the exact values the generator
 * produced when this table was written.
 *
 * This is the ratchet for refactors of the sizing pipeline. Habitat assignment reads four seeded
 * streams, and the *order* draws come off the shared 'habitatSizing' stream is load-bearing:
 * proceduralHabitat's eligibility gate independently re-derives that stream's first value (the
 * O'Neill hull count), so anything that consumes a draw ahead of it silently reassigns all ~1.5M
 * catalogue objects. That damage is invisible in a unit test of any individual helper and only
 * shows up as a changed public/data/*.bin — a 20 s pipeline run away. This catches it in a second.
 *
 * Cases are chosen to cover every branch of the sizing switch, and specifically to exercise each
 * stream: oneillClassic takes the 'habitatSizing' draw (it is the only paired type, so the only one
 * that rolls a hull count); kalpana and hempsell take the 'habitatLevels' draw (stacked decks);
 * stanfordTorus takes neither; dumbbell and miningComplex each reach the 'habitatSizing' draw by a
 * different route.
 *
 * A failure here means habitat assignment moved. If that was deliberate, regenerate the table and
 * re-run `npm run data:habitats && npm run data:statistics`.
 *
 * Last regenerated when a rotating habitat past its structural ceiling started building more hulls
 * rather than leaving the rest of its rock unused (rotatingHullCount). Exactly the two rows on hosts past
 * the ceiling moved — the 18 km metal torus (now ~480 hulls) and the 6 km metal Diskworld — and no type
 * did: the type draw never sees the hull count.
 *
 * Before that, regenerated when the metal tier was refined from crude Fe-Ni to maraging steel (r_max 1.96 →
 * 10.8 km) and D/P/T moved from carbon fiber to PBO. Exactly the four X-type rows moved, all by type
 * — a stronger hull makes bigger designs eligible on the same rock, which changes the weighted draw —
 * so each was re-pinned on an X host that still lands on its type. No non-metal row moved. A D-type
 * row was added so the polymer tier is pinned too.
 *
 * Before that, extended when the Modular station took over the smallest hosts from the Millennial Sphere —
 * one row added, and none moved: the hosts it took are all far under any row's.
 *
 * Before that, regenerated when the Bernal sphere's land widened from ±20° to ±38° of latitude — one row
 * moved (its population, 1.36x up: 1.8x the floor, on a slightly smaller sphere now that floor costs
 * mass), no type did. Before that, when the Millennial Sphere started paying for its own atmosphere —
 * one row moved, no type did. Before that, when dumbbell decks started carrying their internal load and the
 * cylinders' deck spacing became a draw. Worth noting what that showed: **no `type` moved**, and only two
 * populations did — the dumbbell (9.6x down, now that its floors cost mass) and the kalpana (its
 * ceiling is drawn). A change to either quantity that moved a *third* row would have meant a draw
 * had shifted, which is the failure this table exists to catch.
 */
const GOLDEN_HABITATS: {
  identity: string;
  spectralType: SimplifiedSpectralType;
  diameterKm: number;
  a: number;
  e: number;
  iDeg: number;
  type: HabitatType;
  population: number | undefined;
}[] = [
  { identity: 'golden-4', spectralType: 'S', diameterKm: 18, a: 5.2, e: 0.05, iDeg: 12, type: 'dumbbell', population: 248819053.04927716 },
  { identity: 'golden-4', spectralType: 'X', diameterKm: 18, a: 1.1, e: 0.1, iDeg: 5, type: 'stanfordTorus', population: 28959290.055024095 },
  { identity: 'golden-4', spectralType: 'C', diameterKm: 0.3, a: 1.1, e: 0.1, iDeg: 5, type: 'bernalSphere', population: 6159.948319060025 },
  { identity: 'golden-3', spectralType: 'C', diameterKm: 6, a: 1.1, e: 0.1, iDeg: 5, type: 'oneillClassic', population: 32048396.02655094 },
  { identity: 'golden-3', spectralType: 'C', diameterKm: 0.3, a: 1.1, e: 0.1, iDeg: 5, type: 'kalpana', population: 35112.12212022426 },
  { identity: 'golden-3', spectralType: 'X', diameterKm: 0.3, a: 5.2, e: 0.05, iDeg: 12, type: 'hempsell', population: 34308.050255527734 },
  { identity: 'golden-3', spectralType: 'X', diameterKm: 6, a: 5.2, e: 0.05, iDeg: 12, type: 'diskworld', population: 12802804.425180338 },
  { identity: 'golden-3', spectralType: 'X', diameterKm: 18, a: 5.2, e: 0.05, iDeg: 12, type: 'robinsonTerrarium', population: 1460506.6098072238 },
  { identity: 'golden-3', spectralType: 'D', diameterKm: 0.3, a: 1.1, e: 0.1, iDeg: 5, type: 'kalpana', population: 31346.86730778724 },
  { identity: 'golden-0', spectralType: 'C', diameterKm: 0.3, a: 1.1, e: 0.1, iDeg: 5, type: 'millennialSphere', population: 98747.44644481929 },
  { identity: 'golden-2', spectralType: 'C', diameterKm: 150, a: 1.15, e: 0.25, iDeg: 12, type: 'tentedCraters', population: 7115226.749251881 },
  { identity: 'golden-0', spectralType: 'C', diameterKm: 150, a: 1.1, e: 0.1, iDeg: 5, type: 'tentedAsteroid', population: 16189805.27562654 },
  { identity: 'golden-0', spectralType: 'C', diameterKm: 60, a: 1.1, e: 0.1, iDeg: 5, type: 'asteroidCaves', population: 96578488.56900138 },
  { identity: 'golden-0', spectralType: 'C', diameterKm: 0.06, a: 1.1, e: 0.1, iDeg: 5, type: 'modular', population: 251.9976187199493 },
  { identity: 'golden-3', spectralType: 'S', diameterKm: 0.3, a: 1.15, e: 0.25, iDeg: 12, type: 'solarDatacenter', population: undefined },
  { identity: 'golden-0', spectralType: 'S', diameterKm: 0.3, a: 1.1, e: 0.1, iDeg: 5, type: 'beamedEnergyComplex', population: undefined },
  { identity: 'golden-5', spectralType: 'X', diameterKm: 0.3, a: 1.1, e: 0.1, iDeg: 5, type: 'miningComplex', population: undefined },
  { identity: 'golden-0', spectralType: 'M', diameterKm: 0.3, a: 1.1, e: 0.1, iDeg: 5, type: 'miningRemains', population: undefined },
  { identity: 'golden-0', spectralType: 'C', diameterKm: 0.3, a: 3.3, e: 0.2, iDeg: 15, type: 'undeveloped', population: undefined },
];

describe('golden habitats', () => {
  it('assigns every pinned object the same type and population it always has', () => {
    for (const golden of GOLDEN_HABITATS) {
      const habitat = generateHabitat(
        golden.identity,
        golden.spectralType,
        golden.diameterKm,
        golden.a,
        golden.e,
        golden.iDeg,
        classifyMinorPlanet(golden.a, golden.e),
      );
      expect(`${golden.identity}/${golden.diameterKm}km -> ${habitat.type}`).toBe(
        `${golden.identity}/${golden.diameterKm}km -> ${golden.type}`,
      );
      expect(habitat.design.population).toBe(golden.population);
    }
  });

  /**
   * Every type the generator can actually produce. The megastructures are excluded because they have
   * no procedural path to pin — `isEligible` refuses them on every host — and pinning them here would
   * assert the opposite of the property the "megastructures" block below exists to guarantee.
   */
  it('covers every generatable habitat type, so no branch of the sizing switch goes unpinned', () => {
    expect([...new Set(GOLDEN_HABITATS.map((golden) => golden.type))].sort()).toEqual(
      HABITAT_TYPE_ORDER.filter((type) => !SYNTHETIC_ONLY_TYPES.has(type)).sort(),
    );
  });
});

describe('megastructures', () => {
  const MEGA = ['bishopRing', 'mckendreeCylinder'] as const;

  /**
   * The property everything else here rests on. Note *how* it is enforced: BASE_TYPE_WEIGHT is read
   * as `[type] ?? 1`, so omitting these from that table would have given them weight one rather than
   * zero — they had to be gated. This sweeps a wide range of hosts to prove the gate, rather than
   * trusting the table.
   */
  it('can never be assigned to an asteroid, on any host', () => {
    for (const type of MEGA) expect(SYNTHETIC_ONLY_TYPES.has(type)).toBe(true);
    for (const spectralType of ['C', 'S', 'M', 'X', 'V', 'D'] as const) {
      for (const diameterKm of [0.2, 1, 8, 20, 60, 150, 900]) {
        for (const [a, e, iDeg] of [[1.1, 0.1, 5], [2.7, 0.1, 5], [5.2, 0.05, 12], [40, 0.2, 15]] as const) {
          const habitat = generateHabitat(
            `mega-${spectralType}-${diameterKm}-${a}`,
            spectralType,
            diameterKm,
            a,
            e,
            iDeg,
            classifyMinorPlanet(a, e),
          );
          expect(MEGA).not.toContain(habitat.type);
        }
      }
    }
  });

  /** Exotic tiers exist only for these, and `materialTier` is what guarantees no rock reaches them. */
  it('is the only reason the exotic tiers exist, and no spectral type maps to one', () => {
    for (const spectralType of ['C', 'B', 'P', 'T', 'D', 'K', 'S', 'Q', 'V', 'M', 'X'] as const) {
      expect(['fiber', 'polymer', 'metal']).toContain(materialTier(spectralType));
    }
    expect(maxSpinRadiusM('nanotube') / 1000).toBeCloseTo(2352, 0);
    expect(maxSpinRadiusM('graphene') / 1000).toBeCloseTo(3012, 0);
    // Both canonical designs sit inside the nanotube ceiling — the check that the published radii and
    // this model's own r_max/2 rule agree, with no tuning on either side.
    expect(1_000_000).toBeLessThan(maxUsefulSpinRadiusM('nanotube'));
    expect(460_000).toBeLessThan(maxUsefulSpinRadiusM('nanotube'));
  });

  /**
   * The Bishop ring's whole argument, in one assertion: a full atmospheric column is the radiation
   * shield, so the type needs no regolith at all. 10,329 kg/m² against SHIELDING_KG_PER_M2's 10,000.
   */
  it('roofs the Bishop ring with its own sky instead of shielding', () => {
    const geometry = ROTATING_GEOMETRY.bishopRing;
    expect(geometry.openToSpace).toBe(true);
    expect(geometry.shieldedCoefficient).toBe(0);
    expect(FULL_AIR_COLUMN_KG_PER_M2 / SHIELDING_KG_PER_M2).toBeCloseTo(1.03, 2);

    const radiusM = 1_000_000;
    const rMax = maxSpinRadiusM('nanotube');
    const plan: DeckPlan = { ceilingHeightM: DEFAULT_CEILING_HEIGHT_M, stacked: false };
    const mass = rotatingMassBreakdownKg(geometry, radiusM, rMax, plan);
    expect(mass.shieldingKg).toBe(0);
    // Its floor carries the whole column, not one sealed level's ρ·h — 8.6x a 1 km ceiling.
    const areaM2 = rotatingFloorAreaM2(geometry, radiusM, plan);
    expect(mass.internalKg / areaM2).toBeCloseTo(FLOOR_FIXED_LOAD_KG_PER_M2 + FULL_AIR_COLUMN_KG_PER_M2, 6);
    // Unpaired, and its "length" coefficient is really its width: 500 km across a 1,000 km ring.
    expect(geometry.alwaysPaired).toBeUndefined();
    expect(geometry.lengthCoefficient! * radiusM).toBe(500_000);
    expect(areaM2).toBeCloseTo(2 * Math.PI * radiusM * 500_000, -6);
  });

  /**
   * A Bishop ring stretched along its axis: open to the axis, roofed by its own sky, its land the whole
   * lateral wall — paired end to end, and stacking spaciously, from 1 km up.
   */
  it('opens the McKendree cylinder to its axis like a Bishop ring, and stacks it at megastructure spacing', () => {
    const geometry = ROTATING_GEOMETRY.mckendreeCylinder;
    expect(geometry.multiDeck).toBe(true);
    expect(geometry.alwaysPaired).toBe(true);
    // No roof and no shielding: its air is the shield, as the ring's is.
    expect(geometry.openToSpace).toBe(true);
    expect(geometry.shieldedCoefficient).toBe(0);
    // Lit by a linear sun down its axis, so every floor — open surface and decks — is billed for light.
    expect(HABITAT_SUNLIT.mckendreeCylinder).toBe(false);
    expect(geometry.ceilingRangeM).toEqual([1_000, 5_000]);
    // Its floor is an ordinary cylinder's generous ceiling, so the ranges meet and never overlap.
    expect(geometry.ceilingRangeM![0]).toBe(DECK_SPACING_MAX_M);

    // L = 10R, and the land is the whole lateral wall: 2πR·10R = 20πR².
    expect(geometry.lengthCoefficient).toBe(10);
    expect(geometry.habitableCoefficient).toBeCloseTo(20 * Math.PI, 6);
    const radiusM = 460_000;
    const plan: DeckPlan = { ceilingHeightM: 5_000, stacked: false };
    expect(rotatingFloorAreaM2(geometry, radiusM, plan)).toBeCloseTo(2 * Math.PI * radiusM * 10 * radiusM, -6);
    const mass = rotatingMassBreakdownKg(geometry, radiusM, maxSpinRadiusM('nanotube'), plan);
    expect(mass.shieldingKg).toBe(0);

    // Every drawn ceiling stays in band, and at 460 km every one of them can stack.
    for (let index = 0; index < 400; index++) {
      const plan = deckPlanFor(`mckendree-${index}`, 'mckendreeCylinder');
      expect(plan.ceilingHeightM).toBeGreaterThanOrEqual(1_000);
      expect(plan.ceilingHeightM).toBeLessThanOrEqual(5_000);
      expect(canStackAtRadiusM(geometry, 460_000, plan.ceilingHeightM)).toBe(true);
    }
  });
});

describe('determinism', () => {
  it('always resolves the same object to the same habitat', () => {
    const first = generateHabitat('433 Eros', 'S', 16.8, 1.458, 0.223, 10.83, 'neo');
    const second = generateHabitat('433 Eros', 'S', 16.8, 1.458, 0.223, 10.83, 'neo');
    expect(second.type).toBe(first.type);
    expect(second.design.population).toBe(first.design.population);
    // Deep equality on the record rather than on the rendered rows, which is strictly stronger:
    // the formatters round, so a drift smaller than a displayed digit used to pass this.
    expect(second.design).toEqual(first.design);
  });

  it('gives every inhabited type a positive population and every type its parameters', () => {
    const seen = new Set<string>();
    for (const [a, e, i] of [[1.1, 0.1, 5], [2.6, 0.12, 8], [3.3, 0.2, 15], [5.2, 0.05, 12], [44, 0.08, 5]] as const) {
      for (const habitat of samplePopulation(2000, a, e, i)) {
        if (seen.has(habitat.type)) continue;
        seen.add(habitat.type);
        // Every number on the record is finite — caught at the source, rather than downstream as
        // the string "NaN" appearing in a rendered row.
        for (const value of numericLeaves(habitat.design)) {
          expect(Number.isFinite(value)).toBe(true);
        }
        const rows = habitatRows(habitat.design);
        if (habitat.type === 'undeveloped') {
          expect(rows).toHaveLength(0);
          continue;
        }
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
          expect(row.value).not.toMatch(/NaN|Infinity|undefined/);
        }
        if (HABITAT_VOCATION[habitat.type] === 'habitat') {
          expect(habitat.design.population).toBeGreaterThan(0);
          expect(Number.isFinite(habitat.design.population)).toBe(true);
        }
      }
    }
    // The sweep should exercise most of the catalogue, not one or two lucky types.
    expect(seen.size).toBeGreaterThan(10);
  });
});

/** Every number anywhere in a design record, so a finiteness check can't miss a nested field. */
function numericLeaves(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (Array.isArray(value)) return value.flatMap(numericLeaves);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(numericLeaves);
  return [];
}

describe('modular stations', () => {
  const sizes = Array.from({ length: 60 }, (_, k) => 0.02 + k * 0.002);
  const designs = sizes.flatMap((diameterKm) =>
    Array.from({ length: 12 }, (_, k) => generateHabitat(`modular-${k}`, 'C', diameterKm, 1.1, 0.1, 5, classifyMinorPlanet(1.1, 0.1))),
  );

  it('takes over below a 100 m Millennial Sphere, and never shares a host size with one', () => {
    const spheres = designs.filter((habitat) => habitat.type === 'millennialSphere');
    const stations = designs.filter((habitat) => habitat.type === 'modular');
    expect(stations.length).toBeGreaterThan(0);
    expect(spheres.length).toBeGreaterThan(0);
    for (const sphere of spheres) {
      if (sphere.design.geometry.kind !== 'millennialSphere') throw new Error('not a sphere');
      expect(sphere.design.geometry.radiusM).toBeGreaterThanOrEqual(MILLENNIAL_MIN_RADIUS_M);
    }
    const largestStationHost = Math.max(...stations.map((habitat) => habitat.composition!.diameterKm));
    const smallestSphereHost = Math.min(...spheres.map((habitat) => habitat.composition!.diameterKm));
    expect(largestStationHost).toBeLessThan(smallestSphereHost * 1.3);
  });

  it('is built of whole modules, at least the minimum, with radiators for all its people’s heat', () => {
    for (const station of designs.filter((habitat) => habitat.type === 'modular')) {
      const geometry = station.design.geometry;
      if (geometry.kind !== 'modular') throw new Error('not a station');
      expect(Number.isInteger(geometry.moduleCount)).toBe(true);
      expect(geometry.moduleCount).toBeGreaterThanOrEqual(MODULAR_MIN_MODULES);
      expect(station.design.population).toBeCloseTo(geometry.pressurisedVolumeM3 / MODULAR_VOLUME_PER_RESIDENT_M3, 6);
      expect(geometry.radiatorAreaM2).toBeGreaterThan(0);
      expect(validateHabitatDesign(station.design).errors).toEqual([]);
    }
  });

  it('runs on solar arrays in the inner system and on fusion past Jupiter', () => {
    const at = (a: number) => habitatDesign('modular-0', 'modular', asteroidComposition('modular-0', 'C', 0.06), a, a).geometry;
    const inner = at(1.1);
    const outer = at(SOLAR_POWER_MAX_AU * 2);
    if (inner.kind !== 'modular' || outer.kind !== 'modular') throw new Error('not a station');
    expect(inner.solarArrayAreaM2).toBeGreaterThan(0);
    expect(outer.solarArrayAreaM2).toBeUndefined();
  });
});

describe('a Millennial Sphere’s power', () => {
  it('is solar inside SOLAR_POWER_MAX_AU, enough for its people at 5 kW each, and fusion past it', () => {
    const composition = asteroidComposition('power-0', 'C', 2);
    const inner = habitatDesign('power-0', 'millennialSphere', composition, 2.7, 2.7);
    const outer = habitatDesign('power-0', 'millennialSphere', composition, SOLAR_POWER_MAX_AU * 2, SOLAR_POWER_MAX_AU * 2);
    if (inner.geometry.kind !== 'millennialSphere' || outer.geometry.kind !== 'millennialSphere') throw new Error('not a sphere');
    const powerW = (inner.population ?? 0) * POWER_PER_RESIDENT_W;
    expect(inner.geometry.solarArrayAreaM2! * (1361 / 2.7 ** 2) * 0.3).toBeCloseTo(powerW, -3);
    expect(outer.geometry.solarArrayAreaM2).toBeUndefined();
    expect(validateHabitatDesign(inner).errors).toEqual([]);
  });
});


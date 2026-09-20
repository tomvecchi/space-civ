import type { AsteroidComposition } from './asteroidComposition';
import { G0, maxSpinRadiusM, maxUsefulSpinRadiusM, STRUCTURAL_MATERIAL } from './asteroidComposition';
import {
  AMBIENT_LIGHTING_W_PER_M2,
  CAVE_USABLE_VOID_FRACTION,
  comfortSpinRadiusM,
  DUMBBELL_FLOOR_SPACING_M,
  HABITAT_ATMOSPHERIC_PRESSURE_PA,
  MILLENNIAL_COMPARTMENT_DEPTH,
  MILLENNIAL_COMPARTMENT_WALL_FACTOR,
  DUMBBELL_TETHER_RADIUS_RATIO,
  DECK_MIN_GRAVITY_FRACTION,
  DECK_SPACING_M,
  INTERNAL_LOAD_KG_PER_M2,
  MULTI_LEVEL_PROBABILITY,
  ROTATING_DENSITY_AREA_EXPONENT,
  ROTATING_DENSITY_FLOOR_PER_KM2,
  ROTATING_DENSITY_LOG_SIGMA,
  ROTATING_DENSITY_MAX_PER_KM2,
  ROTATING_DENSITY_MIN_PER_KM2,
  ROTATING_DENSITY_REFERENCE_AREA_KM2,
  ROTATING_DENSITY_REFERENCE_PER_KM2,
  ZEROG_OCCUPANCY_EXPONENT,
  ZEROG_OCCUPANCY_FLOOR,
  ZEROG_OCCUPANCY_REFERENCE_RADIUS_M,
  ZEROG_THERMAL_LOAD_MAX,
  ZEROG_THERMAL_LOAD_MIN,
  HABITAT_SUNLIT,
  HABITAT_VOCATION,
  isRotatingGeometryType,
  POWER_PER_RESIDENT_W,
  ROTATING_GEOMETRY,
  SHIELDING_KG_PER_M2,
  TENTED_CRATER_SURFACE_FRACTION,
  TENTED_DENSITY_FLOOR_PER_KM2,
  TENTED_DENSITY_MAX_PER_KM2,
  TENTED_DENSITY_MIN_PER_KM2,
  TENTED_DENSITY_REFERENCE_AREA_KM2,
  TENTED_DENSITY_REFERENCE_PER_KM2,
  VOLUME_PER_RESIDENT_M3,
  type HabitatType,
  type RotatingGeometry,
  type RotatingGeometryType,
} from './habitatCatalog';
import { seededRandom } from './proceduralSeed';

/**
 * How big a habitat of a given type ends up on a given asteroid, and how many people live in it —
 * notes/sizing.md's worked algorithms, one per geometry. Every type follows the same three-step
 * shape: convert the host's shielding-eligible mass into a size via that geometry's 10 t/m²
 * shielding budget, clamp against whatever ceiling the type actually runs into (structural for
 * rotating types, thermal for zero-g ones), then read a population off the result.
 */

const STEFAN_BOLTZMANN = 5.670374419e-8;
/** Solar constant at 1 AU, W/m². */
const SOLAR_CONSTANT_W_M2 = 1361;
/** Room temperature (K) and radiator emissivity — together `εσT⁴ ≈ 376 W/m²`, the budget a zero-g habitat's own skin has to shed waste heat into. */
const HABITAT_SKIN_TEMPERATURE_K = 293;
const HABITAT_EMISSIVITY = 0.9;
/** Reflective-coating absorptance for a habitat shell, per notes/sizing.md's Millennial Sphere section. */
const HABITAT_ABSORPTANCE = 0.2;

export interface HabitatParameter {
  label: string;
  value: string;
}

export interface HabitatMetrics {
  /** Residents, for the inhabited types. Undefined for industrial/mining/undeveloped, which have no permanent population. */
  population?: number;
  /** Ordered, display-ready rows — the parameter set genuinely differs per type (a cylinder has a length, a datacenter has a panel temperature), so this is assembled per geometry rather than forced into one shared shape. */
  parameters: HabitatParameter[];
  /**
   * Floor area the habitat has to light, m² — set by the types that have a floor at all. The
   * weightless types (Millennial Sphere, Asteroid Caves) leave it undefined on purpose: there is no
   * landscape to illuminate, only the packed structure people are actually in, which scales with
   * the population and so already sits inside POWER_PER_RESIDENT_W.
   */
  habitableAreaM2?: number;
}

/**
 * Every sized type ends its parameter list with this row: which constraint actually decided how
 * big the place is. It's the most interesting single fact about a habitat — a Millennial Sphere
 * past ~450 m is bounded by heat rejection rather than by volume, a metal-tier rotating habitat
 * above ~500 m by `r_max` rather than by its host's mass — and having it in the table, in the same
 * row for every type, makes those populations comparable at a glance.
 *
 * Only the sized types carry one. The industrial and mining types have no size constraint to name:
 * their array area is a construction-practicality assumption (see ARRAY_MASS_FRACTION_OF_HOST),
 * not a limit anything runs into.
 */
const LIMITING_FACTOR_LABEL = 'Limiting factor';

/**
 * Net radiating capacity of a habitat's own outer surface, W/m² — the `εσT⁴` budget at room
 * temperature less the sunlight the shell absorbs and has to shed before waste heat gets a share.
 * Averages absorbed sunlight over the whole sphere (hence the /4), per notes/sizing.md.
 *
 * Inside ~0.43 AU absorbed sunlight alone would push equilibrium above room temperature with zero
 * population inside; notes/types.md calls for a dedicated Saturn-ring-style radiator in that case,
 * so rather than returning a negative capacity this floors at 15% of the clean-sky budget, standing
 * in for that ring. Only ever reached by a handful of very-low-perihelion NEOs.
 */
export function habitatRadiatingCapacityWPerM2(distanceAU: number): number {
  const clearSky = HABITAT_EMISSIVITY * STEFAN_BOLTZMANN * HABITAT_SKIN_TEMPERATURE_K ** 4;
  const absorbedSolar = (HABITAT_ABSORPTANCE * SOLAR_CONSTANT_W_M2) / distanceAU ** 2 / 4;
  return Math.max(clearSky - absorbedSolar, clearSky * 0.15);
}

/**
 * The density a habitat of this size is built around, residents per km², before the per-object
 * draw — the power law documented on ROTATING_DENSITY_AREA_EXPONENT. A town-sized habitat centres
 * on a town's density, a country-sized one on a country's.
 */
export function rotatingMedianDensityPerKm2(floorAreaKm2: number): number {
  return medianDensityPerKm2(
    floorAreaKm2,
    ROTATING_DENSITY_REFERENCE_AREA_KM2,
    ROTATING_DENSITY_REFERENCE_PER_KM2,
    ROTATING_DENSITY_FLOOR_PER_KM2,
  );
}

/**
 * The density curve both habitable-surface types share: a power law on area decaying onto a floor.
 * Rotating habitats and tented bodies differ only in where it is anchored — the shape, the exponent
 * and the reasoning behind the floor are the same, so they are one function with two calibrations.
 */
function medianDensityPerKm2(
  areaKm2: number,
  referenceAreaKm2: number,
  referencePerKm2: number,
  floorPerKm2: number,
): number {
  const ratio = Math.max(areaKm2, 1e-6) / referenceAreaKm2;
  return floorPerKm2 + (referencePerKm2 - floorPerKm2) * ratio ** -ROTATING_DENSITY_AREA_EXPONENT;
}

/** Log-normal draw around a size-set median, clamped. Shared by both surface types so the spread, and therefore the amount of variety, is identical in each. */
function drawDensityPerKm2(identity: string, medianPerKm2: number, minPerKm2: number, maxPerKm2: number): number {
  const random = seededRandom(identity, 'habitatDensity');
  // Sum of three uniforms ≈ normal (mean 1.5, sd 0.5), which is plenty for flavour generation and
  // avoids a Box-Muller transform and its log/trig pair.
  const standardNormal = (random() + random() + random() - 1.5) / 0.5;
  // Clamp after exponentiating, not before, so the result can't land a hair outside the bounds.
  const density = medianPerKm2 * 10 ** (ROTATING_DENSITY_LOG_SIGMA * standardNormal);
  return Math.min(Math.max(density, minPerKm2), maxPerKm2);
}

/** The density a tented body of this enclosed area is built around, before the per-object draw. */
export function tentedMedianDensityPerKm2(enclosedAreaKm2: number): number {
  return medianDensityPerKm2(
    enclosedAreaKm2,
    TENTED_DENSITY_REFERENCE_AREA_KM2,
    TENTED_DENSITY_REFERENCE_PER_KM2,
    TENTED_DENSITY_FLOOR_PER_KM2,
  );
}

/**
 * How densely a tented body's enclosed ground is settled, residents per km² — the tented
 * counterpart to `rotatingPopulationDensity`, same distribution, own calibration. Replaces a flat
 * 200/km² that made every tented world identical apart from its size.
 */
export function tentedPopulationDensity(identity: string, enclosedAreaKm2: number): number {
  return drawDensityPerKm2(
    identity,
    tentedMedianDensityPerKm2(enclosedAreaKm2),
    TENTED_DENSITY_MIN_PER_KM2,
    TENTED_DENSITY_MAX_PER_KM2,
  );
}

/**
 * How densely this particular habitat's interior is settled, residents per km².
 *
 * Log-normal around `rotatingMedianDensityPerKm2(floorAreaKm2)`, with ROTATING_DENSITY_LOG_SIGMA of
 * spread. Log-normal rather than uniform because density is a ratio quantity spanning orders of
 * magnitude: uniform in linear space would make almost everything dense, and uniform in log space
 * would make the extremes as common as the ordinary case. This way most habitats are unremarkable
 * *for their size*, and the arcologies and the near-empty parklands are both genuinely uncommon.
 *
 * Note what is and isn't correlated. Density tracks *floor area*, a property of the finished
 * habitat — so a Kalpana that rolled one enormous floor and one that stacked ten levels settle at
 * different densities on identical rock, because they are different-sized places to live. Area is
 * decided first and nothing reads density back, so there is no circularity.
 *
 * Drawn from its own seed stream, deliberately: the 'habitatSizing' stream's first value is the
 * O'Neill hull count, which the eligibility gate re-derives independently, so inserting a draw
 * ahead of it would silently desync the gate from the sizing.
 */
export function rotatingPopulationDensity(identity: string, floorAreaKm2: number): number {
  return drawDensityPerKm2(
    identity,
    rotatingMedianDensityPerKm2(floorAreaKm2),
    ROTATING_DENSITY_MIN_PER_KM2,
    ROTATING_DENSITY_MAX_PER_KM2,
  );
}

/**
 * How hard this particular zero-g habitat runs against its own thermal ceiling, as a multiple of
 * what a plain sphere can radiate unaided — `zeroGOccupancy` for its size, times a per-object draw.
 *
 * `zeroGOccupancy` is the size term: how full a habitat of this size is typically built, declining
 * with radius (see ZEROG_OCCUPANCY_EXPONENT for why the ceiling stopped being a target).
 *
 * Two-sided log-normal: the upper half is tight (2× is ~2.5σ out, and needs external radiators),
 * the lower half is broad (0.1× is ~2.5σ out, and needs nothing but a decision not to fill the
 * place). Using one symmetric spread across an asymmetric range would either never reach 0.1× or
 * put implausible weight on habitats running at twice their unaided capacity.
 *
 * That draw is now *relative* — it varies a habitat around `zeroGOccupancy`, which sets how full
 * one of its size is typically built. At the reference radius the two coincide and this behaves
 * exactly as it always did; on a 200 km sphere the whole distribution slides down with the median,
 * so the asymmetry keeps its original meaning (radiators are still what the upper tail buys) while
 * ceasing to be reachable at all.
 */
export function zeroGOccupancy(radiatingAreaM2: number): number {
  // Equivalent sphere radius, so the Dumbbell's individual spheres and a rubble pile's cave system
  // are measured on the same scale as a Millennial Sphere rather than by their own shape.
  const equivalentRadiusM = Math.sqrt(radiatingAreaM2 / (4 * Math.PI));
  const ratio = Math.max(equivalentRadiusM, 1) / ZEROG_OCCUPANCY_REFERENCE_RADIUS_M;
  return ZEROG_OCCUPANCY_FLOOR + (1 - ZEROG_OCCUPANCY_FLOOR) * Math.min(ratio ** -ZEROG_OCCUPANCY_EXPONENT, 1);
}

export function zeroGThermalLoad(identity: string, radiatingAreaM2: number): number {
  const random = seededRandom(identity, 'habitatThermalLoad');
  const standardNormal = (random() + random() + random() - 1.5) / 0.5;
  const logSigma =
    standardNormal >= 0 ? Math.log10(ZEROG_THERMAL_LOAD_MAX) / 2.5 : -Math.log10(ZEROG_THERMAL_LOAD_MIN) / 3.6;
  const variation = 10 ** (logSigma * standardNormal);
  const load = zeroGOccupancy(radiatingAreaM2) * Math.min(Math.max(variation, ZEROG_THERMAL_LOAD_MIN), ZEROG_THERMAL_LOAD_MAX);
  // The 2x cap is a hard engineering limit, not a preference: past it the external radiator arrays
  // dominate the structure. Only ever reachable now on habitats small enough to sit near occupancy 1.
  return Math.min(load, ZEROG_THERMAL_LOAD_MAX);
}

/**
 * A plain-language read on a sampled density, so the variety is legible in the inspector rather
 * than being just another number. Absolute bands, not relative to the habitat's size class: what
 * matters is what the place feels like to stand in, and 200/km² is open country whether it got
 * there by being enormous or by being empty. The two bottom bands arrived with the area gradient
 — before that nothing could land below 500/km².
 */
function densityDescriptor(densityPerKm2: number): string {
  if (densityPerKm2 < 100) return 'wilderness';
  if (densityPerKm2 < 400) return 'rural';
  if (densityPerKm2 < 1200) return 'parkland';
  if (densityPerKm2 < 3000) return 'garden suburb';
  if (densityPerKm2 < 8000) return 'town';
  if (densityPerKm2 < 18000) return 'dense urban';
  return 'arcology';
}

/** Spin radius a geometry's shielding budget can afford on this host: `R_mass = √(shielding_mass / (10 t/m² · k_shielded · hulls))`. */
export function massBudgetSpinRadiusM(shieldingMassKg: number, shieldedCoefficient: number, hullCount: number): number {
  return Math.sqrt(shieldingMassKg / (SHIELDING_KG_PER_M2 * shieldedCoefficient * hullCount));
}

/**
 * How many hulls an O'Neill complex comprises. They're always built in matched pairs to control
 * precession, so 2 is the floor and the common case; notes/types.md allows rarer 4/6/8-cylinder
 * complexes. Each extra pair multiplies the shielding budget, so a larger complex needs a
 * correspondingly larger host — which is exactly why they should be rare, without needing a
 * separate rarity dial.
 */
function rollHullCount(random: () => number): number {
  const roll = random();
  if (roll < 0.72) return 2;
  if (roll < 0.9) return 4;
  if (roll < 0.97) return 6;
  return 8;
}

export function hullCountFor(type: HabitatType, random: () => number): number {
  return isRotatingGeometryType(type) && ROTATING_GEOMETRY[type].alwaysPaired ? rollHullCount(random) : 1;
}

/**
 * Radii of the levels stacked inward of a cylinder's 1 g floor, outermost first — one every
 * DECK_SPACING_M down to DECK_MIN_GRAVITY_FRACTION of the spin radius. Empty for every type that
 * doesn't stack, and empty below R = 5 km, where the 0.8 g line sits less than one spacing in.
 */
function deckRadiiM(geometry: RotatingGeometry, spinRadiusM: number, multiLevel: boolean): number[] {
  if (!multiLevel || !geometry.multiDeck || geometry.lengthCoefficient === undefined) return [];
  // Compared against the innermost radius rather than counted from `1 - DECK_MIN_GRAVITY_FRACTION`:
  // that subtraction is 0.19999999999999996 in binary floating point, which loses the level that
  // lands exactly on the 0.8 g line (a 5 km hull, the very first one that earns a second floor).
  const innermostM = spinRadiusM * DECK_MIN_GRAVITY_FRACTION;
  const radii: number[] = [];
  for (let index = 1; ; index++) {
    const radiusM = spinRadiusM - index * DECK_SPACING_M;
    if (radiusM < innermostM) return radii;
    radii.push(radiusM);
  }
}

/** Every floor of one hull — the 1 g surface first, then each stacked level. */
function floorsOf(
  geometry: RotatingGeometry,
  spinRadiusM: number,
  multiLevel: boolean,
): { areaM2: number; radiusM: number }[] {
  const lengthM = (geometry.lengthCoefficient ?? 0) * spinRadiusM;
  return [
    { areaM2: geometry.habitableCoefficient * spinRadiusM ** 2, radiusM: spinRadiusM },
    ...deckRadiiM(geometry, spinRadiusM, multiLevel).map((radiusM) => ({
      areaM2: 2 * Math.PI * radiusM * lengthM,
      radiusM,
    })),
  ];
}

/** Total floor area of one hull: the 1 g surface plus every stacked level. */
export function rotatingFloorAreaM2(geometry: RotatingGeometry, spinRadiusM: number, multiLevel: boolean): number {
  return floorsOf(geometry, spinRadiusM, multiLevel).reduce((total, floor) => total + floor.areaM2, 0);
}

/** Smallest spin radius with room for a level inside the 0.8 g line — 5 km at the current spacing. Below it the two designs are the same habitat and the roll has nothing to decide. */
export const MIN_MULTI_LEVEL_RADIUS_M = DECK_SPACING_M / (1 - DECK_MIN_GRAVITY_FRACTION);

/**
 * Whether this particular habitat stacks levels or spends the same mass on one larger floor — see
 * MULTI_LEVEL_PROBABILITY for why it's a roll rather than the area-maximising answer.
 *
 * Its own seed stream, like `rotatingPopulationDensity`: the 'habitatSizing' stream's first value
 * is the O'Neill hull count, which the eligibility gate re-derives independently, so a draw
 * inserted ahead of it would silently desync the gate from the sizing.
 */
export function buildsMultiLevel(identity: string, type: HabitatType): boolean {
  if (!isRotatingGeometryType(type) || !ROTATING_GEOMETRY[type].multiDeck) return false;
  return seededRandom(identity, 'habitatLevels')() < MULTI_LEVEL_PROBABILITY;
}

/**
 * Structural mass a spinning ring needs to hold up `payloadKgPerM2` of payload spread over its own
 * area, kg/m² of that area. A ring at radius `r` inside a habitat whose 1 g floor is at `R` needs
 * hoop tension `(ρt + m_p)ω²r²`; solving `σ_allow·t` for that, with `ω² = g₀/R`, gives
 *
 *     ρt = m_p · r² / (r_max·R − r²)
 *
 * so the ring runs out of strength at `√(r_max·R)`, the geometric mean of the two. Three things
 * follow, and they're why this replaces the old `min(R_mass, r_max)` clamp:
 *  - At the hull itself (r = R) it reduces to `m_p·R/(r_max − R)`, which equals the payload exactly
 *    at `R = r_max/2`. That is notes/sizing.md's stated stopping point — "past a certain size the
 *    structure itself will require more than 10 t/m² just to maintain mechanical strength... we
 *    don't want to go past this point" — so the old clamp at `r_max` sat at twice the intent.
 *  - It diverges as R approaches `r_max`, so no habitat ever reaches it. `maxSpinRadiusM` becomes an
 *    asymptote rather than a wall, and the "pinned at the ceiling with the host's surplus mass
 *    unused" regime disappears: the surplus now buys wall thickness at a worsening exchange rate.
 *  - An inner level sits well inside `√(r_max·R)`, so its surcharge is small — which is what makes
 *    stacking levels cheaper than growing the hull.
 */
export function ringStructuralMassKgPerM2(
  payloadKgPerM2: number,
  radiusM: number,
  spinRadiusM: number,
  maxRadiusM: number,
): number {
  const headroom = maxRadiusM * spinRadiusM - radiusM ** 2;
  if (headroom <= 0) return Number.POSITIVE_INFINITY;
  return (payloadKgPerM2 * radiusM ** 2) / headroom;
}

export interface RotatingMassBreakdown {
  shieldingKg: number;
  /** INTERNAL_LOAD_KG_PER_M2 over every floor — landscape, buildings and air. */
  internalKg: number;
  structuralKg: number;
  totalKg: number;
}

/**
 * Where one hull's mass goes at a given spin radius. Both the sizing solve and the inspector read
 * this, so there is one account of the mass rather than two that can disagree.
 */
export function rotatingMassBreakdownKg(
  geometry: RotatingGeometry,
  spinRadiusM: number,
  maxRadiusM: number,
  multiLevel: boolean,
): RotatingMassBreakdown {
  const shieldedAreaM2 = geometry.shieldedCoefficient * spinRadiusM ** 2;
  const shieldingKg = shieldedAreaM2 * SHIELDING_KG_PER_M2;
  let internalKg = 0;
  let structuralKg =
    shieldedAreaM2 * ringStructuralMassKgPerM2(SHIELDING_KG_PER_M2, spinRadiusM, spinRadiusM, maxRadiusM);
  for (const floor of floorsOf(geometry, spinRadiusM, multiLevel)) {
    internalKg += floor.areaM2 * INTERNAL_LOAD_KG_PER_M2;
    structuralKg +=
      floor.areaM2 * ringStructuralMassKgPerM2(INTERNAL_LOAD_KG_PER_M2, floor.radiusM, spinRadiusM, maxRadiusM);
  }
  return { shieldingKg, internalKg, structuralKg, totalKg: shieldingKg + internalKg + structuralKg };
}

/**
 * Whether this host can pay for a hull of exactly `radiusM`. Required mass rises monotonically
 * with the radius, so this answers "is the habitat at least this big?" in one evaluation instead
 * of a bisection — which matters for the eligibility gate in proceduralHabitat.ts, where it runs
 * for every rotating type on every object in the dataset.
 */
export function rotatingFitsAtRadiusM(
  type: RotatingGeometryType,
  composition: AsteroidComposition,
  hullCount: number,
  radiusM: number,
): boolean {
  const maxRadiusM = maxSpinRadiusM(composition.tier);
  if (radiusM >= maxRadiusM) return false;
  // Single-level accounting, and the multi-level roll cannot change the answer: the gate asks
  // about a 224 m hull and no level fits below MIN_MULTI_LEVEL_RADIUS_M, 5 km.
  const required = rotatingMassBreakdownKg(ROTATING_GEOMETRY[type], radiusM, maxRadiusM, false).totalKg;
  return required <= composition.shieldingMassKg / hullCount;
}

/** Abramowitz & Stegun 7.1.26 — max absolute error 1.5e-7, which is far finer than anything downstream of it here. */
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return 1 - poly * Math.exp(-x * x);
}

/**
 * Mass of a dumbbell's tether, as a multiple of the payload it swings at 1 g.
 *
 * A tether is the one rotating structure that can be taken past `r_max`, because it can be tapered:
 * hold the stress at `σ_allow` everywhere and the cross-section grows toward the hub. That's the
 * space-elevator result, and it costs exponentially. For a constant-stress tether spun so the tip
 * sits at 1 g, `A(r) = A_tip·exp[(T² − r²)/(2·r_max·T)]`, and integrating ρA over the arm gives
 *
 *     m_tether / m_payload = √π · u · e^(u²) · erf(u),   u = √(T / 2·r_max)
 *
 * which is 0.10 at `T = 0.1·r_max`, 1.4 at `r_max`, 4.1 at `2·r_max`, 33 at `5·r_max` and 587 at
 * `10·r_max`. So there is no wall, only a bill — exactly the shape `ringStructuralMassKgPerM2` gives
 * the hulls, and the reason the dumbbell needs no separate cap: the mass budget stops it.
 *
 * Before this, the tether was free and unchecked. Dumbbell spin radii ran to 593 km against
 * carbon fiber's 90.6 km `r_max`, and 83.5% of metal-tier ones were past their material's limit
 * outright — the only rotating type that never had to answer for its own structure.
 */
export function tetherMassRatio(spinRadiusM: number, maxRadiusM: number): number {
  const u = Math.sqrt(spinRadiusM / (2 * maxRadiusM));
  const ratio = Math.sqrt(Math.PI) * u * Math.exp(u * u) * erf(u);
  // e^(u²) overflows past u ≈ 26 (a tether ~1,350x r_max). Unaffordable long before that, but the
  // solve must still see a number it can compare rather than a NaN.
  return Number.isFinite(ratio) ? ratio : Number.MAX_VALUE;
}

/** One dumbbell sphere's shell plus its share of the tether, kg. */
export function dumbbellClusterMassKg(sphereRadiusM: number, sphereCount: number, maxRadiusM: number): number {
  const shellKg = sphereCount * 4 * Math.PI * sphereRadiusM ** 2 * SHIELDING_KG_PER_M2;
  return shellKg * (1 + tetherMassRatio(dumbbellTetherM(sphereRadiusM), maxRadiusM));
}

/** Spin radius for a given sphere, floored at the 2 rpm comfort radius for the very smallest. */
export function dumbbellTetherM(sphereRadiusM: number): number {
  return Math.max(comfortSpinRadiusM(G0), sphereRadiusM * DUMBBELL_TETHER_RADIUS_RATIO);
}

/**
 * Largest sphere this host can afford once the tether is charged too. Bisected rather than solved:
 * the tether's mass ratio depends on the spin radius, which depends on the sphere radius, and the
 * exponential has no useful inverse. Monotonic in the radius, so the bracket never fails.
 */
export function dumbbellSphereRadiusM(budgetKg: number, sphereCount: number, maxRadiusM: number): number {
  // Without a tether the budget would buy exactly this, so the answer is always below it.
  let high = Math.sqrt(budgetKg / (SHIELDING_KG_PER_M2 * 4 * Math.PI * sphereCount));
  let low = 0;
  for (let step = 0; step < SPIN_RADIUS_SOLVE_STEPS; step++) {
    const mid = (low + high) / 2;
    if (dumbbellClusterMassKg(mid, sphereCount, maxRadiusM) <= budgetKg) low = mid;
    else high = mid;
  }
  return low;
}

/**
 * Pressure wall a weightless sphere needs, kg/m² of its outer area.
 *
 * `σ = P·r/2t` for a thin-walled sphere, and `σ/ρ = g₀·r_max`, so `ρt = P·r / (2·g₀·r_max)` —
 * **linear in radius even at constant pressure**, which is what makes it bite only at the top end.
 * MILLENNIAL_COMPARTMENT_WALL_FACTOR discounts it for the nested-cell construction notes/types.md
 * describes.
 *
 * Unlike the spin loads this sits alongside, nothing here diverges: the wall just gets steadily
 * more expensive until the host runs out of mass, so it needs no ceiling of its own.
 */
export function pressureWallKgPerM2(radiusM: number, maxRadiusM: number): number {
  return (MILLENNIAL_COMPARTMENT_WALL_FACTOR * HABITAT_ATMOSPHERIC_PRESSURE_PA * radiusM) / (2 * G0 * maxRadiusM);
}

/** Shielding plus pressure wall for a sphere of this radius, kg. Rises as r² then r³, so it is monotonic and the solve can bisect it. */
export function millennialSphereMassKg(radiusM: number, maxRadiusM: number): number {
  return 4 * Math.PI * radiusM ** 2 * (SHIELDING_KG_PER_M2 + pressureWallKgPerM2(radiusM, maxRadiusM));
}

/**
 * Largest sphere this host can afford once its air has somewhere to push against. Shielding alone
 * would give `√(M / 4πS)`; the wall term pulls that down, hard on metal-tier hosts whose `r_max` is
 * 46× smaller.
 */
export function millennialSphereRadiusM(budgetKg: number, maxRadiusM: number): number {
  let high = Math.sqrt(budgetKg / (SHIELDING_KG_PER_M2 * 4 * Math.PI));
  let low = 0;
  for (let step = 0; step < SPIN_RADIUS_SOLVE_STEPS; step++) {
    const mid = (low + high) / 2;
    if (millennialSphereMassKg(mid, maxRadiusM) <= budgetKg) low = mid;
    else high = mid;
  }
  return low;
}

/** Bisection steps for the spin-radius solve — 40 halvings of the 45.3 km fiber range lands well under a micrometre, far past what any display needs. */
const SPIN_RADIUS_SOLVE_STEPS = 40;

/**
 * Actual spin radius for one of the fixed-1 g rotating geometries: the largest hull this host's
 * share of the mass budget can pay for once shielding, internal load and the structure holding
 * both are all charged, capped at `maxUsefulSpinRadiusM`. Solved by bisection because
 * `rotatingMassBreakdownKg` has no closed-form inverse once stacked levels are in it — monotonic
 * in the radius, so the bracket never fails.
 *
 * A host rich enough to reach the cap returns it exactly, which is what the Limiting factor row
 * tests against, and which puts that host back in the familiar plateau: past this size the rock
 * stops buying radius and the surplus goes unused, exactly as it did against the old `r_max`
 * clamp — just at half the radius, and now for a reason the mass accounting can show.
 */
export function rotatingSpinRadiusM(
  type: RotatingGeometryType,
  composition: AsteroidComposition,
  hullCount: number,
  multiLevel: boolean,
): number {
  const geometry = ROTATING_GEOMETRY[type];
  const maxRadiusM = maxSpinRadiusM(composition.tier);
  const ceilingM = maxUsefulSpinRadiusM(composition.tier);
  const budgetKg = composition.shieldingMassKg / hullCount;
  const solve = (stacked: boolean): number => {
    if (rotatingMassBreakdownKg(geometry, ceilingM, maxRadiusM, stacked).totalKg <= budgetKg) return ceilingM;
    let low = 0;
    let high = ceilingM;
    for (let step = 0; step < SPIN_RADIUS_SOLVE_STEPS; step++) {
      const mid = (low + high) / 2;
      if (rotatingMassBreakdownKg(geometry, mid, maxRadiusM, stacked).totalKg <= budgetKg) low = mid;
      else high = mid;
    }
    return low;
  };

  const radiusM = solve(multiLevel);
  // Required mass steps up discontinuously the moment the first level appears, so a budget landing
  // inside that step solves to just under MIN_MULTI_LEVEL_RADIUS_M — a habitat that paid the
  // stacking intent's price and got a single floor anyway, smaller than the single-level design
  // would have built. An intent that can't be realised falls back rather than underbuilding.
  if (multiLevel && deckRadiiM(geometry, radiusM, true).length === 0) return solve(false);
  return radiusM;
}

/** Rotation rate in rpm for 1 g at radius `R` — `ω = √(g/R)`. Falls below the 2 rpm comfort ceiling for every habitat past the 224 m floor, so larger habitats are progressively more comfortable. */
function spinRateRpm(radiusM: number, gravity: number = G0): number {
  return (Math.sqrt(gravity / radiusM) * 60) / (2 * Math.PI);
}

/**
 * Population of a sealed zero-g volume, per notes/types.md's Millennial Sphere rule: the lesser of
 * the 1,000 m³/resident volume allowance and however many people the enclosing surface can radiate
 * waste heat for. Since volume grows as R³ and surface only as R², the thermal term takes over
 * past a fairly small crossover (~226 m radius in deep space, ~185 m at 1 AU) — which is why every
 * impressive multi-km sphere is thermally limited, not volume limited.
 */
function zeroGPopulation(
  volumeM3: number,
  radiatingAreaM2: number,
  distanceAU: number,
  thermalLoad: number,
): { population: number; limitedBy: 'volume' | 'thermal' } {
  const byVolume = volumeM3 / VOLUME_PER_RESIDENT_M3;
  const byThermal =
    (thermalLoad * radiatingAreaM2 * habitatRadiatingCapacityWPerM2(distanceAU)) / POWER_PER_RESIDENT_W;
  return byThermal < byVolume
    ? { population: byThermal, limitedBy: 'thermal' }
    : { population: byVolume, limitedBy: 'volume' };
}

/**
 * Raw, unrefined material properties for a Robinson Terrarium — deliberately *not* the fiber tier
 * every other rotating type uses. The whole appeal of the type is that you just spin the rock up
 * as-is, with no fiber skeleton, so it's held together by whatever the body is actually made of:
 * bare silicate rock, or bare Fe-Ni for a metallic body (Niven's "blown metal" version).
 */
function terrariumMaterial(composition: AsteroidComposition): {
  allowableStressPa: number;
  densityKgM3: number;
  name: string;
} {
  return composition.tier === 'metal'
    ? { allowableStressPa: 150e6, densityKgM3: 7800, name: 'Raw Fe-Ni' }
    : { allowableStressPa: 7.5e6, densityKgM3: 3300, name: 'Raw silicate rock' };
}

/**
 * Cavity gravity for a Robinson Terrarium, m/s². Inverts the other rotating types' constraint:
 * instead of fixing gravity at 1 g and solving for a maximum radius, this fixes the radius (the
 * host asteroid's, whatever it is) and solves for the maximum spin the rock can sustain — so
 * bigger terraria get progressively *weaker* gravity rather than plateauing at a fixed size.
 * `g ≈ 1.15 · σ_allow / (ρ · D)` at the chosen cavity/asteroid radius ratio of 0.5, then capped
 * at 1 g (no reason to spin harder) and at the 2 rpm comfort ceiling (which binds on the smallest
 * hosts, where the rock could sustain an uncomfortably fast spin).
 */
export function terrariumGravity(composition: AsteroidComposition): number {
  const { material, comfort } = terrariumGravityLimits(composition);
  return Math.min(material, comfort, G0);
}

/** The two host-dependent ceilings `terrariumGravity` picks the lesser of (the third, 1 g, is fixed) — split out so the Limiting factor row can name whichever one won. */
function terrariumGravityLimits(composition: AsteroidComposition): { material: number; comfort: number } {
  const { allowableStressPa, densityKgM3 } = terrariumMaterial(composition);
  const diameterM = composition.diameterKm * 1000;
  // Cavity radius is half the asteroid's radius, i.e. a quarter of its diameter. On the smallest
  // hosts the rock could sustain a spin faster than anyone would want to live in, so the comfort
  // ceiling binds there instead — that crossover is what sets the type's minimum host size.
  return {
    material: (1.15 * allowableStressPa) / (densityKgM3 * diameterM),
    comfort: diameterM / 4 / comfortSpinRadiusM(1),
  };
}

function formatLengthM(metres: number): string {
  if (metres < 1000) return `${Math.round(metres).toLocaleString()} m`;
  const km = metres / 1000;
  return `${km.toFixed(km < 10 ? 2 : km < 100 ? 1 : 0)} km`;
}

function formatAreaM2(areaM2: number): string {
  const km2 = areaM2 / 1e6;
  if (km2 < 0.01) return `${Math.round(areaM2).toLocaleString()} m²`;
  return `${km2 < 10 ? km2.toFixed(2) : km2 < 1000 ? km2.toFixed(1) : Math.round(km2).toLocaleString()} km²`;
}

function formatVolumeM3(volumeM3: number): string {
  const km3 = volumeM3 / 1e9;
  if (km3 < 0.001) return `${Math.round(volumeM3).toLocaleString()} m³`;
  return `${km3 < 10 ? km3.toFixed(3) : km3 < 1000 ? km3.toFixed(1) : Math.round(km3).toLocaleString()} km³`;
}

const SUPERSCRIPT_DIGITS = ['\u2070', '\u00b9', '\u00b2', '\u00b3', '\u2074', '\u2075', '\u2076', '\u2077', '\u2078', '\u2079'];

/**
 * Masses here span ~14 orders of magnitude — a 50 m fragment's shielding budget against a 200 km
 * body's bulk — so the prefixed units run out well before the range does. Anything past a
 * teratonne switches to scientific notation rather than inventing units nobody reads.
 */
/** Volume per resident, m³ — the zero-g analogue of residents/km², and the number that actually conveys what the interior feels like. */
function formatZeroGDensity(volumeM3: number, population: number): string {
  const perResident = volumeM3 / population;
  // Bands calibrated against the dataset's actual spread (p25 ~1,000, median ~6,800, p95 ~84,000).
  // The pile-up at 1,000 is the volume-limited case — a habitat small enough to fill to the
  // nominal allowance before heat rejection ever becomes the binding constraint.
  const descriptor =
    perResident <= 1200
      ? 'nominal'
      : perResident < 10_000
        ? 'spacious'
        : perResident < 50_000
          ? 'sparse'
          : perResident < 2_000_000
            ? 'near-empty'
            : 'open country';
  const rounded = perResident >= 1000 ? Math.round(perResident / 100) * 100 : Math.round(perResident / 10) * 10;
  return `${rounded.toLocaleString()} m\u00b3/resident (${descriptor})`;
}

/** The thermal-load draw, as displayed: anything above 1× is running on dedicated radiator arrays rather than its own skin. */
function formatThermalLoad(load: number): string {
  return `${load.toFixed(2)}\u00d7 plain-sphere limit`;
}

/** Two significant figures rather than a flat round-to-100: the range now runs down to 25/km\u00b2, where rounding to the nearest hundred would report every sparse habitat as either 0 or 100. */
function formatDensity(densityPerKm2: number): string {
  const step = 10 ** Math.max(Math.floor(Math.log10(densityPerKm2)) - 1, 0);
  return `${(Math.round(densityPerKm2 / step) * step).toLocaleString()}/km\u00b2 (${densityDescriptor(densityPerKm2)})`;
}

function formatMassKg(massKg: number): string {
  const tonnes = massKg / 1000;
  if (tonnes >= 1e12) {
    const exponent = Math.floor(Math.log10(tonnes));
    const mantissa = tonnes / 10 ** exponent;
    const exponentText = String(exponent)
      .split('')
      .map((digit) => SUPERSCRIPT_DIGITS[Number(digit)])
      .join('');
    return `${mantissa.toFixed(1)} \u00d7 10${exponentText} t`;
  }
  if (tonnes >= 1e9) return `${(tonnes / 1e9).toFixed(1)} Gt`;
  if (tonnes >= 1e6) return `${(tonnes / 1e6).toFixed(1)} Mt`;
  if (tonnes >= 1e3) return `${(tonnes / 1e3).toFixed(1)} kt`;
  return `${Math.round(tonnes).toLocaleString()} t`;
}

function formatPowerW(watts: number): string {
  if (watts >= 1e12) return `${(watts / 1e12).toFixed(1)} TW`;
  if (watts >= 1e9) return `${(watts / 1e9).toFixed(1)} GW`;
  if (watts >= 1e6) return `${(watts / 1e6).toFixed(1)} MW`;
  return `${Math.round(watts / 1e3).toLocaleString()} kW`;
}

/** Rounds to three significant figures before localizing — a procedurally-generated population implying seven exact digits would overstate the precision of the whole model. */
export function formatPopulation(population: number): string {
  if (population < 1000) return Math.round(population).toLocaleString();
  const magnitude = 10 ** Math.floor(Math.log10(population) - 2);
  return (Math.round(population / magnitude) * magnitude).toLocaleString();
}

/**
 * Builds the display parameters and population for one assigned habitat. `distanceAU` is the
 * host's semi-major axis (used for the thermal terms and array output) and `perihelionAU` its
 * closest approach (used where the *worst* case is what matters — a solar array has to survive
 * perihelion, which is why notes/distribution.md sites the industrial types on `q`, not `a`).
 */
/**
 * Lighting load for a habitat's floor, W. Zero for a sunlit design — its mirrors are free — and for
 * the weightless types, which have no floor to light (see HabitatMetrics.habitableAreaM2).
 */
export function habitatLightingW(type: HabitatType, habitableAreaM2: number | undefined): number {
  if (HABITAT_SUNLIT[type] !== false || habitableAreaM2 === undefined) return 0;
  return habitableAreaM2 * AMBIENT_LIGHTING_W_PER_M2;
}

/**
 * Everything the habitat draws: its residents' own per-capita share, plus the ambient lighting its
 * floor needs whether or not anyone is standing on it.
 */
export function habitatPowerW(type: HabitatType, population: number, habitableAreaM2: number | undefined): number {
  return population * POWER_PER_RESIDENT_W + habitatLightingW(type, habitableAreaM2);
}

/**
 * Per-type sizing and population, plus the one row every inhabited type shares: what it runs on.
 * The energy row is appended here rather than in each branch so it can't drift between them, and
 * is spliced in ahead of the Limiting factor, which reads as the block's conclusion.
 */
export function habitatMetrics(
  identity: string,
  type: HabitatType,
  composition: AsteroidComposition,
  distanceAU: number,
  perihelionAU: number,
): HabitatMetrics {
  const metrics = habitatMetricsFor(identity, type, composition, distanceAU, perihelionAU);
  if (metrics.population !== undefined && metrics.population > 0) {
    const lightingW = habitatLightingW(type, metrics.habitableAreaM2);
    const totalW = habitatPowerW(type, metrics.population, metrics.habitableAreaM2);
    const lightingShare = lightingW / totalW;
    const index = metrics.parameters.findIndex((parameter) => parameter.label === LIMITING_FACTOR_LABEL);
    metrics.parameters.splice(index >= 0 ? index : metrics.parameters.length, 0, {
      label: 'Energy use',
      // The lighting share is worth carrying: it is a rounding error on a dense habitat and a
      // quarter of the bill on a country-scale one, which is not obvious from the total alone.
      value: `${formatPowerW(totalW)}${lightingShare >= 0.005 ? ` (${Math.round(lightingShare * 100)}% lighting)` : ''}`,
    });
  }
  return metrics;
}

function habitatMetricsFor(
  identity: string,
  type: HabitatType,
  composition: AsteroidComposition,
  distanceAU: number,
  perihelionAU: number,
): HabitatMetrics {
  const random = seededRandom(identity, 'habitatSizing');
  const parameters: HabitatParameter[] = [];

  if (isRotatingGeometryType(type)) {
    const geometry = ROTATING_GEOMETRY[type];
    const hullCount = hullCountFor(type, random);
    const multiLevel = buildsMultiLevel(identity, type);
    const radiusM = rotatingSpinRadiusM(type, composition, hullCount, multiLevel);
    const mass = rotatingMassBreakdownKg(geometry, radiusM, maxSpinRadiusM(composition.tier), multiLevel);
    const levelCount = 1 + deckRadiiM(geometry, radiusM, multiLevel).length;
    const habitableAreaM2 = rotatingFloorAreaM2(geometry, radiusM, multiLevel) * hullCount;
    // Density follows the *finished* floor area, so the same rock stacked into ten levels settles
    // more thinly than the single-floor alternative — it is a bigger place to live.
    const densityPerKm2 = rotatingPopulationDensity(identity, habitableAreaM2 / 1e6);
    const population = (habitableAreaM2 / 1e6) * densityPerKm2;

    if (hullCount > 1) parameters.push({ label: 'Cylinders', value: `${hullCount}` });
    parameters.push({ label: 'Spin radius', value: formatLengthM(radiusM) });
    if (geometry.lengthCoefficient !== undefined) {
      parameters.push({ label: 'Length', value: formatLengthM(radiusM * geometry.lengthCoefficient) });
    }
    parameters.push({ label: 'Spin rate', value: `${spinRateRpm(radiusM).toFixed(2)} rpm` });
    // Shown whenever stacking was on the table, including when this habitat turned it down: for a
    // type that could have stacked, one floor is a choice worth seeing (see MULTI_LEVEL_PROBABILITY),
    // where for a torus it would just be a row reading "1". Below MIN_MULTI_LEVEL_RADIUS_M there was
    // no choice to make, so it stays hidden there too.
    if (geometry.multiDeck === true && radiusM >= MIN_MULTI_LEVEL_RADIUS_M) {
      parameters.push({
        label: 'Levels',
        value:
          levelCount > 1
            ? `${levelCount} (${(DECK_SPACING_M / 1000).toLocaleString()} km apart, to ${DECK_MIN_GRAVITY_FRACTION} g)`
            : '1 (single-level design)',
      });
    }
    parameters.push({ label: 'Habitable area', value: formatAreaM2(habitableAreaM2) });
    parameters.push({ label: 'Density', value: formatDensity(densityPerKm2) });
    parameters.push({ label: 'Shielding mass', value: formatMassKg(mass.shieldingKg * hullCount) });
    parameters.push({ label: 'Structural mass', value: formatMassKg(mass.structuralKg * hullCount) });
    parameters.push({ label: 'Structural material', value: STRUCTURAL_MATERIAL[composition.spectralType] });
    parameters.push({ label: LIMITING_FACTOR_LABEL, value: rotatingLimitingFactor(radiusM, maxUsefulSpinRadiusM(composition.tier)) });

    return { population, parameters, habitableAreaM2 };
  }

  switch (type) {
    case 'dumbbell': {
      // The host's mass buys spherical shells split across 2–10 spheres, *and* the tether that swings
      // them. Fewer, larger spheres are more mass-efficient (notes/types.md), so the roll is biased
      // toward the low end.
      const sphereCount = 2 + Math.floor(random() ** 2 * 9);
      const maxRadiusM = maxSpinRadiusM(composition.tier);
      const sphereRadiusM = dumbbellSphereRadiusM(composition.shieldingMassKg, sphereCount, maxRadiusM);
      // The spin radius is the tether, not any habitat dimension — that's the whole point of the
      // type, and why it can hit 1 g at 2 rpm from a host far too small for any other spin design.
      // Its length is now set by the gravity gradient it has to keep across a sphere, and its mass
      // comes out of the same budget as the shells (see tetherMassRatio).
      const tetherM = dumbbellTetherM(sphereRadiusM);
      const shellMassKg = sphereCount * 4 * Math.PI * sphereRadiusM ** 2 * SHIELDING_KG_PER_M2;
      const tetherMassKg = shellMassKg * tetherMassRatio(tetherM, maxRadiusM);
      const clusterVolumeM3 = (4 / 3) * Math.PI * sphereRadiusM ** 3 * sphereCount;
      const clusterAreaM2 = 4 * Math.PI * sphereRadiusM ** 2 * sphereCount;
      // Floors, not weightless volume: level surfaces in a tethered sphere are cylinders about the
      // spin axis, so slicing at DUMBBELL_FLOOR_SPACING_M gives a total floor area of exactly V/h.
      // Density then comes from the same curve the other spin types use, which is what makes a
      // 200 m sphere an arcology at the 30,000/km² clamp and a 40 km one a garden suburb.
      const floorAreaM2 = clusterVolumeM3 / DUMBBELL_FLOOR_SPACING_M;
      const densityPerKm2 = rotatingPopulationDensity(identity, floorAreaM2 / 1e6);
      const byFloor = (floorAreaM2 / 1e6) * densityPerKm2;
      // Heat rejection is still a hard ceiling over the top of that. No occupancy term here, unlike
      // the weightless types: "how full is it built" is already the density draw's job, and applying
      // both would discount the same decision twice.
      //
      // Lighting is waste heat like any other, so it comes out of the same budget — and it is
      // charged per m² of floor *built*, not per m² the sphere could hold. A cluster whose heat
      // budget runs out before its floors do simply stops fitting them out, so each resident costs
      // their own draw plus the lighting for their share of floor:
      //
      //     pop · P + (pop / density) · L = radiated   →   pop = radiated / (P + L/density)
      //
      // Charging the full geometric floor area instead had the largest clusters spending two thirds
      // of their energy lighting empty storeys.
      const radiatedW = clusterAreaM2 * habitatRadiatingCapacityWPerM2(distanceAU);
      const lightingPerResidentW = (AMBIENT_LIGHTING_W_PER_M2 * 1e6) / densityPerKm2;
      const byThermal = radiatedW / (POWER_PER_RESIDENT_W + lightingPerResidentW);
      const population = Math.min(byFloor, byThermal);
      // What actually gets built and lit, which is the whole sphere only when mass is the binder.
      const builtAreaM2 = (population / densityPerKm2) * 1e6;

      parameters.push({ label: 'Spheres', value: `${sphereCount}` });
      parameters.push({ label: 'Sphere radius', value: formatLengthM(sphereRadiusM) });
      // The sphere's geometric capacity. Fewer are fitted out when heat rejection binds first — the
      // Habitable area row below is what was actually built.
      parameters.push({ label: 'Floors per sphere', value: `${Math.max(Math.round((2 * sphereRadiusM) / DUMBBELL_FLOOR_SPACING_M), 1).toLocaleString()} (${formatLengthM(DUMBBELL_FLOOR_SPACING_M)} apart)` });
      parameters.push({ label: 'Spin radius', value: formatLengthM(tetherM) });
      parameters.push({ label: 'Spin rate', value: `${spinRateRpm(tetherM).toFixed(2)} rpm` });
      parameters.push({ label: 'Gravity range', value: `${(1 - 2 / DUMBBELL_TETHER_RADIUS_RATIO).toFixed(1)}–1.0 g across a sphere` });
      parameters.push({ label: 'Habitable area', value: formatAreaM2(builtAreaM2) });
      parameters.push({ label: 'Density', value: formatDensity(densityPerKm2) });
      parameters.push({ label: 'Shielding mass', value: formatMassKg(shellMassKg) });
      parameters.push({ label: 'Tether mass', value: formatMassKg(tetherMassKg) });
      parameters.push({ label: 'Structural material', value: STRUCTURAL_MATERIAL[composition.spectralType] });
      // Three things can bind, and which one is the interesting fact: the shells can run out of
      // skin to radiate through, the tether can eat the budget that would have bought more sphere,
      // or the host simply has no more mass.
      parameters.push({
        label: LIMITING_FACTOR_LABEL,
        value:
          byThermal < byFloor ? 'Heat rejection' : tetherMassKg > shellMassKg ? 'Tether mass' : 'Host shielding mass',
      });
      return { population, parameters, habitableAreaM2: builtAreaM2 };
    }

    case 'millennialSphere': {
      const maxRadiusM = maxSpinRadiusM(composition.tier);
      const radiusM = millennialSphereRadiusM(composition.shieldingMassKg, maxRadiusM);
      const volumeM3 = (4 / 3) * Math.PI * radiusM ** 3;
      const shellAreaM2 = 4 * Math.PI * radiusM ** 2;
      const shieldingKg = shellAreaM2 * SHIELDING_KG_PER_M2;
      const wallKg = shellAreaM2 * pressureWallKgPerM2(radiusM, maxRadiusM);
      const thermalLoad = zeroGThermalLoad(identity, shellAreaM2);
      const { population, limitedBy } = zeroGPopulation(volumeM3, shellAreaM2, distanceAU, thermalLoad);
      parameters.push({ label: 'Radius', value: formatLengthM(radiusM) });
      parameters.push({ label: 'Enclosed volume', value: formatVolumeM3(volumeM3) });
      parameters.push({ label: 'Compartments', value: `${(13 ** MILLENNIAL_COMPARTMENT_DEPTH).toLocaleString()} cells, ${MILLENNIAL_COMPARTMENT_DEPTH} levels` });
      parameters.push({ label: 'Density', value: formatZeroGDensity(volumeM3, population) });
      if (limitedBy === 'thermal') parameters.push({ label: 'Thermal load', value: formatThermalLoad(thermalLoad) });
      parameters.push({ label: 'Shielding mass', value: formatMassKg(shieldingKg) });
      parameters.push({ label: 'Pressure wall', value: formatMassKg(wallKg) });
      parameters.push({ label: 'Structural material', value: STRUCTURAL_MATERIAL[composition.spectralType] });
      // Past r = 1.936*r_max/factor the wall outweighs the shielding it sits inside, and the host is
      // buying pressure vessel rather than habitat — the zero-g echo of the rotating types'
      // structure-vs-shielding crossover.
      const massLimit = wallKg > shieldingKg ? 'Pressure wall' : 'Host shielding mass';
      parameters.push({ label: LIMITING_FACTOR_LABEL, value: zeroGLimitingFactor(limitedBy, thermalLoad, massLimit) });
      return { population, parameters };
    }

    case 'asteroidCaves': {
      const usableVolumeM3 = composition.volumeM3 * composition.macroporosity * CAVE_USABLE_VOID_FRACTION;
      const surfaceAreaM2 = Math.PI * (composition.diameterKm * 1000) ** 2;
      const thermalLoad = zeroGThermalLoad(identity, surfaceAreaM2);
      const { population, limitedBy } = zeroGPopulation(usableVolumeM3, surfaceAreaM2, distanceAU, thermalLoad);
      parameters.push({ label: 'Macroporosity', value: `${Math.round(composition.macroporosity * 100)}%` });
      parameters.push({ label: 'Cavern volume', value: formatVolumeM3(usableVolumeM3) });
      parameters.push({ label: 'Density', value: formatZeroGDensity(usableVolumeM3, population) });
      if (limitedBy === 'thermal') parameters.push({ label: 'Thermal load', value: formatThermalLoad(thermalLoad) });
      // A cave system's volume comes from the rubble pile's own void space, not from a mass budget.
      parameters.push({ label: LIMITING_FACTOR_LABEL, value: zeroGLimitingFactor(limitedBy, thermalLoad, 'Rubble-pile void volume') });
      return { population, parameters };
    }

    case 'tentedCraters':
    case 'tentedAsteroid': {
      const surfaceAreaM2 = Math.PI * (composition.diameterKm * 1000) ** 2;
      const enclosedFraction = type === 'tentedCraters' ? TENTED_CRATER_SURFACE_FRACTION : 1;
      const enclosedAreaM2 = surfaceAreaM2 * enclosedFraction;
      const densityPerKm2 = tentedPopulationDensity(identity, enclosedAreaM2 / 1e6);
      parameters.push({ label: 'Enclosed area', value: formatAreaM2(enclosedAreaM2) });
      parameters.push({ label: 'Surface enclosed', value: `${Math.round(enclosedFraction * 100)}%` });
      parameters.push({ label: 'Density', value: formatDensity(densityPerKm2) });
      parameters.push({ label: 'Surface gravity', value: `${(surfaceGravity(composition) / G0).toExponential(1)} g` });
      // Nothing structural or thermal binds a tent: it covers the ground there is, and that's that.
      parameters.push({ label: LIMITING_FACTOR_LABEL, value: 'Host surface area' });
      return { population: (enclosedAreaM2 / 1e6) * densityPerKm2, parameters, habitableAreaM2: enclosedAreaM2 };
    }

    case 'robinsonTerrarium': {
      const diameterM = composition.diameterKm * 1000;
      const cavityRadiusM = diameterM / 4;
      // Long axis of the excavated cylinder — kept inside the body with wall thickness to spare,
      // matching the novel's "walls at least 2 km thick" on its larger examples.
      const cavityLengthM = diameterM * 0.7;
      const gravity = terrariumGravity(composition);
      const habitableAreaM2 = 2 * Math.PI * cavityRadiusM * cavityLengthM;
      const densityPerKm2 = rotatingPopulationDensity(identity, habitableAreaM2 / 1e6);
      parameters.push({ label: 'Cavity radius', value: formatLengthM(cavityRadiusM) });
      parameters.push({ label: 'Cavity length', value: formatLengthM(cavityLengthM) });
      parameters.push({ label: 'Cavity gravity', value: `${(gravity / G0).toFixed(2)} g` });
      parameters.push({ label: 'Spin rate', value: `${spinRateRpm(cavityRadiusM, gravity).toFixed(2)} rpm` });
      parameters.push({ label: 'Habitable area', value: formatAreaM2(habitableAreaM2) });
      parameters.push({ label: 'Density', value: formatDensity(densityPerKm2) });
      parameters.push({ label: 'Structural material', value: terrariumMaterial(composition).name });
      parameters.push({ label: LIMITING_FACTOR_LABEL, value: terrariumLimitingFactor(composition) });
      return { population: (habitableAreaM2 / 1e6) * densityPerKm2, parameters, habitableAreaM2 };
    }

    case 'solarDatacenter':
    case 'beamedEnergyComplex': {
      const array = solarArrayMetrics(composition, distanceAU, perihelionAU, type);
      parameters.push({ label: 'Array area', value: formatAreaM2(array.panelAreaM2) });
      parameters.push({ label: 'Array span', value: formatLengthM(Math.sqrt(array.panelAreaM2)) });
      parameters.push({ label: 'Panel temperature', value: `${Math.round(array.panelTemperatureK)} K at perihelion` });
      parameters.push({
        label: type === 'solarDatacenter' ? 'Compute power' : 'Beamed output',
        value: formatPowerW(array.electricalPowerW),
      });
      parameters.push({ label: 'Radiator area', value: formatAreaM2(array.radiatorAreaM2) });
      return { parameters };
    }

    case 'miningComplex':
    case 'miningRemains': {
      const metalKg = composition.massKg * composition.metalFraction;
      const waterKg = composition.massKg * composition.waterFraction;
      const progress = type === 'miningRemains' ? 1 : 0.05 + random() * 0.9;
      parameters.push({ label: 'Host mass', value: formatMassKg(composition.massKg) });
      if (metalKg > 0) parameters.push({ label: 'Fe-Ni yield', value: formatMassKg(metalKg) });
      if (waterKg > 0) parameters.push({ label: 'Water yield', value: formatMassKg(waterKg) });
      parameters.push({ label: 'Extracted', value: `${Math.round(progress * 100)}%` });
      return { parameters };
    }

    case 'undeveloped':
      return { parameters: [] };
  }
}

/**
 * Which cost is really bounding this habitat: the host's mass ran out, or the hull hit the radius
 * past which structure outweighs the shielding it carries (`maxUsefulSpinRadiusM`) and the rest of
 * the rock goes unused. Exact equality rather than a tolerance — `rotatingSpinRadiusM` returns the
 * ceiling constant itself in that case rather than bisecting toward it.
 */
function rotatingLimitingFactor(spinRadiusM: number, ceilingM: number): string {
  return spinRadiusM >= ceilingM ? 'Structural strength' : 'Host shielding mass';
}

/**
 * The binding constraint on a zero-g habitat's population: heat rejection through its skin, or
 * simply how much sealed volume there is to fill at the 1,000 m³/resident allowance. Volume grows
 * as R³ and radiating area only as R², so the crossover comes early and anything impressive is
 * on the thermal side of it. `volumeLimit` names whatever set the volume for this type, since
 * "volume" on its own says nothing about what capped it.
 */
function zeroGLimitingFactor(limitedBy: 'volume' | 'thermal', thermalLoad: number, volumeLimit: string): string {
  if (limitedBy !== 'thermal') return volumeLimit;
  // Running at its skin's limit is a constraint; sitting well under it is a decision about how much
  // room each resident gets, and calling that "heat rejection" would name the wrong thing entirely.
  return thermalLoad >= NEAR_THERMAL_CEILING ? 'Heat rejection' : 'Room per resident';
}

/** How close to the unaided ceiling still counts as being limited by it rather than by choice. */
const NEAR_THERMAL_CEILING = 0.85;

/**
 * A terrarium is excavated out of the host, so its *size* is always just the host's — what varies
 * is how hard the raw rock can be spun, and therefore the gravity inside. This names whichever of
 * `terrariumGravity`'s three ceilings won: the rock on large hosts, the 2 rpm comfort limit on the
 * smallest ones, and on everything between, nothing at all — a full 1 g, with spin to spare.
 */
function terrariumLimitingFactor(composition: AsteroidComposition): string {
  const { material, comfort } = terrariumGravityLimits(composition);
  if (G0 <= material && G0 <= comfort) return 'Host diameter (full 1 g)';
  return material <= comfort ? 'Raw rock strength' : 'Spin comfort (2 rpm)';
}

/** Surface gravity of the host body itself, m/s² — what a tented type's residents actually stand in, and the reason its population density is "low hundreds per km²" rather than urban. */
function surfaceGravity(composition: AsteroidComposition): number {
  const GRAVITATIONAL_CONSTANT = 6.674e-11;
  const radiusM = (composition.diameterKm * 1000) / 2;
  return (GRAVITATIONAL_CONSTANT * composition.massKg) / radiusM ** 2;
}

/** Panel conversion efficiency, absorptance and emissivity, and radiator temperature — notes/sizing.md's Solar Datacenter worked algorithm. */
const PANEL_EFFICIENCY = 0.3;
const PANEL_ABSORPTANCE = 0.9;
const PANEL_EMISSIVITY = 0.9;
const RADIATOR_TEMPERATURE_K = 400;
const RADIATOR_EMISSIVITY = 0.9;
/** Residual solar load on an edge-on radiator spine, as a fraction of the incident flux. */
const RADIATOR_ABSORPTANCE = 0.05;
/** Areal density of array and radiator sheet alike, kg/m², including support structure. */
const ARRAY_KG_PER_M2 = 5;
/** Fraction of the host converted into array — mass never binds for this type (a 1 km asteroid is absurd overkill), so panel size is a construction-practicality assumption rather than a physical limit. */
const ARRAY_MASS_FRACTION_OF_HOST = 0.01;
/**
 * Flux the panel can accept before exceeding its own maximum operating temperature. Both sides of
 * the array's thermal balance scale with panel area, so this cannot be bought off with more area,
 * better geometry, or a bigger radiator — which is what makes it a hard floor rather than a
 * preference, and why power per m² saturates instead of rising as you approach the Sun.
 */
const PANEL_MAX_TEMPERATURE_K = 375;

function solarArrayMetrics(
  composition: AsteroidComposition,
  distanceAU: number,
  perihelionAU: number,
  type: 'solarDatacenter' | 'beamedEnergyComplex',
) {
  const panelAreaM2 = (composition.massKg * ARRAY_MASS_FRACTION_OF_HOST) / ARRAY_KG_PER_M2;
  const incidentW = SOLAR_CONSTANT_W_M2 / distanceAU ** 2;
  const saturationW = (2 * PANEL_EMISSIVITY * STEFAN_BOLTZMANN * PANEL_MAX_TEMPERATURE_K ** 4) / (PANEL_ABSORPTANCE - PANEL_EFFICIENCY);
  const effectiveW = Math.min(incidentW, saturationW);
  const electricalPowerW = panelAreaM2 * effectiveW * PANEL_EFFICIENCY;

  // A thin sheet radiates from both faces, and it only has to shed the electrical fraction — the
  // rest of what the array absorbs never reaches the computers. Hence a genuinely slender spine.
  const perihelionIncidentW = Math.min(SOLAR_CONSTANT_W_M2 / perihelionAU ** 2, saturationW);
  const radiatorBudgetW = 2 * RADIATOR_EMISSIVITY * STEFAN_BOLTZMANN * RADIATOR_TEMPERATURE_K ** 4 - RADIATOR_ABSORPTANCE * incidentW;
  // A beamed-energy complex exports most of its power as a coherent beam aimed elsewhere, so only
  // conversion inefficiency stays home as local heat — its spine reads visibly thinner.
  const retainedFraction = type === 'solarDatacenter' ? 1 : 0.15;
  const radiatorAreaM2 = (panelAreaM2 * PANEL_EFFICIENCY * effectiveW * retainedFraction) / Math.max(radiatorBudgetW, 1);

  const panelTemperatureK = (((PANEL_ABSORPTANCE - PANEL_EFFICIENCY) * perihelionIncidentW) / (2 * PANEL_EMISSIVITY * STEFAN_BOLTZMANN)) ** 0.25;
  return { panelAreaM2, electricalPowerW, radiatorAreaM2, panelTemperatureK };
}

/** Whether this type houses anyone — drives whether the inspector shows a population row at all. */
export function isInhabited(type: HabitatType): boolean {
  return type !== 'undeveloped' && HABITAT_VOCATION[type] === 'habitat';
}

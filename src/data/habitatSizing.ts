import type { AsteroidComposition } from './asteroidComposition';
import { G0, maxSpinRadiusM, maxUsefulSpinRadiusM, STRUCTURAL_MATERIAL } from './asteroidComposition';
import {
  AMBIENT_LIGHTING_W_PER_M2,
  CABIN_AIR_DENSITY_KG_PER_M3,
  CAVE_USABLE_VOID_FRACTION,
  ceilingHeightAtRadiusM,
  comfortSpinRadiusM,
  COMPUTRONIUM_DENSITY_KG_M3,
  COMPUTRONIUM_TEMPERATURE_K,
  MOON_BRAIN_FOUNTAINS,
  MOON_BRAIN_STREAM_CATCH_K,
  MOON_BRAIN_STREAM_ELEVATION_DEG,
  MOON_BRAIN_STREAM_EMISSIVITY,
  MOON_BRAIN_STREAM_HEIGHT_FRACTION,
  MOON_BRAIN_STREAM_LAUNCH_K,
  MOON_BRAIN_STREAM_WIDTH_FRACTION,
  MOON_BRAIN_STREAMS_PER_FOUNTAIN,
  DECK_MIN_GRAVITY_FRACTION,
  DECK_SPACING_MAX_M,
  DECK_SPACING_MIN_M,
  DEFAULT_CEILING_HEIGHT_M,
  DISKWORLD_HEADROOM,
  DISKWORLD_HUB_FRACTION,
  DISKWORLD_MAX_LEVELS,
  DISKWORLD_OUTER_FLOOR_FRACTION,
  DISKWORLD_REFLECTOR_TILT_DEG,
  DUMBBELL_FLOOR_SPACING_M,
  DUMBBELL_TETHER_RADIUS_RATIO,
  FLOOR_FIXED_LOAD_KG_PER_M2,
  FULL_AIR_COLUMN_KG_PER_M2,
  HABITAT_ATMOSPHERIC_PRESSURE_PA,
  HABITAT_SUNLIT,
  HABITAT_VOCATION,
  type HabitatType,
  internalLoadKgPerM2,
  isRotatingGeometryType,
  FUSION_EFFICIENCY,
  FUSION_POWER_DENSITY_W_PER_M3,
  FUSION_RADIATOR_K,
  MILLENNIAL_COMPARTMENT_WALL_FACTOR,
  MIRROR_MAX_LEVELS,
  MIRRORED_CYLINDER_TYPES,
  RADIATOR_RING_TYPES,
  SOLAR_POWER_MAX_AU,
  STANFORD_TUBE_FRACTION,
  MODULAR_VOLUME_PER_RESIDENT_M3,
  MODULE_LENGTH_M,
  MODULE_RADIUS_M,
  MULTI_LEVEL_PROBABILITY,
  POWER_PER_RESIDENT_W,
  ROTATING_DENSITY_AREA_EXPONENT,
  ROTATING_DENSITY_FLOOR_PER_KM2,
  ROTATING_DENSITY_LOG_SIGMA,
  ROTATING_DENSITY_MAX_PER_KM2,
  ROTATING_DENSITY_MIN_PER_KM2,
  ROTATING_DENSITY_REFERENCE_AREA_KM2,
  ROTATING_DENSITY_REFERENCE_PER_KM2,
  ROTATING_GEOMETRY,
  type RotatingGeometry,
  type RotatingGeometryType,
  SHIELDING_KG_PER_M2,
  TENTED_CRATER_SURFACE_FRACTION,
  TENTED_DENSITY_FLOOR_PER_KM2,
  TENTED_DENSITY_MAX_PER_KM2,
  TENTED_DENSITY_MIN_PER_KM2,
  TENTED_DENSITY_REFERENCE_AREA_KM2,
  TENTED_DENSITY_REFERENCE_PER_KM2,
  VOLUME_PER_RESIDENT_M3,
  ZEROG_OCCUPANCY_EXPONENT,
  ZEROG_OCCUPANCY_FLOOR,
  ZEROG_OCCUPANCY_REFERENCE_RADIUS_M,
  ZEROG_THERMAL_LOAD_MAX,
  ZEROG_THERMAL_LOAD_MIN,
} from './habitatCatalog';
import type { HabitatDesign, LimitingFactor, RotatingDesign, ZeroGLimit } from './habitatDesign';
import { seededRandom } from './proceduralSeed';
import { AU_KM } from '../orbital-mechanics/coordinates';
import { SPEED_OF_LIGHT_M_S } from '../orbital-mechanics/brachistochrone';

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

/**
 * Every sized type records which constraint actually decided how big the place is. It's the most
 * interesting single fact about a habitat — a Millennial Sphere past ~450 m is bounded by heat
 * rejection rather than by volume, a metal-tier rotating habitat above ~500 m by `r_max` rather
 * than by its host's mass — and having it in the table, in the same row for every type, makes
 * those populations comparable at a glance.
 *
 * Only the sized types carry one. The industrial and mining types have no size constraint to name:
 * their array area is a construction-practicality assumption (see ARRAY_MASS_FRACTION_OF_HOST),
 * not a limit anything runs into. See LimitingFactor in habitatDesign.ts.
 */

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

/** The Sun's standard gravitational parameter, m³/s² — needed only by the statite hover condition below; every orbit in this app carries its own mean motion instead. */
const SUN_GM_M3_S2 = 1.32712440018e20;

/** Solar flux at `distanceAU`, W/m² — the inverse-square fall-off from SOLAR_CONSTANT_W_M2 at 1 AU. */
export function solarFluxWPerM2(distanceAU: number): number {
  return SOLAR_CONSTANT_W_M2 / distanceAU ** 2;
}

/**
 * Areal density at which a fully absorbing sail *hovers*, kg/m² — the defining property of a
 * statite, and the one number that makes it one rather than a satellite.
 *
 * A sail facing the Sun feels radiation pressure over its area; gravity pulls it in at `GM/r²`.
 * Setting those equal, for an absorber (each photon deposits `p = E/c` once):
 *
 *     S·(1 AU)²·A / (m·c·r²) = GM / r²   →   m/A = S·(1 AU)² / (GM·c)
 *
 * **The `r²` cancels.** Both forces fall off as the inverse square, so a sail that hovers anywhere
 * hovers everywhere — which is what makes a statite possible at all, and why these arrays need no
 * altitude-keeping and have no orbital period.
 *
 * **Absorbing, not reflecting, because the sail is graphene** — which transmits 97.7% per layer and
 * reflects essentially nothing, so a graphene membrane is black rather than mirrored. A mirror would
 * get `2S/c` and so need twice this; the absorber gets `S/c` and needs **0.77 g/m²**. That is the
 * cheaper requirement, and it is the honest one for this material: quoting the textbook mirror
 * figure while assuming a carbon sail would be using two different reflectivities at once.
 *
 * 0.77 g/m² is the sanity check on the whole idea: demanding against IKAROS's ~10 g/m² sail, but an
 * order of magnitude off aluminium film's ~0.1 g/m² floor, so it sits inside what is physically
 * possible rather than beyond it. In graphene it is ~1,000 layers, 333 nm — see
 * STATITE_MIN_DISTANCE_AU for why that thinness, not the material's melting point, is what decides
 * how close in a statite can be sited.
 */
export const STATITE_AREAL_DENSITY_KG_PER_M2 =
  (SOLAR_CONSTANT_W_M2 * (AU_KM * 1000) ** 2) / (SUN_GM_M3_S2 * SPEED_OF_LIGHT_M_S);

/** Carbon's sublimation point at one atmosphere, K — the highest of any element, which is why a sail gets built of it. Only the *reference point* for the vapour-pressure curve below; nothing is ever operated near it. */
const CARBON_SUBLIMATION_POINT_K = 3915;
/** Enthalpy of sublimation of graphite, J/mol. */
const CARBON_SUBLIMATION_ENTHALPY_J_PER_MOL = 716_700;
const CARBON_MOLAR_MASS_KG_PER_MOL = 0.012;
const GAS_CONSTANT_J_PER_MOL_K = 8.314462618;
const STANDARD_ATMOSPHERE_PA = 101_325;
/** How long a statite is expected to hold station, s. A megastructure, so a millennium rather than a mission. The floor it implies is extremely insensitive to this: 100 / 1,000 / 10,000 years give 10.6 / 11.4 / 12.3 solar radii. */
const STATITE_DESIGN_LIFE_S = 1000 * 365.25 * 86_400;
/** Fraction of its own mass a sail may sublime away over that life before it stops hovering at the density it was built for. */
const STATITE_ALLOWED_MASS_LOSS = 0.1;

/**
 * Hottest a graphene sail can run, K — and the surprise is how low it is: **~1,435 K**, against
 * carbon's 3,915 K sublimation point.
 *
 * The sail's thinness is what bites. At 0.77 g/m² it is 333 nm of graphene, so it cannot afford to
 * lose much material at all: shedding a tenth of its mass over a millennium means a Langmuir
 * evaporation flux of only ~1.2×10⁻¹⁵ kg/m²/s per face,
 *
 *     J = p_vap · √(M / 2πRT)
 *
 * which needs a carbon vapour pressure under ~3×10⁻¹² Pa. Clausius–Clapeyron from the sublimation
 * point puts that at 1,435 K. So what limits a statite is the sublimation *rate*, not the
 * sublimation *point* — the same shape of result as the Millennial Sphere, where the binding
 * constraint also turned out not to be the one the material datasheet suggests.
 *
 * Solved by iteration because the flux carries its own `√T`; it converges in a few passes, the `T`
 * dependence being weak next to the exponential.
 */
function statiteMaxTemperatureK(): number {
  const allowedFluxKgPerM2S =
    (STATITE_AREAL_DENSITY_KG_PER_M2 * STATITE_ALLOWED_MASS_LOSS) / STATITE_DESIGN_LIFE_S / 2;
  let temperatureK = 1500;
  for (let iteration = 0; iteration < 100; iteration++) {
    const vapourPressurePa =
      allowedFluxKgPerM2S /
      Math.sqrt(CARBON_MOLAR_MASS_KG_PER_MOL / (2 * Math.PI * GAS_CONSTANT_J_PER_MOL_K * temperatureK));
    temperatureK =
      1 /
      (1 / CARBON_SUBLIMATION_POINT_K -
        (GAS_CONSTANT_J_PER_MOL_K / CARBON_SUBLIMATION_ENTHALPY_J_PER_MOL) *
          Math.log(vapourPressurePa / STANDARD_ATMOSPHERE_PA));
  }
  return temperatureK;
}

export const STATITE_MAX_TEMPERATURE_K = statiteMaxTemperatureK();

/**
 * How close to the Sun a statite can be sited, AU — **0.053 AU, 11.4 solar radii**, just outside
 * Parker Solar Probe's perihelion.
 *
 * This is the statite's only real constraint, and the one place it resembles the other types. A
 * black sail absorbs everything it intercepts and re-radiates from both faces, so
 *
 *     S/d² = 2·σ·T⁴   →   d = √(S / 2σT⁴)
 *
 * at `T` = STATITE_MAX_TEMPERATURE_K, with ε taken as 1 (a 333 nm graphene stack is opaque in the
 * thermal infrared as well as the visible, graphene's 2.3%-per-layer absorption being near
 * frequency-independent).
 *
 * **No area term.** Like the Solar Datacenter's panel floor, both sides of the balance scale with
 * the sail's own area, so this cannot be bought off by building bigger — and unlike the datacenter
 * there is no optimum further out to retreat to, because power per kg rises monotonically inward.
 * A statite array therefore belongs *at* this floor, in one shell, and nowhere else.
 */
export const STATITE_MIN_DISTANCE_AU = Math.sqrt(
  SOLAR_CONSTANT_W_M2 / (2 * STEFAN_BOLTZMANN * STATITE_MAX_TEMPERATURE_K ** 4),
);

/**
 * What a computronium skin radiates per m² at temperature `T` — `εσT⁴`, the whole of what caps a Moon
 * Brain's throughput. Shares HABITAT_EMISSIVITY with the habitats: it is the same kind of surface,
 * just held several hundred kelvin hotter (see COMPUTRONIUM_TEMPERATURE_K).
 */
export function computroniumFluxWPerM2(temperatureK: number): number {
  return HABITAT_EMISSIVITY * STEFAN_BOLTZMANN * temperatureK ** 4;
}

/**
 * What a droplet sheet radiates per m² of its radiating faces (both counted), W, as it cools from
 * `launchK` to `catchK`. Radiating as `εσT⁴` from both faces, a sheet carrying `ṁc` of heat capacity
 * past a point cools at `ṁc·dT/dx = −2Wεσ T⁴`, so the length it takes to cool is
 * `ṁc/(2Wεσ) · (T_c⁻³ − T_l⁻³)/3` while the heat it sheds is `ṁc·(T_l − T_c)`; the mass flow cancels,
 * leaving
 *
 *     q = 3εσ·(T_l − T_c) / (T_c⁻³ − T_l⁻³)
 *
 * — 52 kW/m² from 1,300 K to 900 K, sixteen times a 500 K skin.
 */
export function dropletSheetFluxWPerM2(launchK: number, catchK: number): number {
  return (3 * MOON_BRAIN_STREAM_EMISSIVITY * STEFAN_BOLTZMANN * (launchK - catchK)) / (catchK ** -3 - launchK ** -3);
}

export interface MoonBrainStreams {
  count: number;
  /** Each stream's apex, above the surface, m. */
  heightM: number;
  /** How far downrange each lands, m. */
  groundRangeM: number;
  /** Each stream's length along its arc, m. */
  lengthM: number;
  widthM: number;
  /** All the streams' radiating faces, both sides of every sheet, m². */
  areaM2: number;
}

/**
 * A Moon Brain's streams at radius `radiusM` (see MOON_BRAIN_FOUNTAINS). Each is a parabola of height
 * `h` launched at elevation θ, so it lands `D = 4h/tanθ` downrange and runs
 *
 *     L = (D/2)·(√(1 + k²) + asinh(k)/k),   k = tanθ
 *
 * along its arc — over flat ground, a slight underestimate of the arc over a moon's curve. All of it
 * scales with the radius, so the streams' area is a fixed multiple of the skin's: 0.52×.
 */
export function moonBrainStreams(radiusM: number): MoonBrainStreams {
  const count = MOON_BRAIN_FOUNTAINS * MOON_BRAIN_STREAMS_PER_FOUNTAIN;
  const heightM = MOON_BRAIN_STREAM_HEIGHT_FRACTION * radiusM;
  const k = Math.tan((MOON_BRAIN_STREAM_ELEVATION_DEG * Math.PI) / 180);
  const groundRangeM = (4 * heightM) / k;
  const lengthM = (groundRangeM / 2) * (Math.sqrt(1 + k * k) + Math.asinh(k) / k);
  const widthM = MOON_BRAIN_STREAM_WIDTH_FRACTION * radiusM;
  return { count, heightM, groundRangeM, lengthM, widthM, areaM2: count * 2 * widthM * lengthM };
}

/**
 * How far from the Sun a Moon Brain breaks even: where the sunlight its cross-section intercepts
 * equals all it can radiate — its skin at COMPUTRONIUM_TEMPERATURE_K and its streams. Both scale as
 * R², so the radius cancels:
 *
 *     πR²·S/d² = 4πR²·εσT⁴ + A_streams·q   →   d = √(πS / (4π·εσT⁴ + (A_streams/R²)·q))
 *
 * — 0.106 AU. (The skin alone would break even at 0.33 AU, where the brains sat before they had
 * streams; the streams radiate 8.5× as much again.) Inside it a brain has surplus light and is
 * limited only by its radiators; outside, it cannot gather enough to run flat out.
 */
export function moonBrainSolarBalanceAU(): number {
  const unit = moonBrainStreams(1);
  const radiatedPerR2 =
    4 * Math.PI * computroniumFluxWPerM2(COMPUTRONIUM_TEMPERATURE_K) +
    unit.areaM2 * dropletSheetFluxWPerM2(MOON_BRAIN_STREAM_LAUNCH_K, MOON_BRAIN_STREAM_CATCH_K);
  return Math.sqrt((Math.PI * SOLAR_CONSTANT_W_M2) / radiatedPerR2);
}

/**
 * A zero-g sphere's radiator belt: a flat ring round its equator, radiating from both faces and held
 * edge-on to the Sun, as a Kalpana's is (notes/types.md: "above 1× the habitat has to shed heat through
 * dedicated external radiator arrays"). Its panels run warmer than the skin — BELT_RADIATOR_TEMPERATURE_K
 * — and, edge-on, take only a sliver of sunlight (BELT_RADIATOR_ABSORPTANCE), so each m² sheds
 * `2εσT⁴ − α·S`; floored, like the skin's, at 15% of its clear-sky budget for the few very close in.
 */
export function beltRadiatorFluxWPerM2(distanceAU: number): number {
  const clearSky = 2 * HABITAT_EMISSIVITY * STEFAN_BOLTZMANN * BELT_RADIATOR_TEMPERATURE_K ** 4;
  return Math.max(clearSky - (BELT_RADIATOR_ABSORPTANCE * SOLAR_CONSTANT_W_M2) / distanceAU ** 2, clearSky * 0.15);
}

/** A belt radiator's panel temperature, K — the habitat's coolant loop, a little above room temperature. */
const BELT_RADIATOR_TEMPERATURE_K = 300;
/** Sunlight an edge-on belt still catches, as a fraction of the flux at its distance. */
const BELT_RADIATOR_ABSORPTANCE = 0.05;

/**
 * The radiator a habitat with `skinAreaM2` of hull needs to shed `heatW` at `distanceAU` — the heat past
 * what its own skin can shed there, over what an edge-on radiator sheds per m². Absent (no field at all)
 * when the skin copes: any Millennial Sphere at or under 1× its thermal load, and most cylinders.
 *
 * Everything a habitat draws ends up as heat, so `heatW` is its power draw — for a sphere, its
 * residents'; for a cylinder, its residents' and its lighting's (see habitatPowerW). The light a
 * cylinder's sun mirror brings in is taken to be let in at the level its lamps would otherwise give.
 */
function radiatorBelt(heatW: number, skinAreaM2: number, distanceAU: number): { radiatorAreaM2?: number } {
  const excessW = heatW - skinAreaM2 * habitatRadiatingCapacityWPerM2(distanceAU);
  // A sliver over, from rounding at exactly 1×, isn't a belt.
  if (excessW <= skinAreaM2 * habitatRadiatingCapacityWPerM2(distanceAU) * 1e-6) return {};
  return { radiatorAreaM2: excessW / beltRadiatorFluxWPerM2(distanceAU) };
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
 * How many hulls a rotating habitat actually builds: the rolled count (`hullCountFor` — 1, or an
 * O'Neill complex's 2/4/6/8) when its host's share per hull stays under the structural ceiling
 * (`maxUsefulSpinRadiusM`), and otherwise as many as it takes to spend the whole budget without any
 * hull passing it. A hull can't grow past that ceiling, so a host with more mass than one can use used
 * to leave the rest as surplus — up to 99% of the rock on the largest metal hosts; now it builds more
 * of them instead, as many as the rock pays for, each taking an equal share (so each sits a little
 * under the ceiling and nothing is left over). Pairs stay pairs.
 *
 * The open-to-space megastructures are authored, never generated, and keep the count they're given.
 */
export function rotatingHullCount(type: RotatingGeometryType, composition: AsteroidComposition, rolledHulls: number, plan: DeckPlan): number {
  const geometry = ROTATING_GEOMETRY[type];
  if (geometry.openToSpace === true) return rolledHulls;
  const atCeilingKg = rotatingMassBreakdownKg(geometry, maxUsefulSpinRadiusM(composition.tier), maxSpinRadiusM(composition.tier), plan).totalKg;
  const hulls = Math.max(rolledHulls, Math.ceil(composition.shieldingMassKg / atCeilingKg));
  return geometry.alwaysPaired === true ? 2 * Math.ceil(hulls / 2) : hulls;
}

/**
 * How one rotating habitat's interior is divided vertically — the two decisions that were once a
 * single boolean and a global constant.
 *
 * `ceilingHeightM` is both the sealed height above a floor and, when there is a stack, the spacing
 * between levels; they are the same quantity because a stack is that one sealed layer repeated
 * inward. Every rotating type has one whether or not it stacks, because the air standing under that
 * ceiling is a real part of what the floor carries (see `internalLoadKgPerM2`).
 */
export interface DeckPlan {
  ceilingHeightM: number;
  /** Whether levels are stacked inward of the 1 g floor. False either because the type can't (no `multiDeck`) or because this habitat's roll chose one large floor instead. */
  stacked: boolean;
}

/** The plan for a type that can't stack at all — the torus, sphere, disk and classic O'Neill, which keep the catalogue's original 1 km ceiling. */
export const UNSTACKED_DECK_PLAN: DeckPlan = { ceilingHeightM: DEFAULT_CEILING_HEIGHT_M, stacked: false };

/**
 * Radii of the levels stacked inward of a cylinder's 1 g floor, outermost first — one every
 * `plan.ceilingHeightM` down to DECK_MIN_GRAVITY_FRACTION of the spin radius. Empty for every type
 * that doesn't stack, and empty below `minMultiLevelRadiusM`, where the 0.8 g line sits less than
 * one spacing in.
 */
function deckRadiiM(geometry: RotatingGeometry, spinRadiusM: number, plan: DeckPlan): number[] {
  if (!plan.stacked || !geometry.multiDeck || geometry.lengthCoefficient === undefined) return [];
  // Both must be real positive lengths or the loop below never terminates — a NaN radius compares
  // false against everything, so it would push levels until the array overflowed. Generated designs
  // can't get here with either missing, but `canStackAtRadiusM` runs over hand-authored records that
  // are only *asserted* to be well-formed, and validating one is precisely when it isn't yet.
  if (!(spinRadiusM > 0) || !(plan.ceilingHeightM > 0)) return [];
  // Compared against the innermost radius rather than counted from `1 - DECK_MIN_GRAVITY_FRACTION`:
  // that subtraction is 0.19999999999999996 in binary floating point, which loses the level that
  // lands exactly on the 0.8 g line (the very first hull that earns a second floor).
  const innermostM = spinRadiusM * DECK_MIN_GRAVITY_FRACTION;
  const spacingM = ceilingHeightAtRadiusM(geometry, spinRadiusM, plan.ceilingHeightM);
  const radii: number[] = [];
  for (let index = 1; ; index++) {
    const radiusM = spinRadiusM - index * spacingM;
    if (radiusM < innermostM) return radii;
    radii.push(radiusM);
  }
}

/** Every floor of one hull — the 1 g surface first, then each stacked level. */
function floorsOf(
  geometry: RotatingGeometry,
  spinRadiusM: number,
  plan: DeckPlan,
): { areaM2: number; radiusM: number }[] {
  const lengthM = (geometry.lengthCoefficient ?? 0) * spinRadiusM;
  return [
    { areaM2: geometry.habitableCoefficient * spinRadiusM ** 2, radiusM: spinRadiusM },
    ...deckRadiiM(geometry, spinRadiusM, plan).map((radiusM) => ({
      areaM2: 2 * Math.PI * radiusM * lengthM,
      radiusM,
    })),
  ];
}

/** Total floor area of one hull: the 1 g surface plus every stacked level. */
export function rotatingFloorAreaM2(geometry: RotatingGeometry, spinRadiusM: number, plan: DeckPlan): number {
  return floorsOf(geometry, spinRadiusM, plan).reduce((total, floor) => total + floor.areaM2, 0);
}

/**
 * Whether a level fits inside the 0.8 g line at this radius — the authoritative answer to "was
 * stacking on the table for this habitat", used both to gate `levelCount` and by the validator.
 *
 * Asked of `deckRadiiM` rather than compared against `minMultiLevelRadiusM`, so the two can never
 * disagree. They can: `1 - DECK_MIN_GRAVITY_FRACTION` is 0.19999999999999996 in binary floating
 * point, so the analytic threshold lands a hair *above* the radius at which the first level actually
 * fits — `minMultiLevelRadiusM(100)` is 500.0000000000001, and a 500 m hull really does fit a level
 * at 400 m. Comparing against it would have hidden the Levels row on a habitat that has one. Rare at
 * a fixed 1 km ceiling; not rare at all once the ceiling is drawn from a 900 m range.
 */
export function canStackAtRadiusM(
  geometry: RotatingGeometry,
  spinRadiusM: number,
  ceilingHeightM: number,
): boolean {
  return deckRadiiM(geometry, spinRadiusM, { ceilingHeightM, stacked: true }).length > 0;
}

/**
 * Smallest spin radius with room for a level inside the 0.8 g line, for a given ceiling height —
 * `5 × ceiling`, so 500 m at DECK_SPACING_MIN_M and 5 km at DECK_SPACING_MAX_M. Below it the stacked
 * and single-level designs are the same habitat and the roll has nothing to decide.
 *
 * The analytic form, for documentation, error messages and tests. `canStackAtRadiusM` is what the
 * code branches on — see there for the exact-arithmetic reason they are not interchangeable.
 *
 * It used to be one constant, because the ceiling was. Making it a function of the ceiling is what
 * turns stacking from a feature of the largest 23% of cylinders into something almost all of them
 * can reach at the shallow end of the range.
 */
export function minMultiLevelRadiusM(ceilingHeightM: number): number {
  return ceilingHeightM / (1 - DECK_MIN_GRAVITY_FRACTION);
}

/**
 * How this particular habitat divides its interior: the ceiling height it was built to, and whether
 * it stacks levels or spends the same mass on one larger floor. See MULTI_LEVEL_PROBABILITY for why
 * stacking is a roll rather than the area-maximising answer, and DECK_SPACING_MIN_M for why the
 * height is one too.
 *
 * Its own seed stream, like `rotatingPopulationDensity`: the 'habitatSizing' stream's first value is
 * the O'Neill hull count, which the eligibility gate re-derives independently, so a draw inserted
 * ahead of it would silently desync the gate from the sizing.
 *
 * Draw order inside this stream is load-bearing too. The stacking roll stays first, so which
 * habitats stack is exactly what it was before the ceiling became a draw, and the height is drawn
 * second — for stacked and single-level habitats alike, since a cylinder has a ceiling either way.
 *
 * Log-uniform over the range rather than uniform, for the same reason `drawDensityPerKm2` is
 * log-normal: the range spans 10×, and uniform in linear space would put two thirds of all
 * cylinders above 400 m and make the arcology end of the range rare for no reason. Rounded to 10 m
 * because a drawn ceiling is a design decision someone wrote down, not a real number.
 */
export function deckPlanFor(identity: string, type: HabitatType): DeckPlan {
  if (!isRotatingGeometryType(type) || !ROTATING_GEOMETRY[type].multiDeck) return UNSTACKED_DECK_PLAN;
  const random = seededRandom(identity, 'habitatLevels');
  const stacked = random() < MULTI_LEVEL_PROBABILITY;
  const [minM, maxM] = ROTATING_GEOMETRY[type].ceilingRangeM ?? [DECK_SPACING_MIN_M, DECK_SPACING_MAX_M];
  const logMin = Math.log(minM);
  const logMax = Math.log(maxM);
  const ceilingHeightM = Math.round(Math.exp(logMin + random() * (logMax - logMin)) / 10) * 10;
  return { ceilingHeightM, stacked };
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
  /** `internalLoadKgPerM2` over every floor — landscape, buildings and air. */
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
  plan: DeckPlan,
): RotatingMassBreakdown {
  const shieldedAreaM2 = geometry.shieldedCoefficient * spinRadiusM ** 2;
  const shieldingKg = shieldedAreaM2 * SHIELDING_KG_PER_M2;
  // An unroofed ring has no pressure drop to take, so its 1 g floor holds the whole atmosphere up
  // rather than one sealed level's worth — and that column is its radiation shield, which is why its
  // `shieldedCoefficient` is zero and the term above vanishes. See RotatingGeometry.openToSpace.
  const openLoadKgPerM2 = FLOOR_FIXED_LOAD_KG_PER_M2 + FULL_AIR_COLUMN_KG_PER_M2;
  const sealedLoadKgPerM2 = internalLoadKgPerM2(ceilingHeightAtRadiusM(geometry, spinRadiusM, plan.ceilingHeightM));
  let internalKg = 0;
  let structuralKg =
    shieldedAreaM2 * ringStructuralMassKgPerM2(SHIELDING_KG_PER_M2, spinRadiusM, spinRadiusM, maxRadiusM);
  const floors = floorsOf(geometry, spinRadiusM, plan);
  // `floorsOf` runs outward-in: the 1 g deck first, then each one inward of it. On an open ring the
  // *last* of them is the visible surface under the sky, and it alone carries a full atmospheric
  // column; everything outward of it is a sealed deck with its own roof and its own ρ·h. Charging the
  // column on all of them would bill every deck for a whole sky, and charging it on the outermost
  // would put the heaviest floor where structure costs most (see RotatingGeometry.openToSpace).
  const openIndex = geometry.openToSpace === true ? floors.length - 1 : -1;
  for (let index = 0; index < floors.length; index++) {
    const floor = floors[index];
    const loadKgPerM2 = index === openIndex ? openLoadKgPerM2 : sealedLoadKgPerM2;
    internalKg += floor.areaM2 * loadKgPerM2;
    structuralKg +=
      floor.areaM2 * ringStructuralMassKgPerM2(loadKgPerM2, floor.radiusM, spinRadiusM, maxRadiusM);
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
  plan: DeckPlan,
): boolean {
  const maxRadiusM = maxSpinRadiusM(composition.tier);
  if (radiusM >= maxRadiusM) return false;
  // Single-level accounting, and the stacking roll cannot change the answer: the gate asks about a
  // 224 m hull, and the smallest radius any level fits inside is `minMultiLevelRadiusM` at the
  // shallowest ceiling in the range — 500 m, still comfortably above it. The *ceiling* does matter
  // even here, though, because a single floor still carries the air standing under it.
  const required = rotatingMassBreakdownKg(ROTATING_GEOMETRY[type], radiusM, maxRadiusM, {
    ...plan,
    stacked: false,
  }).totalKg;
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

/** Total floor area inside one dumbbell cluster, m². Level surfaces in a tethered sphere are cylinders about the spin axis, so slicing a sphere at spacing `h` gives floors of area `π(r² − x²)` totalling exactly `V / h`. */
export function dumbbellFloorAreaM2(sphereRadiusM: number, sphereCount: number): number {
  return ((4 / 3) * Math.PI * sphereRadiusM ** 3 * sphereCount) / DUMBBELL_FLOOR_SPACING_M;
}

/** Landscape, buildings and air on every floor inside one dumbbell cluster, kg — the same load a cylinder's decks carry, at the dumbbell's own 100 m ceiling. */
export function dumbbellDeckMassKg(sphereRadiusM: number, sphereCount: number): number {
  return dumbbellFloorAreaM2(sphereRadiusM, sphereCount) * internalLoadKgPerM2(DUMBBELL_FLOOR_SPACING_M);
}

/**
 * One dumbbell cluster's shells, the decks inside them, and the tether that swings the lot, kg.
 *
 * The decks used to be free. The cluster was charged for its shells alone, while every cylinder paid
 * `internalLoadKgPerM2` on each of its floors — and since a sphere's floor area is `r/300` times its
 * shell area, a 3 km sphere was getting ten times its shell area in uncosted living space. That one
 * omission, not the finer floor spacing, was why the type held 77% of the rotating population: it
 * bought floor at 0.61 m²/t against a Kalpana's 0.08, and the advantage *grew* with radius.
 *
 * Charging it changes the type's scaling, which is the point. Shells go as `r²` and decks as `r³`, so
 * past `r ≈ 960 m` — where `10.4·r` overtakes the 10 t/m² shell — the decks dominate and affordable
 * radius grows as `budget^(1/3)` rather than `^(1/2)`. Floor area therefore becomes *linear* in host
 * mass instead of superlinear, and floor per tonne flattens onto `1/internalLoad` ≈ 0.32 m²/t. The
 * type keeps a real edge over the cylinders — a sphere has no endcaps or windows to shield, and its
 * tether reaches 1 g from hosts no cylinder can spin — but it no longer runs away with the belt.
 *
 * Deliberately no `ringStructuralMassKgPerM2` term on those decks, unlike a cylinder's. A cylinder
 * deck is a free-standing ring carrying its own hoop tension; a deck inside a sphere is a plate
 * carried by the shell, which is carried by the tether — and `tetherMassRatio` is what prices that,
 * now against the whole payload rather than just the shells. Charging the decks hoop tension as well
 * would also impose a hard wall at `T = r_max` (the formula diverges there), destroying the one
 * property that makes this type interesting: a tapered tether has no wall, only a bill.
 */
export function dumbbellClusterMassKg(sphereRadiusM: number, sphereCount: number, maxRadiusM: number): number {
  const shellKg = sphereCount * 4 * Math.PI * sphereRadiusM ** 2 * SHIELDING_KG_PER_M2;
  const payloadKg = shellKg + dumbbellDeckMassKg(sphereRadiusM, sphereCount);
  return payloadKg * (1 + tetherMassRatio(dumbbellTetherM(sphereRadiusM), maxRadiusM));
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
  // Shells alone, with neither decks nor tether charged, would buy exactly this — so the answer is
  // always below it, and the bracket holds however the other two terms grow.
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

/**
 * The air inside a weightless sphere, kg — `V·ρ`, and the term this model used to leave out.
 *
 * Every other pressurised habitat already buys its atmosphere, through `internalLoadKgPerM2`'s
 * `ρ·h` term charged on each floor. That accounting is exact rather than approximate: a floor every
 * `h` metres over area `A` encloses `A·h` of volume and is charged `A·ρ·h`, so a cylinder or a
 * dumbbell pays `ρ · volume` — precisely this. The sphere had no floors, so it paid nothing, and was
 * the one type getting its atmosphere free.
 *
 * It matters more than the pressure wall it sits beside, and much earlier. Both scale as `r³`, at a
 * fixed ratio of `0.4 · 2·g₀·r_max / (factor·P)` — **18× in the air's favour at fiber tier**, though
 * only 0.4× at metal tier, whose thick wall really does dominate. Against the flat 10 t/m² shielding
 * the air wins at `r = 3·S/ρ`, which is **25 km**: two orders of magnitude inside the 458 km where
 * the wall overtakes it (see MILLENNIAL_COMPARTMENT_WALL_FACTOR).
 */
export function millennialSphereAirMassKg(radiusM: number): number {
  return (4 / 3) * Math.PI * radiusM ** 3 * CABIN_AIR_DENSITY_KG_PER_M3;
}

/** Shielding, pressure wall and enclosed air for a sphere of this radius, kg. Rises as r² then r³, so it is monotonic and the solve can bisect it. */
export function millennialSphereMassKg(radiusM: number, maxRadiusM: number): number {
  return (
    4 * Math.PI * radiusM ** 2 * (SHIELDING_KG_PER_M2 + pressureWallKgPerM2(radiusM, maxRadiusM)) +
    millennialSphereAirMassKg(radiusM)
  );
}

/**
 * Largest sphere this host can afford once its air has somewhere to push against. Shielding alone
 * would give `√(M / 4πS)`; the wall term pulls that down, harder on metal-tier hosts whose `r_max` is
 * 8× smaller.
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

/**
 * One modular-station module, kg: shielding over its whole skin (the barrel and both ends), the
 * pressure wall holding its air in, and the air. The wall is a cylinder's — hoop stress `P·r/t`, twice
 * a sphere's `P·r/2t` — but at 4 m it is a few kg/m² against the 10 t/m² of shielding, so it barely
 * registers; it's charged so the gate and the sizing agree, as the sphere's is.
 *
 * The arrays and radiators aren't charged: at 5 kg/m² they come to under 0.01% of a module's
 * shielding per resident it houses.
 */
export function moduleMassKg(maxRadiusM: number): number {
  const skinM2 = 2 * Math.PI * MODULE_RADIUS_M * MODULE_LENGTH_M + 2 * Math.PI * MODULE_RADIUS_M ** 2;
  const wallKgPerM2 = (HABITAT_ATMOSPHERIC_PRESSURE_PA * MODULE_RADIUS_M) / (G0 * maxRadiusM);
  return skinM2 * (SHIELDING_KG_PER_M2 + wallKgPerM2) + moduleVolumeM3() * CABIN_AIR_DENSITY_KG_PER_M3;
}

/** One module's pressurised volume, m³. */
export function moduleVolumeM3(): number {
  return Math.PI * MODULE_RADIUS_M ** 2 * MODULE_LENGTH_M;
}

/** How many modules a host's shielding budget pays for. */
export function modularModuleCount(budgetKg: number, maxRadiusM: number): number {
  return Math.floor(budgetKg / moduleMassKg(maxRadiusM));
}

/**
 * Where a habitat's power comes from, and so what the model draws for it:
 *  - 'hull' — panels on the spinning hull itself. Only the types whose hull turns its *side* to the Sun
 *    (Kalpana, Hempsell, Stanford torus) may, since everything else turns a lit habitable face, a
 *    window or a mirror's light path that way; and only when the panels fit at all — the area needed
 *    is no more than the hull's cross-section to the Sun (`hullSolarCrossSectionM2`). Spin doesn't
 *    change that limit: a panel spun round averages exactly what the hull's shadow intercepts.
 *  - 'tetherDisk' — a dumbbell's equivalent: a disk across its tethers, square to the Sun along the
 *    spin axis, inside the spheres' inner faces.
 *  - 'array' — separate, non-spinning arrays, when neither of those can carry the load (or the type
 *    may not try).
 *  - 'fusion' — past SOLAR_POWER_MAX_AU, or on anything with no `solarArrayAreaM2`.
 * Undefined for a design with no power to source (nobody lives there, or it is its own power plant).
 * Derived rather than stored, so the inspector's row and the model can't disagree about it.
 */
export type PowerMounting = 'hull' | 'tetherDisk' | 'array' | 'fusion';

export function powerMounting(design: HabitatDesign): PowerMounting | undefined {
  const geometry = design.geometry;
  if (design.population === undefined || design.population <= 0) return undefined;
  switch (geometry.kind) {
    case 'rotating':
    case 'dumbbell':
    case 'terrarium':
    case 'millennialSphere':
    case 'modular':
    case 'caves':
    case 'tented': {
      const areaM2 = geometry.solarArrayAreaM2;
      if (areaM2 === undefined) return 'fusion';
      const hullM2 = hullSolarCrossSectionM2(design);
      if (hullM2 !== undefined && areaM2 <= hullM2) return geometry.kind === 'dumbbell' ? 'tetherDisk' : 'hull';
      return 'array';
    }
    default:
      return undefined;
  }
}

/** The types that may put panels on their spinning hull — see PowerMounting's 'hull'. */
const HULL_SOLAR_TYPES: ReadonlySet<HabitatType> = new Set(['kalpana', 'hempsell', 'stanfordTorus']);

/**
 * The most panel area a habitat's own structure can carry, m² — the hull's cross-section to the Sun
 * for a type allowed to use it, or a dumbbell's tether disk — or undefined where it may not:
 *  - a Kalpana or Hempsell, side-on to the Sun: 2R × L per hull;
 *  - a Stanford torus, its ring edge-on to the Sun: the outer bowl's 2r band, 2R across — 2R × 2r per hull;
 *  - a dumbbell: a disk out to its spheres' inner faces, π(R − 2r)², R the tether and r a sphere.
 */
export function hullSolarCrossSectionM2(design: HabitatDesign): number | undefined {
  const geometry = design.geometry;
  if (geometry.kind === 'dumbbell') return Math.PI * Math.max(geometry.spinRadiusM - 2 * geometry.sphereRadiusM, 0) ** 2;
  if (geometry.kind !== 'rotating' || !HULL_SOLAR_TYPES.has(design.type)) return undefined;
  const radiusM = geometry.spinRadiusM;
  if (design.type === 'stanfordTorus') return geometry.hullCount * 2 * radiusM * 2 * STANFORD_TUBE_FRACTION * radiusM;
  return geometry.hullCount * 2 * radiusM * (geometry.lengthM ?? 0);
}

/**
 * The solar array a weightless habitat drawing `powerW` needs at `distanceAU`, m² — at PANEL_EFFICIENCY,
 * the industrial arrays' — as the field to spread into its design; nothing past SOLAR_POWER_MAX_AU,
 * where it runs on fusion instead.
 */
export function solarPower(powerW: number, distanceAU: number): { solarArrayAreaM2?: number } {
  if (distanceAU > SOLAR_POWER_MAX_AU) return {};
  return { solarArrayAreaM2: powerW / (solarFluxWPerM2(distanceAU) * PANEL_EFFICIENCY) };
}

/**
 * A fusion plant putting out `powerW` of electricity: its reactor's volume, m³, and its radiators' area,
 * m² (one face; they shed from both), for the rest of the reactor's heat. Derived rather than stored on a
 * design — they follow from the population alone, as the power does — so the model draws them from the
 * same numbers the inspector would.
 */
export function fusionPlant(powerW: number): { reactorVolumeM3: number; radiatorAreaM2: number } {
  const wasteW = powerW * (1 / FUSION_EFFICIENCY - 1);
  return {
    reactorVolumeM3: powerW / FUSION_EFFICIENCY / FUSION_POWER_DENSITY_W_PER_M3,
    radiatorAreaM2: wasteW / (2 * HABITAT_EMISSIVITY * STEFAN_BOLTZMANN * FUSION_RADIATOR_K ** 4),
  };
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
  plan: DeckPlan,
): number {
  const geometry = ROTATING_GEOMETRY[type];
  const maxRadiusM = maxSpinRadiusM(composition.tier);
  const ceilingM = maxUsefulSpinRadiusM(composition.tier);
  const budgetKg = composition.shieldingMassKg / hullCount;
  const solve = (stacked: boolean): number => {
    const attempt: DeckPlan = { ...plan, stacked };
    if (rotatingMassBreakdownKg(geometry, ceilingM, maxRadiusM, attempt).totalKg <= budgetKg) return ceilingM;
    let low = 0;
    let high = ceilingM;
    for (let step = 0; step < SPIN_RADIUS_SOLVE_STEPS; step++) {
      const mid = (low + high) / 2;
      if (rotatingMassBreakdownKg(geometry, mid, maxRadiusM, attempt).totalKg <= budgetKg) low = mid;
      else high = mid;
    }
    return low;
  };

  const radiusM = solve(plan.stacked);
  // Required mass steps up discontinuously the moment the first level appears, so a budget landing
  // inside that step solves to just under `minMultiLevelRadiusM` — a habitat that paid the stacking
  // intent's price and got a single floor anyway, smaller than the single-level design would have
  // built. An intent that can't be realised falls back rather than underbuilding.
  if (plan.stacked && deckRadiiM(geometry, radiusM, plan).length === 0) return solve(false);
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

/** The spacing between a Diskworld's levels, m — see DISKWORLD_MAX_LEVELS. */
export function diskworldLevelSpacingM(spinRadiusM: number): number {
  const spanM = (DISKWORLD_OUTER_FLOOR_FRACTION - DISKWORLD_HUB_FRACTION) * spinRadiusM;
  return Math.max(DECK_SPACING_MIN_M, spanM / DISKWORLD_MAX_LEVELS);
}

/** Radius of each Diskworld level's floor, m, outermost first — each with a full spacing between it and the hub (or the next floor in), for its reflector. */
export function diskworldLevelRadiiM(spinRadiusM: number): number[] {
  const spacingM = diskworldLevelSpacingM(spinRadiusM);
  const hubM = DISKWORLD_HUB_FRACTION * spinRadiusM;
  const radii: number[] = [];
  for (
    let radiusM = DISKWORLD_OUTER_FLOOR_FRACTION * spinRadiusM;
    radiusM - spacingM >= hubM - 1e-9 * spinRadiusM && radii.length < DISKWORLD_MAX_LEVELS;
    radiusM -= spacingM
  ) {
    radii.push(radiusM);
  }
  return radii;
}

/** A Diskworld's depth along its axis, m — about 1.3 level spacings; see DISKWORLD_REFLECTOR_TILT_DEG. */
export function diskworldDepthM(spinRadiusM: number): number {
  const tilt = (DISKWORLD_REFLECTOR_TILT_DEG * Math.PI) / 180;
  return (diskworldLevelSpacingM(spinRadiusM) * (1 - DISKWORLD_HEADROOM)) / Math.tan(tilt);
}

/**
 * Lighting load for a habitat's floor, W. Zero for a sunlit design — its mirrors are free — and for
 * the weightless types, which have no floor to light (see HabitatDesign.habitableAreaM2). Every other
 * floor, from a Kalpana's sealed decks to the open land under a Bishop ring's artificial sun, pays
 * AMBIENT_LIGHTING_W_PER_M2 over its whole area — less `mirrorLitM2`, the part a stacking cylinder's
 * sun mirror lights for free (see mirrorLitAreaM2).
 */
export function habitatLightingW(type: HabitatType, habitableAreaM2: number | undefined, mirrorLitM2 = 0): number {
  if (habitableAreaM2 === undefined || HABITAT_SUNLIT[type] !== false) return 0;
  return Math.max(0, habitableAreaM2 - mirrorLitM2) * AMBIENT_LIGHTING_W_PER_M2;
}

/**
 * Everything the habitat draws: its residents' own per-capita share, plus the ambient lighting its
 * floor needs whether or not anyone is standing on it.
 */
export function habitatPowerW(type: HabitatType, population: number, habitableAreaM2: number | undefined, mirrorLitM2 = 0): number {
  return population * POWER_PER_RESIDENT_W + habitatLightingW(type, habitableAreaM2, mirrorLitM2);
}

/**
 * Floor a Kalpana or Hempsell's sun mirror lights, m², over every hull: the innermost level, the one
 * floor sunlight down the axis reaches — the whole floor of a single-level hull. Zero on any other
 * type, and on a stack deeper than MIRROR_MAX_LEVELS, which isn't built with a mirror at all.
 *
 * Derived from the stored geometry rather than stored itself: the levels sit one `ceilingHeightM`
 * apart inward of the 1 g floor (see deckRadiiM), so the innermost is at R − (levels − 1)·ceiling,
 * and its floor is 2πrL.
 */
export function mirrorLitAreaM2(
  type: HabitatType,
  geometry: Pick<RotatingDesign, 'hullCount' | 'spinRadiusM' | 'lengthM' | 'ceilingHeightM' | 'levelCount'>,
): number {
  const levels = geometry.levelCount ?? 1;
  if (!MIRRORED_CYLINDER_TYPES.has(type) || levels > MIRROR_MAX_LEVELS || geometry.lengthM === undefined) return 0;
  const innermostM = geometry.spinRadiusM - (levels - 1) * (geometry.ceilingHeightM ?? DEFAULT_CEILING_HEIGHT_M);
  return 2 * Math.PI * Math.max(0, innermostM) * geometry.lengthM * geometry.hullCount;
}

/** habitatLightingW for a finished design. */
export function designLightingW(design: HabitatDesign): number {
  return habitatLightingW(design.type, design.habitableAreaM2, designMirrorLitM2(design));
}

/** habitatPowerW for a finished design — what its energy row reports and its power plant is sized to. */
export function designPowerW(design: HabitatDesign): number {
  return habitatPowerW(design.type, design.population ?? 0, design.habitableAreaM2, designMirrorLitM2(design));
}

function designMirrorLitM2(design: HabitatDesign): number {
  return design.geometry.kind === 'rotating' ? mirrorLitAreaM2(design.type, design.geometry) : 0;
}

/**
 * Per-type sizing and population for one assigned habitat, as a structured record — see
 * habitatDesign.ts for why the numbers are kept rather than formatted away here.
 *
 * `distanceAU` is the host's semi-major axis (used for the thermal terms and array output) and
 * `perihelionAU` its closest approach (used where the *worst* case is what matters — a solar array
 * has to survive perihelion, which is why notes/distribution.md sites the industrial types on `q`,
 * not `a`).
 *
 * **The draws below, and the order they come off `random`, are load-bearing.** proceduralHabitat's
 * eligibility gate independently re-derives this stream's first value (the O'Neill hull count), so
 * consuming anything ahead of it silently reassigns every object in the catalogue. The golden table
 * in proceduralHabitat.test.ts exists to catch exactly that.
 */
export function habitatDesign(
  identity: string,
  type: HabitatType,
  composition: AsteroidComposition,
  distanceAU: number,
  perihelionAU: number,
): HabitatDesign {
  const random = seededRandom(identity, 'habitatSizing');

  if (isRotatingGeometryType(type)) {
    const geometry = ROTATING_GEOMETRY[type];
    const plan = deckPlanFor(identity, type);
    const hullCount = rotatingHullCount(type, composition, hullCountFor(type, random), plan);
    const radiusM = rotatingSpinRadiusM(type, composition, hullCount, plan);
    const mass = rotatingMassBreakdownKg(geometry, radiusM, maxSpinRadiusM(composition.tier), plan);
    const levelCount = 1 + deckRadiiM(geometry, radiusM, plan).length;
    const habitableAreaM2 = rotatingFloorAreaM2(geometry, radiusM, plan) * hullCount;
    // Density follows the *finished* floor area, so the same rock stacked into ten levels settles
    // more thinly than the single-floor alternative — it is a bigger place to live.
    const densityPerKm2 = rotatingPopulationDensity(identity, habitableAreaM2 / 1e6);
    const population = (habitableAreaM2 / 1e6) * densityPerKm2;

    // The hull's dimensions, apart so the mirror's share of the lighting can be read off them.
    const shape = {
      hullCount,
      spinRadiusM: radiusM,
      ...(geometry.lengthCoefficient !== undefined ? { lengthM: radiusM * geometry.lengthCoefficient } : {}),
      // Set only on the types that draw a ceiling (the stacking cylinders). The four that can't
      // stack all sit at DEFAULT_CEILING_HEIGHT_M, and a row reading "1 km" on every single torus,
      // sphere, disk and O'Neill is a fact about the catalogue rather than about the habitat.
      ...(geometry.multiDeck === true ? { ceilingHeightM: ceilingHeightAtRadiusM(geometry, radiusM, plan.ceilingHeightM) } : {}),
      // Set whenever stacking was on the table, including when this habitat turned it down: for a
      // type that could have stacked, one floor is a choice worth showing (see
      // MULTI_LEVEL_PROBABILITY). Too small for any level to fit and there was no choice to make,
      // so it stays unset and the row stays hidden.
      ...(geometry.multiDeck === true && canStackAtRadiusM(geometry, radiusM, plan.ceilingHeightM)
        ? { levelCount }
        : {}),
    };

    const powerW = habitatPowerW(type, population, habitableAreaM2, mirrorLitAreaM2(type, shape));

    return {
      type,
      population,
      habitableAreaM2,
      structuralMaterial: STRUCTURAL_MATERIAL[composition.spectralType],
      limitingFactor: rotatingLimitingFactor(radiusM, maxUsefulSpinRadiusM(composition.tier)),
      geometry: {
        kind: 'rotating',
        ...shape,
        spinRateRpm: spinRateRpm(radiusM),
        densityPerKm2,
        shieldingMassKg: mass.shieldingKg * hullCount,
        structuralMassKg: mass.structuralKg * hullCount,
        // An open-to-space megastructure runs on the fusion sun that lights it (see HABITAT_SUNLIT).
        ...(geometry.openToSpace === true ? {} : solarPower(powerW, distanceAU)),
        // What the cylinders' hulls can't shed goes out through the radiator ring round each one's waist.
        ...(RADIATOR_RING_TYPES.has(type) ? radiatorBelt(powerW, geometry.shieldedCoefficient * radiusM ** 2 * hullCount, distanceAU) : {}),
      },
    };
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
      const deckMassKg = dumbbellDeckMassKg(sphereRadiusM, sphereCount);
      // The tether swings everything it holds, decks included — see dumbbellClusterMassKg for why
      // those decks are charged at all, and why the tether is the only structure that carries them.
      const tetherMassKg = (shellMassKg + deckMassKg) * tetherMassRatio(tetherM, maxRadiusM);
      const clusterAreaM2 = 4 * Math.PI * sphereRadiusM ** 2 * sphereCount;
      // Floors, not weightless volume (see dumbbellFloorAreaM2). Density then comes from the same
      // curve the other spin types use, which is what makes a 200 m sphere an arcology at the
      // 30,000/km² clamp and a 40 km one a garden suburb.
      const floorAreaM2 = dumbbellFloorAreaM2(sphereRadiusM, sphereCount);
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

      return {
        type,
        population,
        habitableAreaM2: builtAreaM2,
        structuralMaterial: STRUCTURAL_MATERIAL[composition.spectralType],
        // Three things can bind, and which one is the interesting fact: the shells can run out of
        // skin to radiate through, the tether can eat the budget that would have bought more sphere,
        // or the host simply has no more mass.
        limitingFactor:
          byThermal < byFloor ? 'heatRejection' : tetherMassKg > shellMassKg ? 'tetherMass' : 'hostShieldingMass',
        geometry: {
          kind: 'dumbbell',
          sphereCount,
          sphereRadiusM,
          // The sphere's geometric capacity. Fewer are fitted out when heat rejection binds first —
          // habitableAreaM2 above is what was actually built.
          floorsPerSphere: Math.max(Math.round((2 * sphereRadiusM) / DUMBBELL_FLOOR_SPACING_M), 1),
          spinRadiusM: tetherM,
          spinRateRpm: spinRateRpm(tetherM),
          densityPerKm2,
          shieldingMassKg: shellMassKg,
          deckMassKg,
          tetherMassKg,
          ...solarPower(habitatPowerW(type, population, builtAreaM2), distanceAU),
        },
      };
    }

    // A Virga sphere is a Millennial Sphere scaled up and built of nanotube: identical physics, so it
    // shares the case. It is authored-only (SYNTHETIC_ONLY_TYPES), so this path is never how one comes
    // into being — it is here because the switch must be exhaustive, and because sizing one from a host
    // should give the right answer if anything ever asks.
    case 'virgaSphere':
    case 'millennialSphere': {
      const maxRadiusM = maxSpinRadiusM(composition.tier);
      const radiusM = millennialSphereRadiusM(composition.shieldingMassKg, maxRadiusM);
      const volumeM3 = (4 / 3) * Math.PI * radiusM ** 3;
      const shellAreaM2 = 4 * Math.PI * radiusM ** 2;
      const shieldingKg = shellAreaM2 * SHIELDING_KG_PER_M2;
      const wallKg = shellAreaM2 * pressureWallKgPerM2(radiusM, maxRadiusM);
      const airKg = millennialSphereAirMassKg(radiusM);
      const thermalLoad = zeroGThermalLoad(identity, shellAreaM2);
      const { population, limitedBy } = zeroGPopulation(volumeM3, shellAreaM2, distanceAU, thermalLoad);
      // Whichever of the three the host is really spending its mass on. Both r³ terms eventually
      // overtake the r² shielding, and which one gets there first is a fact about the material: a
      // fiber-tier sphere's air outweighs its wall 18×, a metal-tier one's (r_max 8× smaller, so a
      // wall 8× thicker) only ~2×. These are the zero-g echo of the rotating types'
      // structure-vs-shielding crossover.
      const massLimit: LimitingFactor =
        airKg > shieldingKg && airKg > wallKg
          ? 'atmosphereMass'
          : wallKg > shieldingKg
            ? 'pressureWall'
            : 'hostShieldingMass';

      return {
        type,
        population,
        structuralMaterial: STRUCTURAL_MATERIAL[composition.spectralType],
        limitingFactor: zeroGLimitingFactor(limitedBy, thermalLoad, massLimit),
        geometry: {
          kind: 'millennialSphere',
          radiusM,
          enclosedVolumeM3: volumeM3,
          thermalLoad,
          populationLimitedBy: limitedBy,
          shieldingMassKg: shieldingKg,
          pressureWallMassKg: wallKg,
          airMassKg: airKg,
          ...radiatorBelt(population * POWER_PER_RESIDENT_W, shellAreaM2, distanceAU),
          ...solarPower(habitatPowerW(type, population, undefined), distanceAU),
        },
      };
    }

    case 'modular': {
      // At least one, so sizing a host the gate would have turned away still describes a station. A
      // host at the gate's floor buys MODULAR_MIN_MODULES.
      const moduleCount = Math.max(1, modularModuleCount(composition.shieldingMassKg, maxSpinRadiusM(composition.tier)));
      const volumeM3 = moduleCount * moduleVolumeM3();
      const population = volumeM3 / MODULAR_VOLUME_PER_RESIDENT_M3;
      const powerW = population * POWER_PER_RESIDENT_W;
      const skinM2 = 2 * Math.PI * MODULE_RADIUS_M * MODULE_LENGTH_M + 2 * Math.PI * MODULE_RADIUS_M ** 2;
      return {
        type,
        population,
        structuralMaterial: STRUCTURAL_MATERIAL[composition.spectralType],
        limitingFactor: 'hostShieldingMass',
        geometry: {
          kind: 'modular',
          moduleCount,
          moduleRadiusM: MODULE_RADIUS_M,
          moduleLengthM: MODULE_LENGTH_M,
          pressurisedVolumeM3: volumeM3,
          shieldingMassKg: moduleCount * skinM2 * SHIELDING_KG_PER_M2,
          ...solarPower(powerW, distanceAU),
          // All its heat goes out through radiators held edge-on to the Sun, as a sphere's belt does.
          radiatorAreaM2: powerW / beltRadiatorFluxWPerM2(distanceAU),
        },
      };
    }

    case 'asteroidCaves': {
      const usableVolumeM3 = composition.volumeM3 * composition.macroporosity * CAVE_USABLE_VOID_FRACTION;
      const surfaceAreaM2 = Math.PI * (composition.diameterKm * 1000) ** 2;
      const thermalLoad = zeroGThermalLoad(identity, surfaceAreaM2);
      const { population, limitedBy } = zeroGPopulation(usableVolumeM3, surfaceAreaM2, distanceAU, thermalLoad);

      return {
        type,
        population,
        // A cave system's volume comes from the rubble pile's own void space, not from a mass budget.
        limitingFactor: zeroGLimitingFactor(limitedBy, thermalLoad, 'rubblePileVoidVolume'),
        geometry: {
          kind: 'caves',
          macroporosity: composition.macroporosity,
          cavernVolumeM3: usableVolumeM3,
          thermalLoad,
          populationLimitedBy: limitedBy,
          ...solarPower(habitatPowerW(type, population, undefined), distanceAU),
        },
      };
    }

    case 'tentedCraters':
    case 'tentedAsteroid': {
      const surfaceAreaM2 = Math.PI * (composition.diameterKm * 1000) ** 2;
      const enclosedFraction = type === 'tentedCraters' ? TENTED_CRATER_SURFACE_FRACTION : 1;
      const enclosedAreaM2 = surfaceAreaM2 * enclosedFraction;
      const densityPerKm2 = tentedPopulationDensity(identity, enclosedAreaM2 / 1e6);
      const population = (enclosedAreaM2 / 1e6) * densityPerKm2;

      return {
        type,
        population,
        habitableAreaM2: enclosedAreaM2,
        // Nothing structural or thermal binds a tent: it covers the ground there is, and that's that.
        limitingFactor: 'hostSurfaceArea',
        geometry: {
          kind: 'tented',
          enclosedFraction,
          densityPerKm2,
          surfaceGravityMS2: surfaceGravity(composition),
          ...solarPower(habitatPowerW(type, population, enclosedAreaM2), distanceAU),
        },
      };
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
      const population = (habitableAreaM2 / 1e6) * densityPerKm2;

      return {
        type,
        population,
        habitableAreaM2,
        structuralMaterial: terrariumMaterial(composition).name,
        limitingFactor: terrariumLimitingFactor(composition),
        geometry: {
          kind: 'terrarium',
          cavityRadiusM,
          cavityLengthM,
          cavityGravityMS2: gravity,
          spinRateRpm: spinRateRpm(cavityRadiusM, gravity),
          densityPerKm2,
          ...solarPower(habitatPowerW(type, population, habitableAreaM2), distanceAU),
        },
      };
    }

    case 'solarDatacenter':
    case 'beamedEnergyComplex': {
      const array = solarArrayMetrics(composition, distanceAU, perihelionAU, type);
      return {
        type,
        geometry: {
          kind: 'solarArray',
          panelAreaM2: array.panelAreaM2,
          panelTemperatureK: array.panelTemperatureK,
          electricalPowerW: array.electricalPowerW,
          radiatorAreaM2: array.radiatorAreaM2,
        },
      };
    }

    case 'miningComplex':
    case 'miningRemains': {
      const metalKg = composition.massKg * composition.metalFraction;
      const waterKg = composition.massKg * composition.waterFraction;
      const progress = type === 'miningRemains' ? 1 : 0.05 + random() * 0.9;
      return {
        type,
        geometry: {
          kind: 'mining',
          hostMassKg: composition.massKg,
          // Absent rather than zero for a host that yields none — presence is what shows the row.
          ...(metalKg > 0 ? { metalYieldKg: metalKg } : {}),
          ...(waterKg > 0 ? { waterYieldKg: waterKg } : {}),
          extractionFraction: progress,
        },
      };
    }

    case 'moonBrain': {
      // Surface-limited, so the radius follows from the mass available and the rest follows from the
      // radius. Authored-only in practice (no asteroid is a moon), but a real derivation rather than a
      // stub, for the same reason the Virga case above shares the sphere's.
      const radiusM = (((3 * composition.massKg) / (4 * Math.PI * COMPUTRONIUM_DENSITY_KG_M3)) ** (1 / 3));
      const surfaceAreaM2 = 4 * Math.PI * radiusM ** 2;
      const streams = moonBrainStreams(radiusM);
      const streamPowerW = streams.areaM2 * dropletSheetFluxWPerM2(MOON_BRAIN_STREAM_LAUNCH_K, MOON_BRAIN_STREAM_CATCH_K);
      return {
        type,
        limitingFactor: 'heatRejection',
        geometry: {
          kind: 'computronium',
          radiusM,
          surfaceAreaM2,
          operatingTemperatureK: COMPUTRONIUM_TEMPERATURE_K,
          streamCount: streams.count,
          streamAreaM2: streams.areaM2,
          streamLaunchTemperatureK: MOON_BRAIN_STREAM_LAUNCH_K,
          streamCatchTemperatureK: MOON_BRAIN_STREAM_CATCH_K,
          streamPowerW,
          powerW: surfaceAreaM2 * computroniumFluxWPerM2(COMPUTRONIUM_TEMPERATURE_K) + streamPowerW,
          massKg: (4 / 3) * Math.PI * radiusM ** 3 * COMPUTRONIUM_DENSITY_KG_M3,
        },
      };
    }

    case 'dysonStatite': {
      // A given mass of foil makes a sail of exactly one area, since the hover condition fixes the
      // ratio — so for once the host's mass picks the *area* rather than a radius. Authored-only in
      // practice (SYNTHETIC_ONLY_TYPES), but a real derivation rather than a stub.
      const sailAreaM2 = composition.massKg / STATITE_AREAL_DENSITY_KG_PER_M2;
      return {
        type,
        geometry: {
          kind: 'statite',
          sailAreaM2,
          massKg: sailAreaM2 * STATITE_AREAL_DENSITY_KG_PER_M2,
          interceptedPowerW: sailAreaM2 * solarFluxWPerM2(distanceAU),
          referenceDistanceAU: distanceAU,
        },
      };
    }

    case 'undeveloped':
      return { type, geometry: { kind: 'undeveloped' } };
  }
}

/**
 * Which cost is really bounding this habitat: the host's mass ran out, or the hull hit the radius
 * past which structure outweighs the shielding it carries (`maxUsefulSpinRadiusM`) and the rest of
 * the rock goes unused. Exact equality rather than a tolerance — `rotatingSpinRadiusM` returns the
 * ceiling constant itself in that case rather than bisecting toward it.
 */
function rotatingLimitingFactor(spinRadiusM: number, ceilingM: number): LimitingFactor {
  return spinRadiusM >= ceilingM ? 'structuralStrength' : 'hostShieldingMass';
}

/**
 * The binding constraint on a zero-g habitat's population: heat rejection through its skin, or
 * simply how much sealed volume there is to fill at the 1,000 m³/resident allowance. Volume grows
 * as R³ and radiating area only as R², so the crossover comes early and anything impressive is
 * on the thermal side of it. `volumeLimit` names whatever set the volume for this type, since
 * "volume" on its own says nothing about what capped it.
 */
function zeroGLimitingFactor(limitedBy: ZeroGLimit, thermalLoad: number, volumeLimit: LimitingFactor): LimitingFactor {
  if (limitedBy !== 'thermal') return volumeLimit;
  // Running at its skin's limit is a constraint; sitting well under it is a decision about how much
  // room each resident gets, and calling that "heat rejection" would name the wrong thing entirely.
  return thermalLoad >= NEAR_THERMAL_CEILING ? 'heatRejection' : 'roomPerResident';
}

/** How close to the unaided ceiling still counts as being limited by it rather than by choice. */
export const NEAR_THERMAL_CEILING = 0.85;

/**
 * A terrarium is excavated out of the host, so its *size* is always just the host's — what varies
 * is how hard the raw rock can be spun, and therefore the gravity inside. This names whichever of
 * `terrariumGravity`'s three ceilings won: the rock on large hosts, the 2 rpm comfort limit on the
 * smallest ones, and on everything between, nothing at all — a full 1 g, with spin to spare.
 */
function terrariumLimitingFactor(composition: AsteroidComposition): LimitingFactor {
  const { material, comfort } = terrariumGravityLimits(composition);
  if (G0 <= material && G0 <= comfort) return 'hostDiameterFullG';
  return material <= comfort ? 'rawRockStrength' : 'spinComfort';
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
/**
 * The compute radiator's temperature — set by the electronics, which run at conventional
 * temperatures, so their coolant goes straight out to the radiator with no heat pump between. A pump
 * would let the radiator run hotter and smaller, but never pays: its work comes from more panel, and
 * comes back as more heat. Lifting 320 K coolant to 400 K takes ~50% more power at half the Carnot
 * efficiency, and costs ~25% more total area per watt of compute at 1 AU, ~45% in the belt.
 * Electronics that themselves run at 400 K would be cheaper still, but would need hardware this
 * model doesn't assume. See notes/sizing.md.
 */
const RADIATOR_TEMPERATURE_K = 330;
const RADIATOR_EMISSIVITY = 0.9;
/** Residual solar load on an edge-on radiator spine, as a fraction of the incident flux. */
const RADIATOR_ABSORPTANCE = 0.05;
/** Areal density of array and radiator sheet alike, kg/m², including support structure. */
const ARRAY_KG_PER_M2 = 5;
/** Fraction of the host converted into array, panels and radiator together — mass never binds for this type (a 1 km asteroid is absurd overkill), so the array's size is a construction-practicality assumption rather than a physical limit. */
const ARRAY_MASS_FRACTION_OF_HOST = 0.01;
/**
 * Flux the panel can accept before exceeding its own maximum operating temperature. Both sides of
 * the array's thermal balance scale with panel area, so this cannot be bought off with more area,
 * better geometry, or a bigger radiator — which is what makes it a hard floor rather than a
 * preference, and why power per m² saturates instead of rising as you approach the Sun.
 */
export const PANEL_MAX_TEMPERATURE_K = 375;

function solarArrayMetrics(
  composition: AsteroidComposition,
  distanceAU: number,
  perihelionAU: number,
  type: 'solarDatacenter' | 'beamedEnergyComplex',
) {
  const incidentW = SOLAR_CONSTANT_W_M2 / distanceAU ** 2;
  const saturationW = (2 * PANEL_EMISSIVITY * STEFAN_BOLTZMANN * PANEL_MAX_TEMPERATURE_K ** 4) / (PANEL_ABSORPTANCE - PANEL_EFFICIENCY);
  const effectiveW = Math.min(incidentW, saturationW);

  // A thin sheet radiates from both faces, and it only has to shed the electrical fraction — the
  // rest of what the array absorbs never reaches the computers. Hence a genuinely slender spine.
  const perihelionIncidentW = Math.min(SOLAR_CONSTANT_W_M2 / perihelionAU ** 2, saturationW);
  const radiatorBudgetW = 2 * RADIATOR_EMISSIVITY * STEFAN_BOLTZMANN * RADIATOR_TEMPERATURE_K ** 4 - RADIATOR_ABSORPTANCE * incidentW;
  // A beamed-energy complex exports most of its power as a coherent beam aimed elsewhere, so only
  // conversion inefficiency stays home as local heat — its spine reads visibly thinner.
  const retainedFraction = type === 'solarDatacenter' ? 1 : 0.15;
  const radiatorPerPanel = (PANEL_EFFICIENCY * effectiveW * retainedFraction) / Math.max(radiatorBudgetW, 1);

  // The radiator comes out of the same budget as the panels, at the same areal density, so the panels
  // get what's left once each m² of them has its radiator paid for.
  const panelAreaM2 = (composition.massKg * ARRAY_MASS_FRACTION_OF_HOST) / (ARRAY_KG_PER_M2 * (1 + radiatorPerPanel));
  const radiatorAreaM2 = panelAreaM2 * radiatorPerPanel;
  const electricalPowerW = panelAreaM2 * effectiveW * PANEL_EFFICIENCY;

  const panelTemperatureK = (((PANEL_ABSORPTANCE - PANEL_EFFICIENCY) * perihelionIncidentW) / (2 * PANEL_EMISSIVITY * STEFAN_BOLTZMANN)) ** 0.25;
  return { panelAreaM2, electricalPowerW, radiatorAreaM2, panelTemperatureK };
}

/** Whether this type houses anyone — drives whether the inspector shows a population row at all. */
export function isInhabited(type: HabitatType): boolean {
  return type !== 'undeveloped' && HABITAT_VOCATION[type] === 'habitat';
}

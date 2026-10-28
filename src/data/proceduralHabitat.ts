import type { AsteroidComposition } from './asteroidComposition';
import { asteroidComposition, G0, maxSpinRadiusM, maxUsefulSpinRadiusM } from './asteroidComposition';
import {
  CAVE_MIN_MACROPOROSITY,
  comfortSpinRadiusM,
  HABITAT_FAMILY,
  HABITAT_SUNLIT,
  HABITAT_VOCATION,
  isRotatingGeometryType,
  MILLENNIAL_MIN_RADIUS_M,
  ROTATING_GEOMETRY,
  SYNTHETIC_ONLY_TYPES,
  type HabitatFamily,
  type HabitatType,
  type HabitatVocation,
} from './habitatCatalog';
import type { HabitatDesign } from './habitatDesign';
import { deckPlanFor, dumbbellClusterMassKg, habitatDesign, hullCountFor, massBudgetSpinRadiusM, millennialSphereMassKg, rotatingFitsAtRadiusM, terrariumGravity } from './habitatSizing';
import type { MinorPlanetCategory } from './minorPlanetClassification';
import { seededRandom, weightedChoice } from './proceduralSeed';
import type { SimplifiedSpectralType } from './proceduralSpectralType';

/**
 * Decides which habitat type an asteroid became — notes/distribution.md, implemented in the four
 * steps that document lays out:
 *
 *   0. Development roll  — is this object touched at all? (orbit-driven; almost always yes)
 *   1. Hard gates        — which types are physically possible here? (size- and composition-driven)
 *   2. Vocation          — habitat, industry, or mining? (composition- and region-driven)
 *   3. Family, then type — for habitats, rotating vs. zero-g first, then the specific geometry.
 *
 * Keeping those as four separate steps rather than one flat weight table over ~19 types is what
 * makes the distribution hold its shape: a single table has no way to keep "half of habitats
 * rotate" fixed while the gates move the eligible set around underneath it.
 *
 * Deterministic and stored nowhere, exactly like `generateSpectralType`: the same object always
 * resolves to the same habitat, so nothing needs persisting for ~1.5M objects.
 */

export interface HabitatAssignment {
  type: HabitatType;
  /** What this habitat is, in numbers — the same record a hand-authored body supplies directly. See habitatDesign.ts. */
  design: HabitatDesign;
  /** Undefined for a hand-authored synthetic body (see CelestialObject.authoredHabitat) — there's no asteroid to derive a composition from. Always set for a real, procedurally-generated assignment (this function's own return value). */
  composition?: AsteroidComposition;
}

// ---------------------------------------------------------------------------
// Layer 0: developed at all?
// ---------------------------------------------------------------------------

/** Mean orbital speed of a circular orbit at 1 AU, km/s — the scale factor in every term below. */
const EARTH_ORBITAL_SPEED_KM_S = 29.78;

/**
 * Crude Δv proxy for reaching an object, km/s: a Hohmann departure and arrival, plus penalties for
 * plane change and eccentricity rendezvous. Approximate by design — what matters is the *ordering*
 * it produces (inclination dominating inside the belt, and the whole measure saturating past
 * Jupiter), not a trajectory-grade number.
 */
export function transferDeltaVKmS(a: number, e: number, iDeg: number): number {
  const targetSpeed = EARTH_ORBITAL_SPEED_KM_S / Math.sqrt(a);
  const departure = EARTH_ORBITAL_SPEED_KM_S * (Math.sqrt((2 * a) / (1 + a)) - 1);
  const arrival = Math.abs(targetSpeed - EARTH_ORBITAL_SPEED_KM_S * Math.sqrt(2 / (a * (1 + a))));
  const planeChange = 2 * targetSpeed * Math.sin((iDeg * Math.PI) / 180 / 2);
  const eccentricity = 0.5 * targetSpeed * e;
  return departure + Math.hypot(arrival, planeChange) + eccentricity;
}

/** Hohmann transfer time from 1 AU, years — `0.5 · ((1 + a)/2)^1.5`. Explodes as `a^1.5`, which is what discriminates the outer system once Δv has stopped doing so. */
export function hohmannTransitYears(a: number): number {
  return 0.5 * ((1 + a) / 2) ** 1.5;
}

/**
 * How many km/s of Δv this civilisation would trade for one year saved in transit. Fixed at 0.25
 * by notes/distribution.md: a mature, fusion-propelled society finds a decades-long transfer a
 * real cost but not a wall, so 53 years out to the Kuiper belt prices in at ~13 km/s — about one
 * extra main-belt trip. It alone controls how sharply `undeveloped` ramps outward.
 */
const TRANSIT_TIME_WEIGHT_KM_S_PER_YEAR = 0.25;

export function accessibilityCost(a: number, e: number, iDeg: number): number {
  return transferDeltaVKmS(a, e, iDeg) + TRANSIT_TIME_WEIGHT_KM_S_PER_YEAR * hohmannTransitYears(a);
}

/**
 * Fraction of objects at a given accessibility cost that were never touched at all. This is a
 * far-future setting — the solar system at the point where it is nearly fully inhabited — so this
 * is the residue, not the rule: near-zero across the inner system, and only dominant out past
 * Neptune. Anchors are notes/distribution.md's per-category checkpoints re-expressed against the
 * continuous cost, interpolated rather than stepped so no seam appears at a category boundary.
 */
const UNDEVELOPED_ANCHORS: [cost: number, fraction: number][] = [
  [3.1, 0.0], // accessible NEO
  [11.0, 0.01], // inner belt
  [14.7, 0.025], // outer belt
  [16.1, 0.05], // Trojan
  [19.4, 0.075], // Centaur
  [28.9, 0.2], // KBO
  [40.0, 0.33], // SDO
  [60.0, 0.4], // the far scattered disc
];

export function undevelopedFraction(cost: number): number {
  if (cost <= UNDEVELOPED_ANCHORS[0][0]) return UNDEVELOPED_ANCHORS[0][1];
  for (let i = 1; i < UNDEVELOPED_ANCHORS.length; i++) {
    if (cost <= UNDEVELOPED_ANCHORS[i][0]) {
      const [prevCost, prevFraction] = UNDEVELOPED_ANCHORS[i - 1];
      const [currCost, currFraction] = UNDEVELOPED_ANCHORS[i];
      const t = (cost - prevCost) / (currCost - prevCost);
      return prevFraction + (currFraction - prevFraction) * t;
    }
  }
  return UNDEVELOPED_ANCHORS[UNDEVELOPED_ANCHORS.length - 1][1];
}

// ---------------------------------------------------------------------------
// Layer 1: hard gates
// ---------------------------------------------------------------------------

/**
 * Above this diameter a body is either Tented Craters or Tented Asteroid — notes/types.md's
 * standing rule, representing the impracticality of converting something that large into anything
 * else. It's also physically consistent: these bodies are self-compacted (so there are no caverns
 * to seal) and far too massive to spin.
 */
const TENTED_ONLY_DIAMETER_KM = 100;
/** Below this, a body has enough surplus mass and too little of everything else to be worth a purpose-built habitat — notes/distribution.md's size-regime table puts tented types, caves and mining here. Also the ceiling for every purpose-built type, which is why it is a single number. */
const TENTED_MIN_DIAMETER_KM = 20;
/**
 * Tented *Asteroid* alone goes much smaller — down to the same floor as Asteroid Caves, because it
 * is the same idea turned inside out. Caves seal the voids inside a rubble pile; a tent seals the
 * outside of one. Neither needs spin, a mass budget, or anything but a body to work with, so there
 * was never a reason for one to start at 0.2 km and the other at 20.
 *
 * Tented Craters keeps the 20 km floor: it roofs *individual craters*, and a body has to be big
 * enough to have a crater field worth picking from rather than being one crater's worth of rubble.
 */
/** Rubble-pile regime bounds for Asteroid Caves: outside this range the body is monolithic (too small to reaccumulate) or self-compacted (large enough for gravity to close the voids). */
const CAVE_DIAMETER_RANGE_KM: [number, number] = [0.2, TENTED_ONLY_DIAMETER_KM];
const TENTED_ASTEROID_MIN_DIAMETER_KM = CAVE_DIAMETER_RANGE_KM[0];
/** Industrial types are unglamorous infrastructure, not competition for prime real estate — notes/types.md caps both at 1 km. */
const INDUSTRIAL_MAX_DIAMETER_KM = 1;
/** Perihelion inside which a solar array exceeds its own maximum operating temperature no matter how it's built — the one genuinely hard orbital gate in the model. */
const ARRAY_MIN_PERIHELION_AU = 0.64;
/** Spectral types dry enough to reduce to high-purity silicon: hydrated clays are poor feedstock, so C/B's comparable silicate content doesn't substitute. */
const DRY_SILICATE_TYPES: SimplifiedSpectralType[] = ['S', 'Q', 'V'];
/**
 * Smallest sphere worth building, m, and so — as its mass — the floor below which no habitat of any
 * kind is possible. A Dumbbell's spheres start here. A Millennial Sphere used to as well, but now
 * starts at MILLENNIAL_MIN_RADIUS_M, and the hosts between that and this build a **modular station**
 * instead, gated on this same mass, so the habitat floor sits exactly where it always has (it buys a
 * station MODULAR_MIN_MODULES modules).
 *
 * That floor used to be 25 m (a ~45 m host), matching the "~50 m floor" in notes/distribution.md's
 * size-regime table. That figure is a leftover from the scarcity framing the notes were originally
 * written under: once nearly every object is developed, there's no reason a 20 m rock sitting in
 * settled space is left as bare rubble when it could carry a shielded outpost. The floor matters
 * more than it looks, because below it the habitat vocation is empty and a non-silicate object has
 * nowhere to go but mining — which is what made mining so dominant among the (very small) NEOs.
 */
const MIN_SPHERE_RADIUS_M = 10;

interface GateContext {
  identity: string;
  composition: AsteroidComposition;
  category: MinorPlanetCategory;
  semiMajorAxisAU: number;
  perihelionAU: number;
}

/**
 * Whether a type is physically possible on this host at all. Gates run before any weighting so
 * that an impossible combination falls out with nothing eligible rather than being talked into
 * existence by a weight table — a 100 m metallic Centaur should not become a Stanford torus
 * because the weights happened to favour one.
 */
function isEligible(type: HabitatType, context: GateContext): boolean {
  const { composition, category, perihelionAU } = context;
  const diameterKm = composition.diameterKm;

  // The >100 km rule overrides everything else, mining included: notes/types.md puts every body
  // this large into one of the two tented types, and "completely mined out, reduced to a cloud of
  // rubble" is even less plausible at 200 km than converting one into a habitat would be.
  if (diameterKm > TENTED_ONLY_DIAMETER_KM) {
    return type === 'tentedCraters' || type === 'tentedAsteroid';
  }

  // Before anything else: the megastructures are hand-authored only, and no host can be talked into
  // one. This has to be a gate rather than a zero weight, because BASE_TYPE_WEIGHT is read as
  // `[type] ?? 1` — simply leaving them out of that table would make them weight *one*, i.e. among
  // the commonest habitats in the belt. See SYNTHETIC_ONLY_TYPES.
  if (SYNTHETIC_ONLY_TYPES.has(type)) return false;

  if (isRotatingGeometryType(type)) {
    if (diameterKm >= TENTED_MIN_DIAMETER_KM) return false;
    // The spin-comfort floor, expressed the way it actually binds: this geometry's shielding
    // budget on this host has to reach the 224 m radius that 1 g at 2 rpm requires. Equivalent to
    // notes/distribution.md's per-type minimum host diameters, but derived rather than tabulated,
    // so it tracks the host's real density and porosity instead of one representative value.
    const hullCount = hullCountFor(type, seededRandom(context.identity, 'habitatSizing'));
    // Asked as "can this host pay for a 224 m hull?" rather than by solving for the radius and
    // comparing: required mass is monotonic in the radius, so the two are equivalent, and this
    // way the gate stays one evaluation rather than a bisection — it runs for every rotating
    // type on all ~1.5M objects.
    //
    // The deck plan is re-derived here rather than threaded in because the gate runs before anything
    // is sized. It reads its own stream ('habitatLevels'), so this costs the sizing pass nothing and
    // cannot desync from it — and the plan's *ceiling* genuinely moves the answer, since even a
    // single 224 m floor carries the air standing under it.
    return rotatingFitsAtRadiusM(
      type,
      composition,
      hullCount,
      comfortSpinRadiusM(G0),
      deckPlanFor(context.identity, type),
    );
  }

  switch (type) {
    case 'dumbbell': {
      if (diameterKm >= TENTED_MIN_DIAMETER_KM) return false;
      // Its spin radius is the tether, not a habitat dimension, so the 224 m floor costs it
      // nothing — it only needs enough mass for spheres worth living in, plus the tether to swing
      // them. That's why it dominates the small end where every other rotating design is gated out
      // entirely: at this size the tether is a rounding error against its own payload.
      return (
        dumbbellClusterMassKg(MIN_SPHERE_RADIUS_M, 2, maxSpinRadiusM(composition.tier)) <=
        composition.shieldingMassKg
      );
    }
    case 'millennialSphere': {
      if (diameterKm >= TENTED_MIN_DIAMETER_KM) return false;
      // Shielding, pressure wall and air, so the gate agrees with the sizing.
      return affordsMillennialSphere(composition);
    }
    case 'modular':
      // Exactly the hosts too small for a Millennial Sphere: the two never compete, so a station is
      // never picked over a sphere the rock could have paid for — and the weight table, which isn't
      // given a 'modular' entry (see BASE_TYPE_WEIGHT), never has to decide between them.
      //
      // Its floor is the old 10 m sphere's mass rather than a module count, so every host that could
      // carry a habitat before still can, and nothing but the spheres it replaces changes type.
      return (
        !affordsMillennialSphere(composition) &&
        millennialSphereMassKg(MIN_SPHERE_RADIUS_M, maxSpinRadiusM(composition.tier)) <= composition.shieldingMassKg
      );
    case 'asteroidCaves':
      return (
        diameterKm >= CAVE_DIAMETER_RANGE_KM[0] &&
        diameterKm <= CAVE_DIAMETER_RANGE_KM[1] &&
        composition.macroporosity >= CAVE_MIN_MACROPOROSITY
      );
    case 'tentedCraters':
      return diameterKm >= TENTED_MIN_DIAMETER_KM;
    case 'tentedAsteroid':
      return diameterKm >= TENTED_ASTEROID_MIN_DIAMETER_KM;
    case 'robinsonTerrarium': {
      // Needs solid rock, which the porosity model makes rare, *and* a narrow size band where the
      // spin is neither uncomfortably fast nor so slow the cavity has no useful gravity left. The
      // two conditions together are what make this genuinely uncommon without a rarity dial.
      if (!composition.isMonolithic) return false;
      const gravity = terrariumGravity(composition);
      const comfortCapped = gravity >= (composition.diameterKm * 1000) / 4 / comfortSpinRadiusM(1) - 1e-9;
      return gravity >= 0.1 * G0 && !comfortCapped;
    }
    case 'solarDatacenter':
      return (
        diameterKm <= INDUSTRIAL_MAX_DIAMETER_KM &&
        perihelionAU >= ARRAY_MIN_PERIHELION_AU &&
        DRY_SILICATE_TYPES.includes(composition.spectralType) &&
        (category === 'neo' || category === 'mbo')
      );
    case 'beamedEnergyComplex':
      return (
        diameterKm <= INDUSTRIAL_MAX_DIAMETER_KM &&
        perihelionAU >= ARRAY_MIN_PERIHELION_AU &&
        DRY_SILICATE_TYPES.includes(composition.spectralType) &&
        (category === 'neo' || category === 'mbo')
      );
    case 'miningComplex':
    case 'miningRemains':
      return true;
    default:
      return false;
  }
}

/** Whether this host can pay for a Millennial Sphere of at least MILLENNIAL_MIN_RADIUS_M. */
function affordsMillennialSphere(composition: AsteroidComposition): boolean {
  return millennialSphereMassKg(MILLENNIAL_MIN_RADIUS_M, maxSpinRadiusM(composition.tier)) <= composition.shieldingMassKg;
}

// ---------------------------------------------------------------------------
// Layer 2: vocation
// ---------------------------------------------------------------------------

/**
 * What each composition is *for*, from notes/distribution.md's spectral weight table. The split is
 * three industrial families: volatile/carbon-rich types are the only ones that can close a
 * life-support loop locally, dry silicates make the best solar cells and the worst farms, and
 * metal is a trap for habitats (its structural ceiling is ~8× under fiber's) but the prize for
 * mining.
 */
const VOCATION_WEIGHTS: Record<SimplifiedSpectralType, Record<HabitatVocation, number>> = {
  C: { habitat: 1.0, industrial: 0.05, mining: 0.3 },
  B: { habitat: 1.0, industrial: 0.05, mining: 0.3 },
  K: { habitat: 0.9, industrial: 0.3, mining: 0.35 },
  P: { habitat: 0.8, industrial: 0.05, mining: 0.35 },
  T: { habitat: 0.8, industrial: 0.05, mining: 0.35 },
  D: { habitat: 0.7, industrial: 0.02, mining: 0.35 },
  S: { habitat: 0.35, industrial: 1.0, mining: 0.4 },
  Q: { habitat: 0.35, industrial: 1.0, mining: 0.5 },
  V: { habitat: 0.3, industrial: 0.9, mining: 0.2 },
  X: { habitat: 0.25, industrial: 0.3, mining: 0.8 },
  M: { habitat: 0.15, industrial: 0.05, mining: 1.0 },
};

/**
 * Siting weight for the industrial types by perihelion. Compute-per-mass peaks right at the
 * 0.64 AU panel floor and sits on a broad plateau inside it, but falls away steeply outward —
 * 13× worse at the main belt — so an NEO parked near the floor is the deliberate-looking address
 * this infrastructure wants, and an MBO datacenter is a thin tail rather than the norm.
 */
function industrialSitingWeight(perihelionAU: number): number {
  if (perihelionAU < 0.9) return 1.0;
  if (perihelionAU < 1.3) return 0.6;
  // ~13× worse than the optimum, per sizing.md's compute-per-mass table — so a belt-sited array
  // is something built for local reasons rather than because anyone chose the location, and the
  // weight is set to keep it a thin scatter rather than a second population centre.
  if (perihelionAU < 4) return 0.05;
  return 0;
}

/**
 * Global damping on how much of the population is being actively worked at any one moment.
 *
 * The spectral weights below describe how *attractive* a body is as a mining target, which is not
 * the same question as how many objects are in that state right now: mining is a phase an object
 * passes through, not a permanent vocation, and a mature civilisation has already worked through
 * most of what it wanted. Without this the weights read as "40% of the belt is a quarry", which
 * both overstates the industry and makes the map repetitive to explore.
 */
const MINING_PRESSURE = 0.18;

/** Mining demand falls off with distance — but never to zero for the volatile-rich types, since water is the outer system's most valuable export and keeps C/P/D worth working out past Jupiter where metal wouldn't repay the transit. */
function miningDemand(semiMajorAxisAU: number, composition: AsteroidComposition): number {
  const distanceFalloff = semiMajorAxisAU < 4 ? 1 : semiMajorAxisAU < 6 ? 0.8 : semiMajorAxisAU < 30 ? 0.6 : 0.45;
  const volatileBonus = composition.waterFraction > 0 && semiMajorAxisAU > 4 ? 1.4 : 1;
  return MINING_PRESSURE * distanceFalloff * volatileBonus;
}

// ---------------------------------------------------------------------------
// Layer 3: family, then type
// ---------------------------------------------------------------------------

/**
 * Design-plausibility taper for sunlit geometries with distance. Not a mass gate — mirror mass
 * never binds (0.008% of the budget at 5.2 AU) — but past ~4 AU a mirror 10–30× the habitat's own
 * area becomes the dominant structure, needing active shape control while tracking the Sun past a
 * rotating hull. So windowed designs give way to artificially lit ones running on fusion or on
 * power beamed from the inner system.
 */
function sunlightWeight(type: HabitatType, semiMajorAxisAU: number): number {
  if (!HABITAT_SUNLIT[type]) return 1;
  if (semiMajorAxisAU <= 3) return 1;
  if (semiMajorAxisAU <= 5) return 1 - 0.6 * ((semiMajorAxisAU - 3) / 2);
  if (semiMajorAxisAU <= 10) return 0.4 - 0.35 * ((semiMajorAxisAU - 5) / 5);
  return 0.05;
}

/**
 * Prefers geometries whose crossover diameter still exceeds this host's — below the crossover the
 * habitat is still growing with its rock, above it the habitat plateaus at `maxUsefulSpinRadiusM`
 * and the rest of the rock is wasted. Since crossover diameter differs per geometry, the type
 * distribution climbs that ladder as hosts get bigger, which puts the largest and most elaborate
 * structures on the largest asteroids without that being hardcoded anywhere.
 *
 * The ceiling is half what it used to be, now that a hull is charged for the structure holding up
 * its shielding: every geometry's crossover diameter drops by 2^(3/2) with it.
 */
function crossoverFit(type: HabitatType, composition: AsteroidComposition): number {
  if (!isRotatingGeometryType(type)) return 1;
  const hullCount = ROTATING_GEOMETRY[type].alwaysPaired ? 2 : 1;
  const massRadiusM = massBudgetSpinRadiusM(composition.shieldingMassKg, ROTATING_GEOMETRY[type].shieldedCoefficient, hullCount);
  const ceilingM = maxUsefulSpinRadiusM(composition.tier);
  if (massRadiusM <= ceilingM) return 1;
  return Math.max(0.15, ceilingM / massRadiusM);
}

/**
 * Base preference within a family, before any of the modifiers above. Within the rotating family
 * this is population-per-tonne of shielding (notes/distribution.md's efficiency ranking) — still
 * the right prior for choosing *between* spin geometries, where the comparison is uncontested.
 * It deliberately no longer decides rotating-vs-zero-g; the family roll does that.
 */
/**
 * How attractive a tent is on a body of this size. Full weight from TENTED_MIN_DIAMETER_KM up,
 * falling off linearly below it.
 *
 * Tented Asteroid now reaches down to 0.2 km hosts (see TENTED_ASTEROID_MIN_DIAMETER_KM), which is
 * right — it is Asteroid Caves inside out and needs no more than a body to work with. But on a
 * small body it is a *poor* use of one. A tent gets you the body's surface, `πD²`, while a sphere
 * or a cave system gets you what its mass can build, which grows as `D³`: a Millennial Sphere on
 * the same 1 km rock has 26× the room. Above 20 km that comparison stops mattering, because the
 * body is too big to spin and too compacted to hollow out, and a tent is the only thing left.
 *
 * Without this the type took a flat ~10% of *every* size band, which is availability turning into
 * dominance — it displaced a fifth of the Millennial Spheres and a third of the Asteroid Caves.
 */
function tentedAsteroidSizeFit(type: HabitatType, diameterKm: number): number {
  if (type !== 'tentedAsteroid') return 1;
  return Math.min(diameterKm / TENTED_MIN_DIAMETER_KM, 1);
}

/**
 * 'modular' has no entry, and must not be given one: `regionallyFavouredTypes` picks its favourites by
 * index into this table's keys, so adding a key reshuffles every region's favoured types across the
 * whole catalogue. It doesn't need one either — no other zero-g type is eligible on a host that small
 * (see its gate), so its weight is never compared with anything, and `?? 1` serves.
 */
const BASE_TYPE_WEIGHT: Partial<Record<HabitatType, number>> = {
  stanfordTorus: 1.0,
  bernalSphere: 1.0,
  diskworld: 0.5,
  kalpana: 0.6,
  hempsell: 0.6,
  // 1.9 = the old classic's 0.7 plus the 0.6 each that the end-windows and ceiling subtypes carried
  // before they were folded into it, so the O'Neill *family* keeps the share it always had — it is
  // now spent on one geometry instead of spread across three.
  oneillClassic: 1.9,
  dumbbell: 0.8,
  robinsonTerrarium: 0.5,
  millennialSphere: 1.0,
  asteroidCaves: 0.9,
  tentedCraters: 1.0,
  tentedAsteroid: 0.5,
  solarDatacenter: 1.0,
  beamedEnergyComplex: 1.0,
  miningComplex: 0.25,
  miningRemains: 0.75,
};

/**
 * Skews a whole orbital neighbourhood toward one or two types. Independent per-object draws
 * produce salt-and-pepper randomness — every neighbourhood looking like the global average, which
 * reads as noise rather than as a civilisation — but real settlement clusters: colonies found
 * colonies, industry follows industry, and asteroid families share both composition and
 * accessibility. Seeded from a coarse `a`/`i` bucket rather than the object's own identity, so
 * neighbours share a flavour while each stays individually deterministic and nothing is stored.
 */
function regionallyFavouredTypes(semiMajorAxisAU: number, iDeg: number): Set<HabitatType> {
  const bucket = `${Math.floor(semiMajorAxisAU / 0.1)}:${Math.floor(iDeg / 5)}`;
  const random = seededRandom(bucket, 'region');
  const types = Object.keys(BASE_TYPE_WEIGHT) as HabitatType[];
  // Two favoured types per region — enough to give a neighbourhood a recognisable character
  // without collapsing it into a monoculture.
  return new Set([types[Math.floor(random() * types.length)], types[Math.floor(random() * types.length)]]);
}

/** How strongly a region's favoured types are preferred over the rest. Too low and the map is salt-and-pepper again; too high and every neighbourhood becomes a monoculture. */
const REGION_BIAS_STRENGTH = 2.5;

const ALL_TYPES = Object.keys(HABITAT_VOCATION) as Exclude<HabitatType, 'undeveloped'>[];

/**
 * Picks the habitat type alone, skipping the sizing math entirely.
 *
 * Split out from `generateHabitat` because the two callers want very different things: the
 * inspector resolves one object and needs every dimension and population figure, while the
 * build-time precompute (data-pipeline/build-habitat-types.ts) resolves 1.56M objects and needs
 * only the type. Computing metrics for all of them is the overwhelming majority of that pass's
 * cost, and all of it wasted.
 */
export function generateHabitatType(
  identity: string,
  spectralType: SimplifiedSpectralType,
  diameterKm: number,
  semiMajorAxisAU: number,
  eccentricity: number,
  inclinationDeg: number,
  category: MinorPlanetCategory,
): HabitatType {
  return selectHabitatType(
    identity,
    asteroidComposition(identity, spectralType, diameterKm),
    spectralType,
    semiMajorAxisAU,
    eccentricity,
    inclinationDeg,
    category,
  );
}

/**
 * Resolves one asteroid to a habitat type and its sized parameters. `identity` should be the
 * object's stable designation (never a buffer index — see proceduralSeed.ts), so the same
 * real-world object always yields the same habitat across dataset rebuilds.
 */
export function generateHabitat(
  identity: string,
  spectralType: SimplifiedSpectralType,
  diameterKm: number,
  semiMajorAxisAU: number,
  eccentricity: number,
  inclinationDeg: number,
  category: MinorPlanetCategory,
): HabitatAssignment {
  const composition = asteroidComposition(identity, spectralType, diameterKm);
  const type = selectHabitatType(
    identity,
    composition,
    spectralType,
    semiMajorAxisAU,
    eccentricity,
    inclinationDeg,
    category,
  );
  return {
    type,
    design: habitatDesign(identity, type, composition, semiMajorAxisAU, semiMajorAxisAU * (1 - eccentricity)),
    composition,
  };
}

/** The four-layer decision itself, shared by both entry points above. */
function selectHabitatType(
  identity: string,
  composition: AsteroidComposition,
  spectralType: SimplifiedSpectralType,
  semiMajorAxisAU: number,
  eccentricity: number,
  inclinationDeg: number,
  category: MinorPlanetCategory,
): HabitatType {
  const perihelionAU = semiMajorAxisAU * (1 - eccentricity);
  const random = seededRandom(identity, 'habitatType');

  // Layer 0 — the exception, not the rule.
  const cost = accessibilityCost(semiMajorAxisAU, eccentricity, inclinationDeg);
  if (random() < undevelopedFraction(cost)) return 'undeveloped';

  // Layer 1 — hard gates.
  const context: GateContext = { identity, composition, category, semiMajorAxisAU, perihelionAU };
  const eligible = ALL_TYPES.filter((type) => isEligible(type, context));
  if (eligible.length === 0) {
    // A sub-floor fragment. Inside the belt there's no reason such a thing was *never touched* in
    // a fully-worked inner system — it reads far better as the dregs of an operation than as
    // pristine rock a hundred million people flew past.
    return semiMajorAxisAU < 5 ? 'miningRemains' : 'undeveloped';
  }

  // Layer 2 — vocation.
  const vocationWeights = VOCATION_WEIGHTS[spectralType];
  const available = new Set(eligible.map((type) => HABITAT_VOCATION[type]));
  const weights: Record<HabitatVocation, number> = {
    habitat: available.has('habitat') ? vocationWeights.habitat : 0,
    industrial: available.has('industrial') ? vocationWeights.industrial * industrialSitingWeight(perihelionAU) : 0,
    mining: available.has('mining') ? vocationWeights.mining * miningDemand(semiMajorAxisAU, composition) : 0,
  };
  const vocation = weightedChoice(weights, random);

  // Layer 3 — for habitats, the family before the type. Rolled first precisely so the even split
  // can't drift as the gates change which geometries a given host can carry.
  let candidates = eligible.filter((type) => HABITAT_VOCATION[type] === vocation);
  if (vocation === 'habitat') {
    const families = (['rotating', 'zeroG'] as HabitatFamily[]).filter((family) =>
      candidates.some((type) => HABITAT_FAMILY[type] === family),
    );
    const family = families.length === 1 ? families[0] : families[Math.floor(random() * families.length)];
    candidates = candidates.filter((type) => HABITAT_FAMILY[type] === family);
  }

  // Layer 4 — the specific geometry within the chosen family.
  const favoured = regionallyFavouredTypes(semiMajorAxisAU, inclinationDeg);
  const typeWeights: Record<string, number> = {};
  for (const type of candidates) {
    typeWeights[type] =
      (BASE_TYPE_WEIGHT[type] ?? 1) *
      sunlightWeight(type, semiMajorAxisAU) *
      crossoverFit(type, composition) *
      tentedAsteroidSizeFit(type, composition.diameterKm) *
      (favoured.has(type) ? REGION_BIAS_STRENGTH : 1);
  }
  return weightedChoice(typeWeights, random) as HabitatType;
}

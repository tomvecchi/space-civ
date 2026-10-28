import { readFileSync, writeFileSync } from 'node:fs';
import { MINOR_PLANET_STRIDE_FLOATS } from '../shared/minor-planet-schema';
import type { CompletenessBucket, Statistics, StatisticsBucket } from '../shared/statistics-schema';
import { HABITAT_FAMILY, HABITAT_LABEL, HABITAT_VOCATION, SYNTHETIC_ONLY_TYPES, type HabitatType } from '../src/data/habitatCatalog';
import {
  classifyMinorPlanet,
  MINOR_PLANET_CATEGORY_LABEL,
  MINOR_PLANET_CATEGORY_ORDER,
  type MinorPlanetCategory,
} from '../src/data/minorPlanetClassification';
import type { CelestialObject, MinorMoonRecord } from '../src/data/CelestialObject';
import { minorMoonHabitat } from '../src/data/minorMoonHabitat';
import { generateHabitat } from '../src/data/proceduralHabitat';
import { ATMOSPHERIC_WORLD_IDS, SETTLED_WORLDS } from '../src/data/settledWorlds';
import { generateSpectralType, normalizeSpectralType } from '../src/data/proceduralSpectralType';
import { expandSyntheticBodies, type SyntheticBodySource } from '../src/data/syntheticBodies';

/**
 * Precomputes public/data/statistics.json — the numbers behind the statistics page.
 *
 * Why precompute: the page's figures need `habitatDesign` for all ~1.56M objects, not just the
 * habitat *type* that minor-planets-habitats.bin already caches. That is ~20 s of work, far too
 * much to do in the browser, and the result is a few hundred bytes. The same reasoning as
 * build-habitat-types.ts, with an even better ratio.
 *
 * Reads only the local pre-built assets, never the live SBDB, so it's safe to re-run at will:
 * `npm run data:statistics`. **Re-run it after changing anything in proceduralHabitat.ts or
 * habitatSizing.ts**, or the page reports figures the inspector disagrees with.
 */

/**
 * Population bands for the urbanisation split, low to high. `min` is inclusive.
 *
 * Boundaries are set where they actually divide this population rather than on round decades: a
 * first pass at 1k/100k/1M/100M put 98.9% of residents in the top two bands and left three slivers,
 * because the settled solar system is *extremely* top-heavy. Splitting the upper end instead gives
 * every band a visible share and states the finding directly — the 2.2% of inhabited objects above
 * 100M residents hold 69.5% of everyone.
 */
const SETTLEMENT_BANDS: { key: string; label: string; min: number }[] = [
  { key: 'small', label: 'Under 1 M', min: 0 },
  { key: 'million', label: '1 M – 10 M', min: 1_000_000 },
  { key: 'tenMillion', label: '10 M – 100 M', min: 10_000_000 },
  { key: 'hundredMillion', label: '100 M – 1 B', min: 100_000_000 },
  { key: 'billion', label: '1 B and up', min: 1_000_000_000 },
];

/** Which slice of the population pie a habitat type falls in. Tented types are split out of the zero-g family: they are a surface, not an enclosed volume, and read as their own thing on the map. */
const FAMILY_GROUPS: { key: string; label: string; holds: (type: HabitatType) => boolean }[] = [
  { key: 'rotating', label: 'Rotating (spin gravity)', holds: (t) => HABITAT_FAMILY[t] === 'rotating' },
  {
    key: 'zeroG',
    label: 'Zero-g (enclosed volume)',
    holds: (t) => HABITAT_FAMILY[t] === 'zeroG' && t !== 'tentedCraters' && t !== 'tentedAsteroid',
  },
  { key: 'tented', label: 'Tented (roofed surface)', holds: (t) => t === 'tentedCraters' || t === 'tentedAsteroid' },
  {
    key: 'uninhabited',
    label: 'Uninhabited (industry, mining, bare rock)',
    holds: (t) => t === 'undeveloped' || HABITAT_VOCATION[t] !== 'habitat',
  },
];

/**
 * Survey completeness per dynamical class.
 *
 * The catalogue is a *detected* sample, not the population: everything in it had to be bright
 * enough to find, which biases it toward large, close and reflective bodies. Each class is
 * debiased by anchoring on a published estimate at a diameter where the survey is believed
 * complete, then continuing the size-frequency distribution below it as `N(>D) ∝ D^-b`.
 *
 * `debiasPopulation` is the judgement call, and it splits the answer in two:
 *
 *  - **Inner system: yes.** The anchors are solid and the extrapolation is short. It is also where
 *    the people are — 85% of residents live on 1–30 km bodies, and the catalogue is at its best
 *    exactly there — so debiasing roughly doubles the population rather than transforming it.
 *  - **Outer system: no.** Past Neptune the catalogue holds about one object in sixteen million,
 *    and the 1–10 km bodies that would carry the population have never been observed at all: the
 *    smallest catalogued KBO is 10 km across. Extrapolating anyway gives ~10⁴ T residents, a figure
 *    that swings 20-fold on a slope nobody can currently pin down, and that asks a great many
 *    remote, energy-poor bodies to be densely settled. The catalogued KBOs are the large bright
 *    ones, which are also the ones anyone would actually settle — so for these classes the
 *    catalogue is taken as the answer, and only the object count is debiased.
 */
const EXTRAPOLATION_FLOOR_KM = 0.1;
const COMPLETENESS: Record<
  MinorPlanetCategory,
  { anchorKm: number; anchorCount: number; slope: number; debiasPopulation: boolean; source: string }
> = {
  neo: { anchorKm: 1, anchorCount: 1_000, slope: 1.64, debiasPopulation: true, source: '~1,000 NEAs over 1 km, ~95% now found; the ~25,000 over 140 m fixes the slope' },
  mbo: { anchorKm: 5, anchorCount: 48_411, slope: 2.0, debiasPopulation: true, source: 'catalogue complete above 5 km; this slope reproduces the ~1.2M estimated over 1 km' },
  trojan: { anchorKm: 1, anchorCount: 600_000, slope: 2.1, debiasPopulation: true, source: '~600,000 Trojans over 1 km (Jewitt et al.); complete above 10 km' },
  centaur: { anchorKm: 1, anchorCount: 44_000, slope: 1.9, debiasPopulation: false, source: '~44,000 Centaurs over 1 km (Sheppard et al.)' },
  kbo: { anchorKm: 100, anchorCount: 100_000, slope: 2.0, debiasPopulation: false, source: '~100,000 TNOs over 100 km; this slope implies ~10⁹ over 1 km' },
  sdo: { anchorKm: 100, anchorCount: 7_800, slope: 2.0, debiasPopulation: false, source: 'scaled from the Kuiper belt by the catalogued ratio above 100 km' },
};

/** Diameter bands the debiasing works in, lower edges in km. Nothing below EXTRAPOLATION_FLOOR_KM is extrapolated — a body that small holds no one. */
const DIAMETER_EDGES_KM = [0, EXTRAPOLATION_FLOOR_KM, 0.2, 0.5, 1, 2, 5, 10, 30, 100, 300, Infinity];

/**
 * Planets, major moons and minor moons, gathered into one location category.
 *
 * Not a dynamical class like the others — it cuts across all of them — but it is the one a reader
 * actually wants: "how many people live on worlds" against "how many live on small bodies". The
 * three populations inside it are settled three different ways:
 *  - **Planets and major moons** carry hand-authored populations (src/data/settledWorlds.ts), the
 *    only numbers in the model that aren't derived. They have no habitat *type*, so they get their
 *    own family and type row rather than being forced into one. The four giants are taken out of all
 *    of it into ATMOSPHERIC below.
 *  - **Minor moons** are captured asteroids and take ordinary habitat rolls, so they land in the
 *    real families and types alongside the minor planets.
 */
const PLANETARY = {
  regionKey: 'planetary',
  regionLabel: 'Planets & moons',
  familyKey: 'planetary',
  familyLabel: 'Planets & major moons (hand-placed)',
  typeKey: 'planetary',
  typeLabel: 'Planet or major moon',
} as const;

/**
 * User-defined, non-catalog bodies (see data-pipeline/build-synthetic-bodies.ts) — L4/L5 habitats,
 * Dyson swarm elements, freestanding stations. Unlike PLANETARY above, these carry a real
 * `HabitatType` (authored directly rather than rolled), so they land in the same family/type
 * buckets everything else does — same treatment as minor moons below — and only need their own
 * *region* bucket, since "hand-authored by the user" is the one thing that sets them apart.
 */
const SYNTHETIC = {
  regionKey: 'synthetic',
  regionLabel: 'Synthetic bodies (user-defined)',
} as const;

/**
 * Megastructures, split out of SYNTHETIC above. Both are hand-authored, but these are a different
 * *kind* of thing: exotic-material Bishop rings and McKendree cylinders at radii of hundreds of km,
 * against the ordinary tori and spheres that make up the Lagrange swarms. One Galileo Cylinders holds
 * more residents than every other synthetic body put together, so leaving them in one bucket made
 * "Synthetic bodies" a number about four objects.
 *
 * Membership is `SYNTHETIC_ONLY_TYPES` rather than a list of ids — the same predicate that keeps these
 * types out of the procedural generator, so the two can't disagree about what a megastructure is.
 */
const MEGASTRUCTURE = {
  regionKey: 'megastructure',
  regionLabel: 'Megastructures',
} as const;

/**
 * The gas and ice giants, split out of PLANETARY — see ATMOSPHERIC_WORLD_IDS for why they are their
 * own category rather than part of "Planets & moons". Split out of *every* breakdown, not just the
 * regions: their own family and type rows, and their own urbanisation bucket rather than a settlement
 * band, since a giant's residents live in millions of separate bubble habitats, not one settlement.
 */
const ATMOSPHERIC = {
  regionKey: 'atmospheric',
  regionLabel: 'Atmospheric habitats',
  familyKey: 'atmospheric',
  familyLabel: 'Atmospheric (floating bubble habitats)',
  typeKey: 'atmospheric',
  typeLabel: 'Atmospheric bubble habitats',
  settlementKey: 'atmospheric',
  settlementLabel: 'Atmospheric habitats (millions of bubbles)',
} as const;

function emptyBucket(key: string, label: string): StatisticsBucket {
  return { key, label, objects: 0, population: 0, estimatedObjects: 0, estimatedPopulation: 0 };
}

type TypeBucket = StatisticsBucket & { familyKey: string };

/** Debiasing weights for one dynamical class, per diameter band — see the debias pass in main(). */
interface BandWeights {
  /** How many true bodies each catalogued one stands for. */
  each: number[];
  /** How many true bodies each of the Scattered Disk's catalogued ones stands for, in a band this class has no example of. */
  borrowed: number[];
  /** Uncatalogued bodies taken to hold nobody — the whole uncatalogued count where population isn't debiased. */
  empty: number[];
}

function main(): void {
  const binary = readFileSync('public/data/minor-planets.bin');
  const floats = new Float32Array(binary.buffer, binary.byteOffset, binary.byteLength / 4);
  const names: string[] = JSON.parse(readFileSync('public/data/minor-planets-names.json', 'utf8'));
  const rawSpectralTypes: (string | null)[] = JSON.parse(
    readFileSync('public/data/minor-planets-spectral-types.json', 'utf8'),
  );
  const objectCount = floats.length / MINOR_PLANET_STRIDE_FLOATS;
  // The narrative date, taken from the same file the map reads so the two can't disagree.
  const epoch = JSON.parse(readFileSync('public/data/epoch.json', 'utf8'));
  const epochLabel: string = epoch.label;
  const epochJD: number = epoch.epochJD;

  const byRegion = new Map<MinorPlanetCategory, StatisticsBucket>(
    MINOR_PLANET_CATEGORY_ORDER.map((key) => [key, emptyBucket(key, MINOR_PLANET_CATEGORY_LABEL[key])]),
  );
  const byFamily = new Map(FAMILY_GROUPS.map((group) => [group.key, emptyBucket(group.key, group.label)]));
  byFamily.set(PLANETARY.familyKey, emptyBucket(PLANETARY.familyKey, PLANETARY.familyLabel));
  byFamily.set(ATMOSPHERIC.familyKey, emptyBucket(ATMOSPHERIC.familyKey, ATMOSPHERIC.familyLabel));
  const bySettlementSize = new Map(SETTLEMENT_BANDS.map((band) => [band.key, emptyBucket(band.key, band.label)]));
  bySettlementSize.set(ATMOSPHERIC.settlementKey, emptyBucket(ATMOSPHERIC.settlementKey, ATMOSPHERIC.settlementLabel));
  const byType = new Map<string, TypeBucket>();
  const planetaryRegion = emptyBucket(PLANETARY.regionKey, PLANETARY.regionLabel);
  const syntheticRegion = emptyBucket(SYNTHETIC.regionKey, SYNTHETIC.regionLabel);
  const megastructureRegion = emptyBucket(MEGASTRUCTURE.regionKey, MEGASTRUCTURE.regionLabel);
  const atmosphericRegion = emptyBucket(ATMOSPHERIC.regionKey, ATMOSPHERIC.regionLabel);

  function typeBucket(key: string, label: string, familyKey: string): TypeBucket {
    let bucket = byType.get(key);
    if (!bucket) {
      bucket = { ...emptyBucket(key, label), familyKey };
      byType.set(key, bucket);
    }
    return bucket;
  }
  const habitatTypeBucket = (type: HabitatType) => typeBucket(type, HABITAT_LABEL[type], familyOf(type));

  let totalPopulation = 0;
  let inhabitedObjects = 0;
  let estimatedInhabitedObjects = 0;
  const inhabitedPopulations: number[] = [];
  /** Every inhabited population with how many true bodies it stands for — for the estimated median. */
  const weightedPopulations: { population: number; weight: number }[] = [];
  let largest = { name: '', typeLabel: '', population: 0, diameterKm: 0 };

  function add(bucket: StatisticsBucket, population: number, catalogued: number, estimated: number): void {
    bucket.objects += catalogued;
    bucket.population += catalogued * population;
    bucket.estimatedObjects += estimated;
    bucket.estimatedPopulation += estimated * population;
  }

  /**
   * Counts a body into every breakdown it belongs in: `catalogued` times into the catalogued figures
   * (1 for a real catalogued body, 0 when adding the debiased estimate for one afterwards) and
   * `estimated` times into the estimated ones (the true bodies it stands for). Every chart goes
   * through here, which is what keeps them all partitions of the same totals.
   */
  function tally(
    region: StatisticsBucket,
    familyKey: string,
    type: StatisticsBucket,
    population: number,
    catalogued: number,
    estimated: number,
    settlementKey = SETTLEMENT_BANDS.filter((band) => population >= band.min).at(-1)!.key,
  ): void {
    add(region, population, catalogued, estimated);
    add(byFamily.get(familyKey)!, population, catalogued, estimated);
    add(type, population, catalogued, estimated);
    totalPopulation += catalogued * population;
    if (population <= 0) return;
    add(bySettlementSize.get(settlementKey)!, population, catalogued, estimated);
    inhabitedObjects += catalogued;
    estimatedInhabitedObjects += estimated;
    if (catalogued > 0) inhabitedPopulations.push(population);
    if (estimated > 0) weightedPopulations.push({ population, weight: estimated });
  }

  // Each catalogued minor planet, kept so the debias pass can count it again at its weight.
  const records: { category: MinorPlanetCategory; band: number; type: HabitatType; population: number }[] = [];
  // Catalogued count and residents per diameter band, per region — the basis for debiasing.
  const banded = new Map<MinorPlanetCategory, { objects: number[]; population: number[] }>(
    MINOR_PLANET_CATEGORY_ORDER.map((key) => [
      key,
      { objects: new Array(DIAMETER_EDGES_KM.length - 1).fill(0), population: new Array(DIAMETER_EDGES_KM.length - 1).fill(0) },
    ]),
  );

  for (let index = 0; index < objectCount; index++) {
    const offset = index * MINOR_PLANET_STRIDE_FLOATS;
    const a = floats[offset];
    const e = floats[offset + 1];
    const iDeg = floats[offset + 2];
    const diameterKm = Math.abs(floats[offset + 8]);
    const category = classifyMinorPlanet(a, e);
    const name = names[index] ?? `Minor planet #${index}`;
    // Same resolution order the inspector uses: a real survey classification when one exists,
    // otherwise a procedurally generated one.
    const raw = rawSpectralTypes[index];
    const spectralType = (raw ? normalizeSpectralType(raw) : undefined) ?? generateSpectralType(name, category, a);
    const habitat = generateHabitat(name, spectralType, diameterKm, a, e, iDeg, category);
    const population = habitat.design.population ?? 0;

    tally(byRegion.get(category)!, familyOf(habitat.type), habitatTypeBucket(habitat.type), population, 1, 0);

    const band = DIAMETER_EDGES_KM.findIndex(
      (edge, i) => i < DIAMETER_EDGES_KM.length - 1 && diameterKm >= edge && diameterKm < DIAMETER_EDGES_KM[i + 1],
    );
    records.push({ category, band, type: habitat.type, population });
    if (band >= 0) {
      banded.get(category)!.objects[band]++;
      banded.get(category)!.population[band] += population;
    }

    if (population > largest.population) {
      largest = { name, typeLabel: HABITAT_LABEL[habitat.type], population, diameterKm };
    }
  }

  // --- planets, moons and minor moons ----------------------------------------
  const planets: CelestialObject[] = JSON.parse(readFileSync('public/data/planets.json', 'utf8'));
  const majorMoons: CelestialObject[] = JSON.parse(readFileSync('public/data/moons.json', 'utf8'));
  const minorMoons: MinorMoonRecord[] = JSON.parse(readFileSync('public/data/minor-moons.json', 'utf8'));
  const planetElementsById = new Map(planets.filter((body) => !body.parentId).map((body) => [body.id, body.elements]));

  // Hand-authored worlds: complete by construction, so each is its own one true body. Deliberately
  // excluded from `largestHabitat`: Saturn's trillion residents are millions of separate bubble
  // habitats, not one structure, so it would answer a different question than the row is asking.
  // The four giants go to their own region, family, type and settlement bucket throughout (see
  // ATMOSPHERIC_WORLD_IDS) — they are settled nothing like the rocky worlds.
  const planetaryType = typeBucket(PLANETARY.typeKey, PLANETARY.typeLabel, PLANETARY.familyKey);
  const atmosphericType = typeBucket(ATMOSPHERIC.typeKey, ATMOSPHERIC.typeLabel, ATMOSPHERIC.familyKey);
  for (const body of [...planets, ...majorMoons]) {
    const population = SETTLED_WORLDS[body.id]?.population ?? 0;
    if (ATMOSPHERIC_WORLD_IDS.has(body.id)) {
      tally(atmosphericRegion, ATMOSPHERIC.familyKey, atmosphericType, population, 1, 1, ATMOSPHERIC.settlementKey);
    } else {
      tally(planetaryRegion, PLANETARY.familyKey, planetaryType, population, 1, 1);
    }
  }

  // Minor moons take real habitat rolls, so they land in the real families and types. Never
  // atmospheric: a minor moon is a captured asteroid with a rolled habitat, and it being a *giant's*
  // satellite says nothing about how the moon itself is settled. Not debiased either (see the
  // completeness row below), so each counts once.
  for (const moon of minorMoons) {
    const parent = planetElementsById.get(moon.parentId);
    if (!parent) continue;
    const habitat = minorMoonHabitat(moon.name, moon.radiusKm, parent);
    const population = habitat.design.population ?? 0;
    tally(planetaryRegion, familyOf(habitat.type), habitatTypeBucket(habitat.type), population, 1, 1);
    if (population > largest.population) {
      largest = { name: moon.name, typeLabel: HABITAT_LABEL[habitat.type], population, diameterKm: moon.radiusKm * 2 };
    }
  }

  // --- synthetic (user-defined, non-catalog) bodies --------------------------
  // Authored directly (see data-pipeline/build-synthetic-bodies.ts), not rolled — but they carry a
  // real HabitatType, so (unlike planets/major moons) they land in the real family/type buckets,
  // same treatment as minor moons above. Complete by construction, so each counts once.
  // Expanded from the same parametric source the client expands, through the same function, so the
  // census counts exactly the bodies the map draws rather than a second interpretation of them.
  const syntheticSources: SyntheticBodySource[] = JSON.parse(readFileSync('public/data/synthetic-bodies.json', 'utf8'));
  const syntheticBodies = expandSyntheticBodies(syntheticSources, [...planets, ...majorMoons], epochJD);
  for (const body of syntheticBodies) {
    const habitat = body.authoredHabitat;
    // Every synthetic body counts as an object, whether or not it has a habitat (e.g. a bare relay
    // marker) — only the population/family/type totals need a real habitat to attribute to.
    // A megastructure is still a synthetic body, but it is reported as its own region: one of them
    // outweighs the entire Lagrange fleet. Same predicate the generator's gate uses.
    const region = habitat !== undefined && SYNTHETIC_ONLY_TYPES.has(habitat.type) ? megastructureRegion : syntheticRegion;
    if (!habitat) {
      add(region, 0, 1, 1);
      continue;
    }
    const population = habitat.design.population ?? 0;
    tally(region, familyOf(habitat.type), habitatTypeBucket(habitat.type), population, 1, 1);
    if (population > largest.population) {
      const diameterKm = 2 * (body.physical.radiusKm ?? Math.max(...(body.physical.dimensionsKm ?? [0])));
      largest = { name: body.name, typeLabel: HABITAT_LABEL[habitat.type], population, diameterKm };
    }
  }

  // --- debias ---------------------------------------------------------------
  const completenessBuckets: CompletenessBucket[] = [];
  let estimatedObjects = 0;
  const weights = new Map<MinorPlanetCategory, BandWeights>();
  for (const key of MINOR_PLANET_CATEGORY_ORDER) {
    const model = COMPLETENESS[key];
    const band = banded.get(key)!;
    // A band with no catalogued example borrows the Scattered Disk's — the same icy population,
    // and the only class sampled across the whole size range out there.
    const donor = banded.get('sdo')!;
    const cumulativeAbove = (diameterKm: number) =>
      diameterKm >= model.anchorKm ? null : model.anchorCount * (model.anchorKm / diameterKm) ** model.slope;
    const bandCount = band.objects.length;
    const weight: BandWeights = {
      each: new Array(bandCount).fill(1),
      borrowed: new Array(bandCount).fill(0),
      empty: new Array(bandCount).fill(0),
    };
    weights.set(key, weight);

    let catalogued = 0;
    let trueObjects = 0;
    for (let i = 0; i < bandCount; i++) {
      // The sub-100 m band sits outside this analysis entirely: the power law diverges at zero, and
      // a body that small holds nobody. Excluding it from the count keeps the ratio a like-for-like
      // "how many bodies over 100 m have we found", rather than crediting the catalogue for the
      // small NEOs it happens to have swept up close to Earth. Its catalogued bodies still count once.
      if (DIAMETER_EDGES_KM[i] < EXTRAPOLATION_FLOOR_KM) continue;
      catalogued += band.objects[i];
      const low = cumulativeAbove(DIAMETER_EDGES_KM[i]);
      // At or above the anchor, trust the catalogue: every body counts once.
      if (low === null) {
        trueObjects += band.objects[i];
        continue;
      }
      // Below it, rebuild the band from the power law. Each uncatalogued body is taken to look like
      // the catalogued ones of its class and size — the same mix of types and settlement sizes —
      // so the catalogued ones simply stand for more bodies each. Where population isn't debiased,
      // the catalogue is taken as the answer and the rest are counted as bare rock.
      const objects = low - (cumulativeAbove(DIAMETER_EDGES_KM[i + 1]) ?? 0);
      trueObjects += objects;
      if (!model.debiasPopulation) weight.empty[i] = Math.max(0, objects - band.objects[i]);
      else if (band.objects[i] > 0) weight.each[i] = objects / band.objects[i];
      else if (donor.objects[i] > 0) {
        weight.each[i] = 0;
        weight.borrowed[i] = objects / donor.objects[i];
      } else weight.empty[i] = objects;
    }
    estimatedObjects += trueObjects;
    completenessBuckets.push({
      key,
      label: MINOR_PLANET_CATEGORY_LABEL[key],
      catalogued,
      estimatedObjects: trueObjects,
      populationDebiased: model.debiasPopulation,
      source: model.source,
    });
  }

  // Count every catalogued minor planet again at its weight, plus the Scattered Disk bodies lent to
  // classes with no example of their own, plus the uncatalogued bodies that hold nobody.
  const undevelopedType = habitatTypeBucket('undeveloped');
  for (const record of records) {
    if (record.band < 0) continue;
    const family = familyOf(record.type);
    const type = habitatTypeBucket(record.type);
    tally(byRegion.get(record.category)!, family, type, record.population, 0, weights.get(record.category)!.each[record.band]);
    if (record.category !== 'sdo') continue;
    for (const key of MINOR_PLANET_CATEGORY_ORDER) {
      const borrowed = weights.get(key)!.borrowed[record.band];
      if (borrowed > 0) tally(byRegion.get(key)!, family, type, record.population, 0, borrowed);
    }
  }
  for (const key of MINOR_PLANET_CATEGORY_ORDER) {
    const empty = weights.get(key)!.empty.reduce((total, count) => total + count, 0);
    if (empty > 0) tally(byRegion.get(key)!, familyOf('undeveloped'), undevelopedType, 0, 0, empty);
  }
  // A body out of every band (a missing diameter) has no weight to take, so it counts once.
  for (const record of records) {
    if (record.band >= 0) continue;
    tally(byRegion.get(record.category)!, familyOf(record.type), habitatTypeBucket(record.type), record.population, 0, 1);
  }

  // Complete by construction for planets and major moons; minor moons are not (surveys keep finding
  // more irregular satellites), but they are not debiased either — the same reasoning as the outer
  // system, and at 0.2% of the population it would not move anything. The atmospheric giants,
  // synthetic bodies and megastructures are complete by construction too.
  const authored = [
    { region: planetaryRegion, source: 'every planet and major moon is known; minor moons are not debiased' },
    { region: atmosphericRegion, source: 'the four giants are known; their habitat counts are authored, not surveyed' },
    { region: syntheticRegion, source: 'every synthetic body is manually authored, nothing to debias' },
    { region: megastructureRegion, source: 'every megastructure is manually authored, nothing to debias' },
  ];
  completenessBuckets.unshift(
    ...authored.map(({ region, source }) => ({
      key: region.key,
      label: region.label,
      catalogued: region.objects,
      estimatedObjects: region.objects,
      populationDebiased: false,
      source,
    })),
  );
  estimatedObjects += authored.reduce((total, { region }) => total + region.objects, 0);

  const regions = [
    planetaryRegion,
    atmosphericRegion,
    syntheticRegion,
    megastructureRegion,
    ...MINOR_PLANET_CATEGORY_ORDER.map((key) => byRegion.get(key)!),
  ];
  const estimatedPopulation = regions.reduce((total, region) => total + region.estimatedPopulation, 0);

  inhabitedPopulations.sort((left, right) => left - right);
  const statistics: Statistics = {
    generatedAt: new Date().toISOString().slice(0, 10),
    epochLabel,
    totalObjects: regions.reduce((total, region) => total + region.objects, 0),
    inhabitedObjects,
    estimatedInhabitedObjects,
    totalPopulation,
    medianInhabitedPopulation: inhabitedPopulations[Math.floor(inhabitedPopulations.length / 2)] ?? 0,
    estimatedMedianInhabitedPopulation: weightedMedian(weightedPopulations),
    largestHabitat: largest,
    // Planetary first: it is the one category that isn't a distance band, and the small-body
    // classes below it then run inward to outward. Synthetic bodies join it up front for the same
    // reason — neither is a distance band.
    byRegion: regions,
    byFamily: [...byFamily.values()],
    bySettlementSize: [...bySettlementSize.values()],
    byType: [...byType.values()].sort((left, right) => right.estimatedPopulation - left.estimatedPopulation),
    completeness: { buckets: completenessBuckets, estimatedObjects, estimatedPopulation },
  };

  writeFileSync('public/data/statistics.json', `${JSON.stringify(statistics, null, 2)}\n`);
  const billions = (value: number) => `${(value / 1e9).toFixed(1)} B`;
  console.log(`Wrote public/data/statistics.json — ${objectCount.toLocaleString()} objects, ${billions(totalPopulation)} residents.`);
  console.log(`  inhabited: ${inhabitedObjects.toLocaleString()} (${((inhabitedObjects / objectCount) * 100).toFixed(1)}%)`);
  console.log(`  estimated inhabited: ${estimatedInhabitedObjects.toExponential(2)}, median ${(statistics.estimatedMedianInhabitedPopulation / 1e3).toFixed(0)}k`);
  console.log(
    `  debiased: ${statistics.completeness.estimatedObjects.toExponential(2)} objects, ` +
      `${(statistics.completeness.estimatedPopulation / 1e12).toFixed(2)} T residents ` +
      `(${(statistics.completeness.estimatedPopulation / totalPopulation).toFixed(2)}x the catalogue)`,
  );
  for (const bucket of statistics.byRegion) {
    const share = ((bucket.estimatedPopulation / estimatedPopulation) * 100).toFixed(2);
    console.log(`  ${bucket.label.padEnd(34)} ${bucket.objects.toLocaleString().padStart(9)} objects ${share.padStart(6)}% of residents`);
  }
  for (const bucket of statistics.bySettlementSize) {
    const share = ((bucket.estimatedPopulation / estimatedPopulation) * 100).toFixed(1);
    console.log(`  ${bucket.label.padEnd(28)} ${bucket.objects.toLocaleString().padStart(9)} objects ${share.padStart(6)}% of residents`);
  }
}

/** The population the median inhabited body has, counting each entry `weight` times. */
function weightedMedian(entries: { population: number; weight: number }[]): number {
  entries.sort((left, right) => left.population - right.population);
  const half = entries.reduce((total, entry) => total + entry.weight, 0) / 2;
  let seen = 0;
  for (const entry of entries) {
    seen += entry.weight;
    if (seen >= half) return entry.population;
  }
  return 0;
}

/** Which family a habitat type's residents are counted in. */
function familyOf(type: HabitatType): string {
  return FAMILY_GROUPS.find((group) => group.holds(type))!.key;
}

main();

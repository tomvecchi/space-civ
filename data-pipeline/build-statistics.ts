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
 *    own family and type row rather than being forced into one.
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
 * own category rather than part of "Planets & moons".
 */
const ATMOSPHERIC = {
  regionKey: 'atmospheric',
  regionLabel: 'Atmospheric habitats',
} as const;

function emptyBucket(key: string, label: string): StatisticsBucket {
  return { key, label, objects: 0, population: 0 };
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
  const bySettlementSize = new Map(SETTLEMENT_BANDS.map((band) => [band.key, emptyBucket(band.key, band.label)]));
  const byType = new Map<HabitatType, StatisticsBucket & { familyKey: string }>();

  // Catalogued count and residents per diameter band, per region — the basis for debiasing.
  const banded = new Map<MinorPlanetCategory, { objects: number[]; population: number[] }>(
    MINOR_PLANET_CATEGORY_ORDER.map((key) => [
      key,
      { objects: new Array(DIAMETER_EDGES_KM.length - 1).fill(0), population: new Array(DIAMETER_EDGES_KM.length - 1).fill(0) },
    ]),
  );

  let totalPopulation = 0;
  let inhabitedObjects = 0;
  const inhabitedPopulations: number[] = [];
  let largest = { name: '', typeLabel: '', population: 0, diameterKm: 0 };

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

    totalPopulation += population;
    const region = byRegion.get(category)!;
    region.objects++;
    region.population += population;

    const familyKey = FAMILY_GROUPS.find((group) => group.holds(habitat.type))!.key;
    const family = byFamily.get(familyKey)!;
    family.objects++;
    family.population += population;

    let type = byType.get(habitat.type);
    if (!type) {
      type = { ...emptyBucket(habitat.type, HABITAT_LABEL[habitat.type]), familyKey };
      byType.set(habitat.type, type);
    }
    type.objects++;
    type.population += population;

    const band = banded.get(category)!;
    const bandIndex = DIAMETER_EDGES_KM.findIndex(
      (edge, i) => i < DIAMETER_EDGES_KM.length - 1 && diameterKm >= edge && diameterKm < DIAMETER_EDGES_KM[i + 1],
    );
    if (bandIndex >= 0) {
      band.objects[bandIndex]++;
      band.population[bandIndex] += population;
    }

    if (population > 0) {
      inhabitedObjects++;
      inhabitedPopulations.push(population);
      // Bands are ascending, so the last one whose floor this clears is the right bucket.
      const band = SETTLEMENT_BANDS.filter((candidate) => population >= candidate.min).at(-1)!;
      const bucket = bySettlementSize.get(band.key)!;
      bucket.objects++;
      bucket.population += population;
      if (population > largest.population) {
        largest = { name, typeLabel: HABITAT_LABEL[habitat.type], population, diameterKm };
      }
    }
  }

  // --- planets, moons and minor moons ----------------------------------------
  const planets: CelestialObject[] = JSON.parse(readFileSync('public/data/planets.json', 'utf8'));
  const majorMoons: CelestialObject[] = JSON.parse(readFileSync('public/data/moons.json', 'utf8'));
  const minorMoons: MinorMoonRecord[] = JSON.parse(readFileSync('public/data/minor-moons.json', 'utf8'));
  const planetElementsById = new Map(planets.filter((body) => !body.parentId).map((body) => [body.id, body.elements]));

  const planetaryRegion = emptyBucket(PLANETARY.regionKey, PLANETARY.regionLabel);
  const planetaryFamily = emptyBucket(PLANETARY.familyKey, PLANETARY.familyLabel);
  const planetaryType = { ...emptyBucket(PLANETARY.typeKey, PLANETARY.typeLabel), familyKey: PLANETARY.familyKey };
  const syntheticRegion = emptyBucket(SYNTHETIC.regionKey, SYNTHETIC.regionLabel);
  const megastructureRegion = emptyBucket(MEGASTRUCTURE.regionKey, MEGASTRUCTURE.regionLabel);
  const atmosphericRegion = emptyBucket(ATMOSPHERIC.regionKey, ATMOSPHERIC.regionLabel);

  /** Adds one body to every total it belongs in. */
  function addBody(population: number, region: StatisticsBucket, family: StatisticsBucket, type: StatisticsBucket): void {
    region.objects++;
    region.population += population;
    family.objects++;
    family.population += population;
    type.objects++;
    type.population += population;
    totalPopulation += population;
    if (population <= 0) return;
    inhabitedObjects++;
    inhabitedPopulations.push(population);
    const band = SETTLEMENT_BANDS.filter((candidate) => population >= candidate.min).at(-1)!;
    const bucket = bySettlementSize.get(band.key)!;
    bucket.objects++;
    bucket.population += population;
  }

  /**
   * Adds one planet/major-moon body. Everything but the four giants goes to the planetary region; they
   * go to their own (see ATMOSPHERIC_WORLD_IDS). Family and type rows are unaffected — an atmospheric
   * world is still a hand-placed world, so it belongs in the same `planetary` family and type rows.
   */
  function addPlanetaryBody(
    atmospheric: boolean,
    population: number,
    family: StatisticsBucket,
    type: StatisticsBucket,
  ): void {
    addBody(population, atmospheric ? atmosphericRegion : planetaryRegion, family, type);
  }

  // Hand-authored worlds. Deliberately excluded from `largestHabitat`: Saturn's trillion residents
  // are millions of separate bubble habitats, not one structure, so it would answer a different
  // question than the row is asking.
  for (const body of [...planets, ...majorMoons]) {
    addPlanetaryBody(
      ATMOSPHERIC_WORLD_IDS.has(body.id),
      SETTLED_WORLDS[body.id]?.population ?? 0,
      planetaryFamily,
      planetaryType,
    );
  }

  // Minor moons take real habitat rolls, so they land in the real families and types.
  for (const moon of minorMoons) {
    const parent = planetElementsById.get(moon.parentId);
    if (!parent) continue;
    const habitat = minorMoonHabitat(moon.name, moon.radiusKm, parent);
    const population = habitat.design.population ?? 0;
    const familyKey = FAMILY_GROUPS.find((group) => group.holds(habitat.type))!.key;
    let type = byType.get(habitat.type);
    if (!type) {
      type = { ...emptyBucket(habitat.type, HABITAT_LABEL[habitat.type]), familyKey };
      byType.set(habitat.type, type);
    }
    // Never atmospheric: a minor moon is a captured asteroid with a rolled habitat, and it being a
    // *giant's* satellite says nothing about how the moon itself is settled.
    addPlanetaryBody(false, population, byFamily.get(familyKey)!, type);
    if (population > largest.population) {
      largest = { name: moon.name, typeLabel: HABITAT_LABEL[habitat.type], population, diameterKm: moon.radiusKm * 2 };
    }
  }

  // The four giants have moved to their own region, so they come out of this count — the completeness
  // table reports per region, and double-counting them would inflate the grand total.
  const atmosphericObjects = planets.filter((body) => ATMOSPHERIC_WORLD_IDS.has(body.id)).length;
  const planetaryObjects = planets.length + majorMoons.length + minorMoons.length - atmosphericObjects;

  // --- synthetic (user-defined, non-catalog) bodies --------------------------
  // Authored directly (see data-pipeline/build-synthetic-bodies.ts), not rolled — but they carry a
  // real HabitatType, so (unlike planets/major moons) they land in the real family/type buckets,
  // same treatment as minor moons above.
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
    region.objects++;
    if (!habitat) continue;
    const population = habitat.design.population ?? 0;
    region.population += population;
    totalPopulation += population;

    const familyKey = FAMILY_GROUPS.find((group) => group.holds(habitat.type))!.key;
    const family = byFamily.get(familyKey)!;
    family.objects++;
    family.population += population;

    let type = byType.get(habitat.type);
    if (!type) {
      type = { ...emptyBucket(habitat.type, HABITAT_LABEL[habitat.type]), familyKey };
      byType.set(habitat.type, type);
    }
    type.objects++;
    type.population += population;

    if (population > 0) {
      inhabitedObjects++;
      inhabitedPopulations.push(population);
      const band = SETTLEMENT_BANDS.filter((candidate) => population >= candidate.min).at(-1)!;
      const bucket = bySettlementSize.get(band.key)!;
      bucket.objects++;
      bucket.population += population;
      if (population > largest.population) {
        const diameterKm = 2 * (body.physical.radiusKm ?? Math.max(...(body.physical.dimensionsKm ?? [0])));
        largest = { name: body.name, typeLabel: HABITAT_LABEL[habitat.type], population, diameterKm };
      }
    }
  }

  // --- debias ---------------------------------------------------------------
  const completenessBuckets: CompletenessBucket[] = [];
  let estimatedObjects = 0;
  let estimatedPopulation = 0;
  for (const key of MINOR_PLANET_CATEGORY_ORDER) {
    const model = COMPLETENESS[key];
    const band = banded.get(key)!;
    // The catalogue's own per-band mean, applied to however many bodies that band really holds.
    // A band with no catalogued example borrows the Scattered Disk's — the same icy population,
    // and the only class sampled across the whole size range out there.
    const donor = banded.get('sdo')!;
    const cumulativeAbove = (diameterKm: number) =>
      diameterKm >= model.anchorKm ? null : model.anchorCount * (model.anchorKm / diameterKm) ** model.slope;

    let catalogued = 0;
    let trueObjects = 0;
    let truePopulation = 0;
    for (let i = 0; i < band.objects.length; i++) {
      // The sub-100 m band sits outside this analysis entirely: the power law diverges at zero, and
      // a body that small holds nobody. Excluding it from both sides keeps the ratio a like-for-like
      // "how many bodies over 100 m have we found", rather than crediting the catalogue for the
      // small NEOs it happens to have swept up close to Earth.
      if (DIAMETER_EDGES_KM[i] < EXTRAPOLATION_FLOOR_KM) continue;
      catalogued += band.objects[i];
      const low = cumulativeAbove(DIAMETER_EDGES_KM[i]);
      // Below the anchor, rebuild the band from the power law; at or above it, trust the catalogue.
      const objects = low === null ? band.objects[i] : low - (cumulativeAbove(DIAMETER_EDGES_KM[i + 1]) ?? 0);
      const perObject = band.objects[i]
        ? band.population[i] / band.objects[i]
        : donor.objects[i]
          ? donor.population[i] / donor.objects[i]
          : 0;
      trueObjects += objects;
      truePopulation += objects * perObject;
    }
    estimatedObjects += trueObjects;
    estimatedPopulation += model.debiasPopulation
      ? truePopulation
      : byRegion.get(key)!.population;
    completenessBuckets.push({
      key,
      label: MINOR_PLANET_CATEGORY_LABEL[key],
      catalogued,
      estimatedObjects: trueObjects,
      populationDebiased: model.debiasPopulation,
      source: model.source,
    });
  }

  // Complete by construction for planets and major moons; minor moons are not (surveys keep finding
  // more irregular satellites), but they are not debiased either — the same reasoning as the outer
  // system, and at 0.2% of the population it would not move anything.
  completenessBuckets.unshift({
    key: PLANETARY.regionKey,
    label: PLANETARY.regionLabel,
    catalogued: planetaryObjects,
    estimatedObjects: planetaryObjects,
    populationDebiased: false,
    source: 'every planet and major moon is known; minor moons are not debiased',
  });
  estimatedObjects += planetaryObjects;
  estimatedPopulation += planetaryRegion.population;

  // Also complete by construction — every synthetic body is whatever's in synthetic-bodies.json,
  // nothing hidden or unsurveyed.
  // Also complete by construction, and split the same way the regions are.
  completenessBuckets.splice(1, 0, {
    key: ATMOSPHERIC.regionKey,
    label: ATMOSPHERIC.regionLabel,
    catalogued: atmosphericObjects,
    estimatedObjects: atmosphericObjects,
    populationDebiased: false,
    source: 'the four giants are known; their habitat counts are authored, not surveyed',
  });
  completenessBuckets.splice(2, 0, {
    key: SYNTHETIC.regionKey,
    label: SYNTHETIC.regionLabel,
    catalogued: syntheticRegion.objects,
    estimatedObjects: syntheticRegion.objects,
    populationDebiased: false,
    source: 'every synthetic body is manually authored, nothing to debias',
  });
  completenessBuckets.splice(3, 0, {
    key: MEGASTRUCTURE.regionKey,
    label: MEGASTRUCTURE.regionLabel,
    catalogued: megastructureRegion.objects,
    estimatedObjects: megastructureRegion.objects,
    populationDebiased: false,
    source: 'every megastructure is manually authored, nothing to debias',
  });
  estimatedObjects += atmosphericObjects + syntheticBodies.length;
  estimatedPopulation += atmosphericRegion.population + syntheticRegion.population + megastructureRegion.population;

  inhabitedPopulations.sort((left, right) => left - right);
  const statistics: Statistics = {
    generatedAt: new Date().toISOString().slice(0, 10),
    epochLabel,
    totalObjects: objectCount + planetaryObjects + atmosphericObjects + syntheticBodies.length,
    inhabitedObjects,
    totalPopulation,
    medianInhabitedPopulation: inhabitedPopulations[Math.floor(inhabitedPopulations.length / 2)] ?? 0,
    largestHabitat: largest,
    // Planetary first: it is the one category that isn't a distance band, and the small-body
    // classes below it then run inward to outward. Synthetic bodies join it up front for the same
    // reason — neither is a distance band.
    byRegion: [
      planetaryRegion,
      atmosphericRegion,
      syntheticRegion,
      megastructureRegion,
      ...MINOR_PLANET_CATEGORY_ORDER.map((key) => byRegion.get(key)!),
    ],
    byFamily: [...FAMILY_GROUPS.map((group) => byFamily.get(group.key)!), planetaryFamily],
    bySettlementSize: SETTLEMENT_BANDS.map((band) => bySettlementSize.get(band.key)!),
    byType: [...byType.values(), planetaryType].sort((left, right) => right.population - left.population),
    completeness: { buckets: completenessBuckets, estimatedObjects, estimatedPopulation },
  };

  writeFileSync('public/data/statistics.json', `${JSON.stringify(statistics, null, 2)}\n`);
  const billions = (value: number) => `${(value / 1e9).toFixed(1)} B`;
  console.log(`Wrote public/data/statistics.json — ${objectCount.toLocaleString()} objects, ${billions(totalPopulation)} residents.`);
  console.log(`  inhabited: ${inhabitedObjects.toLocaleString()} (${((inhabitedObjects / objectCount) * 100).toFixed(1)}%)`);
  console.log(
    `  debiased: ${statistics.completeness.estimatedObjects.toExponential(2)} objects, ` +
      `${(statistics.completeness.estimatedPopulation / 1e12).toFixed(2)} T residents ` +
      `(${(statistics.completeness.estimatedPopulation / totalPopulation).toFixed(2)}x the catalogue)`,
  );
  for (const bucket of statistics.byRegion) {
    const share = ((bucket.population / totalPopulation) * 100).toFixed(2);
    console.log(`  ${bucket.label.padEnd(34)} ${bucket.objects.toLocaleString().padStart(9)} objects ${share.padStart(6)}% of residents`);
  }
  for (const bucket of statistics.bySettlementSize) {
    const share = ((bucket.population / totalPopulation) * 100).toFixed(1);
    console.log(`  ${bucket.label.padEnd(28)} ${bucket.objects.toLocaleString().padStart(9)} objects ${share.padStart(6)}% of residents`);
  }
}

main();

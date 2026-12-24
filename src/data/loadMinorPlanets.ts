import { dataUrl } from './dataUrl';
import { HABITAT_TYPE_ORDER } from './habitatCatalog';
import { classifyMinorPlanet } from './minorPlanetClassification';
import type { DecodeMinorPlanetsRequest, DecodeMinorPlanetsResponse } from './minorPlanets.worker';
import { generateHabitatType } from './proceduralHabitat';
import { generateSpectralType, normalizeSpectralType } from './proceduralSpectralType';
import { decodeRecord, MINOR_PLANET_STRIDE_FLOATS } from '../../shared/minor-planet-schema';

export interface DecodedMinorPlanets {
  count: number;
  positionsAU: Float64Array;
  diameterKmSigned: Float32Array;
  albedo: Float32Array;
  /** Designations, in the same brightness-sorted order as every other array here — index `i` names the object at `positionsAU[i*3..]`. Small enough (a couple MB) to load eagerly rather than deferring to an on-demand lookup. */
  designations: string[];
  /** SMASSII/Tholen taxonomic spectral type per object (see data-pipeline/reduce-sbdb.ts), same index alignment as `designations`; null where SBDB has neither survey for that object (most objects). */
  spectralTypes: (string | null)[];
  /**
   * Habitat type per object as an index into HABITAT_TYPE_ORDER, one byte each — see
   * data-pipeline/build-habitat-types.ts for why this is shipped rather than derived at load.
   * Same index alignment as `designations`.
   */
  habitatTypes: Uint8Array;
  /**
   * Quantised population per object, one byte each — 0 for uninhabited, 1–255 over eight decades of
   * log population (see encodePopulationByte). Shipped rather than derived for the same reason
   * `habitatTypes` is: the underlying solve is ~20 s over the dataset.
   */
  populations: Uint8Array;
  /**
   * The raw per-record float32 data (see shared/minor-planet-schema) for every object, kept on
   * the main thread so a single object's full orbital elements can be decoded on demand (e.g. to
   * draw its orbit path when selected) without re-solving/storing Kepler positions for all ~100k
   * objects up front.
   */
  recordFloats: Float32Array;
}

/**
 * Fetches the pre-built binary asset and decodes it (positions + physical params, all objects at
 * once) in a Worker, so the tens-of-thousands of Kepler solves don't block the main thread.
 */
export async function loadMinorPlanets(targetEpochJD: number): Promise<DecodedMinorPlanets> {
  const [binaryResponse, namesResponse, spectralTypesResponse, habitatsResponse, populationsResponse] =
    await Promise.all([
    fetch(dataUrl('minor-planets.bin')),
    fetch(dataUrl('minor-planets-names.json')),
    fetch(dataUrl('minor-planets-spectral-types.json')),
    fetch(dataUrl('minor-planets-habitats.bin')),
    fetch(dataUrl('minor-planets-population.bin')),
  ]);
  if (!binaryResponse.ok) {
    throw new Error(`Failed to load minor-planets.bin: ${binaryResponse.status} ${binaryResponse.statusText}`);
  }
  if (!namesResponse.ok) {
    throw new Error(`Failed to load minor-planets-names.json: ${namesResponse.status} ${namesResponse.statusText}`);
  }
  if (!spectralTypesResponse.ok) {
    throw new Error(
      `Failed to load minor-planets-spectral-types.json: ${spectralTypesResponse.status} ${spectralTypesResponse.statusText}`,
    );
  }
  if (!habitatsResponse.ok) {
    throw new Error(
      `Failed to load minor-planets-habitats.bin: ${habitatsResponse.status} ${habitatsResponse.statusText} — run \`npm run data:habitats\` to generate it.`,
    );
  }
  if (!populationsResponse.ok) {
    throw new Error(
      `Failed to load minor-planets-population.bin: ${populationsResponse.status} ${populationsResponse.statusText} — run \`npm run data:habitats\` to generate it.`,
    );
  }

  const [binaryBuffer, designations, spectralTypes, habitatsBuffer, populationsBuffer] = await Promise.all([
    binaryResponse.arrayBuffer(),
    namesResponse.json(),
    spectralTypesResponse.json(),
    habitatsResponse.arrayBuffer(),
    populationsResponse.arrayBuffer(),
  ]);
  const habitatTypes = new Uint8Array(habitatsBuffer);
  const populations = new Uint8Array(populationsBuffer);
  // `binaryBuffer` gets transferred (detached) to the worker below, so snapshot the record data
  // the main thread still needs (orbit-path lookups for the selected object) before that happens.
  const recordFloats = new Float32Array(binaryBuffer.slice(0));

  const decoded = await new Promise<DecodeMinorPlanetsResponse>((resolve, reject) => {
    const worker = new Worker(new URL('./minorPlanets.worker.ts', import.meta.url), { type: 'module' });

    worker.onmessage = (event: MessageEvent<DecodeMinorPlanetsResponse>) => {
      if (event.data.type === 'decoded') {
        resolve(event.data);
        worker.terminate();
      }
    };
    worker.onerror = (err) => {
      reject(err instanceof ErrorEvent ? (err.error ?? err.message) : err);
      worker.terminate();
    };

    const request: DecodeMinorPlanetsRequest = { type: 'decode', binaryBuffer, targetEpochJD };
    worker.postMessage(request, [binaryBuffer]);
  });

  if (habitatTypes.length !== decoded.count) {
    throw new Error(
      `minor-planets-habitats.bin has ${habitatTypes.length} entries but the dataset has ${decoded.count} — ` +
        'run `npm run data:habitats` to regenerate it.',
    );
  }
  if (import.meta.env.DEV) verifyHabitatTypesAreCurrent(habitatTypes, recordFloats, designations, spectralTypes);

  return {
    count: decoded.count,
    positionsAU: decoded.positionsAU,
    diameterKmSigned: decoded.diameterKmSigned,
    albedo: decoded.albedo,
    designations,
    spectralTypes,
    habitatTypes,
    populations,
    recordFloats,
  };
}

/** How many objects the staleness check below re-derives. Enough to catch a changed weight table with near-certainty, cheap enough (~1 ms) to run on every dev load. */
const HABITAT_SPOT_CHECK_SAMPLE = 200;

/**
 * Warns when the shipped habitat asset no longer matches what the generator would produce.
 *
 * The file is precomputed, so any edit to proceduralHabitat.ts (a weight, a gate, a constant)
 * silently invalidates it until `npm run data:habitats` is re-run — and the symptom is subtle and
 * confusing: the filter panel and the map disagree with nothing visibly broken. Re-deriving a
 * scattered sample and comparing is cheap insurance while the distribution rules are still being
 * tuned. Dev-only: in a production build the asset ships alongside the code that generated it.
 */
function verifyHabitatTypesAreCurrent(
  habitatTypes: Uint8Array,
  recordFloats: Float32Array,
  designations: string[],
  spectralTypes: (string | null)[],
): void {
  const stride = Math.max(1, Math.floor(habitatTypes.length / HABITAT_SPOT_CHECK_SAMPLE));
  let mismatches = 0;
  let firstMismatch = '';
  for (let index = 0; index < habitatTypes.length; index += stride) {
    const record = decodeRecord(recordFloats, index * MINOR_PLANET_STRIDE_FLOATS);
    const category = classifyMinorPlanet(record.a, record.e);
    const name = designations[index] ?? `Minor planet #${index}`;
    const raw = spectralTypes[index];
    const spectralType = (raw ? normalizeSpectralType(raw) : undefined) ?? generateSpectralType(name, category, record.a);
    const expected = generateHabitatType(
      name,
      spectralType,
      record.diameterKm,
      record.a,
      record.e,
      record.iDeg,
      category,
    );
    if (HABITAT_TYPE_ORDER[habitatTypes[index]] !== expected) {
      mismatches++;
      if (!firstMismatch) {
        firstMismatch = `${name}: stored ${HABITAT_TYPE_ORDER[habitatTypes[index]]}, generator says ${expected}`;
      }
    }
  }
  if (mismatches > 0) {
    console.warn(
      `[habitats] minor-planets-habitats.bin is out of date — ${mismatches} of ` +
        `${Math.ceil(habitatTypes.length / stride)} sampled objects disagree with the current generator. ` +
        `Run \`npm run data:habitats\`. First mismatch — ${firstMismatch}`,
    );
  }
}

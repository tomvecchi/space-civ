import type { DecodeMinorPlanetsRequest, DecodeMinorPlanetsResponse } from './minorPlanets.worker';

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
  const [binaryResponse, namesResponse, spectralTypesResponse] = await Promise.all([
    fetch('/data/minor-planets.bin'),
    fetch('/data/minor-planets-names.json'),
    fetch('/data/minor-planets-spectral-types.json'),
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

  const [binaryBuffer, designations, spectralTypes] = await Promise.all([
    binaryResponse.arrayBuffer(),
    namesResponse.json(),
    spectralTypesResponse.json(),
  ]);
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

  return {
    count: decoded.count,
    positionsAU: decoded.positionsAU,
    diameterKmSigned: decoded.diameterKmSigned,
    albedo: decoded.albedo,
    designations,
    spectralTypes,
    recordFloats,
  };
}

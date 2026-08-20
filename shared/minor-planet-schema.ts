/**
 * Single source of truth for the byte layout of public/data/minor-planets.bin. Imported by both
 * the Node data-pipeline (data-pipeline/encode-binary.ts) and the browser decoder
 * (src/data/minorPlanets.worker.ts) so the two ends of the binary format can't drift apart.
 */

/** Reference epoch (= J2000.0) that each record's `epochOffsetDays` is measured from, keeping that value small enough for float32 to hold with sub-minute precision. Duplicated as a literal (rather than importing orbital-mechanics/elements) so this file has zero runtime dependencies and can be safely used from a Worker. */
export const MINOR_PLANET_EPOCH_REFERENCE_JD = 2451545.0;

/** Float32 values per record: [a, e, iDeg, omDeg, wDeg, ma0Deg, epochOffsetDays, H, diameterKmSigned, albedoOrSentinel]. */
export const MINOR_PLANET_STRIDE_FLOATS = 10;

export interface MinorPlanetRecord {
  a: number;
  e: number;
  iDeg: number;
  omDeg: number;
  wDeg: number;
  ma0Deg: number;
  epochJD: number;
  hMagnitude: number;
  diameterKm: number;
  diameterSource: 'measured' | 'estimated';
  /** null when JPL SBDB has no albedo value for this object. */
  albedo: number | null;
}

/** Writes one record into `out` starting at `offset` (in float32 elements, i.e. `index * MINOR_PLANET_STRIDE_FLOATS`). */
export function encodeRecord(record: MinorPlanetRecord, out: Float32Array, offset: number): void {
  out[offset + 0] = record.a;
  out[offset + 1] = record.e;
  out[offset + 2] = record.iDeg;
  out[offset + 3] = record.omDeg;
  out[offset + 4] = record.wDeg;
  out[offset + 5] = record.ma0Deg;
  out[offset + 6] = record.epochJD - MINOR_PLANET_EPOCH_REFERENCE_JD;
  out[offset + 7] = record.hMagnitude;
  // Sign encodes diameterSource so it fits in the same float without a separate flags array.
  out[offset + 8] = record.diameterSource === 'estimated' ? -record.diameterKm : record.diameterKm;
  out[offset + 9] = record.albedo ?? -1;
}

export function decodeRecord(buffer: Float32Array, offset: number): MinorPlanetRecord {
  const diameterSigned = buffer[offset + 8];
  const albedoRaw = buffer[offset + 9];
  return {
    a: buffer[offset + 0],
    e: buffer[offset + 1],
    iDeg: buffer[offset + 2],
    omDeg: buffer[offset + 3],
    wDeg: buffer[offset + 4],
    ma0Deg: buffer[offset + 5],
    epochJD: buffer[offset + 6] + MINOR_PLANET_EPOCH_REFERENCE_JD,
    hMagnitude: buffer[offset + 7],
    diameterKm: Math.abs(diameterSigned),
    diameterSource: diameterSigned < 0 ? 'estimated' : 'measured',
    albedo: albedoRaw < 0 ? null : albedoRaw,
  };
}

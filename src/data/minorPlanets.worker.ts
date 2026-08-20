import { computePosition } from '../orbital-mechanics/kepler';
import { decodeRecord, MINOR_PLANET_STRIDE_FLOATS } from '../../shared/minor-planet-schema';

/**
 * Batch-decodes minor-planets.bin and Kepler-solves every object's position at once, off the
 * main thread — tens of thousands of Newton-Raphson solves would otherwise jank the UI. Runs in
 * a dedicated Worker (see loadMinorPlanets.ts), not a React/DOM context, so this file has no
 * dependency on `window`/`document`.
 */

export interface DecodeMinorPlanetsRequest {
  type: 'decode';
  binaryBuffer: ArrayBuffer;
  targetEpochJD: number;
}

export interface DecodeMinorPlanetsResponse {
  type: 'decoded';
  count: number;
  /** Heliocentric ecliptic AU positions, [x0,y0,z0,x1,y1,z1,...]. Float64 — the origin subtraction that brings this down to renderable precision happens on the main thread, in JS double precision, before it becomes a float32 GPU buffer. */
  positionsAU: Float64Array;
  /** Sign-encoded: negative = estimated diameter, positive = measured (same convention as the binary asset). */
  diameterKmSigned: Float32Array;
  /** -1 sentinel = no measured albedo. */
  albedo: Float32Array;
}

self.onmessage = (event: MessageEvent<DecodeMinorPlanetsRequest>) => {
  const { binaryBuffer, targetEpochJD } = event.data;
  const floats = new Float32Array(binaryBuffer);
  const count = floats.length / MINOR_PLANET_STRIDE_FLOATS;

  const positionsAU = new Float64Array(count * 3);
  const diameterKmSigned = new Float32Array(count);
  const albedo = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const offset = i * MINOR_PLANET_STRIDE_FLOATS;
    const record = decodeRecord(floats, offset);
    const position = computePosition(record, targetEpochJD);

    positionsAU[i * 3] = position.x;
    positionsAU[i * 3 + 1] = position.y;
    positionsAU[i * 3 + 2] = position.z;
    diameterKmSigned[i] = record.diameterSource === 'estimated' ? -record.diameterKm : record.diameterKm;
    albedo[i] = record.albedo ?? -1;
  }

  const response: DecodeMinorPlanetsResponse = {
    type: 'decoded',
    count,
    positionsAU,
    diameterKmSigned,
    albedo,
  };

  (self as unknown as Worker).postMessage(response, [positionsAU.buffer, diameterKmSigned.buffer, albedo.buffer]);
};

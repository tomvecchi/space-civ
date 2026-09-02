import { displaceVertices } from './asteroidShapeMath';

/**
 * Runs the expensive part of asteroid shape generation off the main thread — see
 * asteroidShapeMath.ts's doc comment. Same one-shot request/response shape as
 * data/minorPlanets.worker.ts, transferring the position buffer both ways (zero-copy) rather than
 * cloning it.
 */

export interface AsteroidShapeRequest {
  type: 'generate';
  requestId: number;
  positions: ArrayBuffer;
  identity: string;
  diameterKm: number;
  spectralType: string;
}

export interface AsteroidShapeResponse {
  type: 'generated';
  requestId: number;
  positions: ArrayBuffer;
}

self.onmessage = (event: MessageEvent<AsteroidShapeRequest>) => {
  const { requestId, positions, identity, diameterKm, spectralType } = event.data;
  const array = new Float32Array(positions);
  displaceVertices(array, identity, diameterKm, spectralType);
  const response: AsteroidShapeResponse = { type: 'generated', requestId, positions: array.buffer };
  (self as unknown as Worker).postMessage(response, [array.buffer]);
};

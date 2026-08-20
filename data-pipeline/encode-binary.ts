import { mkdirSync, writeFileSync } from 'node:fs';
import {
  encodeRecord,
  MINOR_PLANET_EPOCH_REFERENCE_JD,
  MINOR_PLANET_STRIDE_FLOATS,
} from '../shared/minor-planet-schema';
import type { ReducedMinorPlanet } from './reduce-sbdb';

/**
 * Emits the compact binary asset the browser loads directly (no JSON parsing of ~100k records),
 * plus a small metadata index and a separate designation-name list (kept out of the hot binary
 * path since names aren't needed for rendering, only for future search/labeling UI).
 */
export function encodeBinary(objects: ReducedMinorPlanet[]): void {
  mkdirSync('public/data', { recursive: true });

  const buffer = new Float32Array(objects.length * MINOR_PLANET_STRIDE_FLOATS);
  objects.forEach((object, index) => {
    encodeRecord(object.record, buffer, index * MINOR_PLANET_STRIDE_FLOATS);
  });

  writeFileSync('public/data/minor-planets.bin', Buffer.from(buffer.buffer));
  writeFileSync('public/data/minor-planets-names.json', JSON.stringify(objects.map((o) => o.designation)));
  // Spectral type (SMASSII/Tholen taxonomy, see reduce-sbdb.ts) is display-only, sparse (most
  // objects have neither survey), and never used for rendering/LOD — kept in its own
  // index-aligned array, same pattern as the designation names above, rather than in the fixed
  // float32 binary stride.
  writeFileSync('public/data/minor-planets-spectral-types.json', JSON.stringify(objects.map((o) => o.spectralType)));

  const withSpectralType = objects.filter((o) => o.spectralType !== null).length;
  writeFileSync(
    'public/data/minor-planets-index.json',
    JSON.stringify(
      {
        count: objects.length,
        strideFloats: MINOR_PLANET_STRIDE_FLOATS,
        epochReferenceJD: MINOR_PLANET_EPOCH_REFERENCE_JD,
        hMagnitudeRange: [objects[0]?.record.hMagnitude ?? null, objects[objects.length - 1]?.record.hMagnitude ?? null],
        withSpectralType,
        generatedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );

  console.log(
    `Wrote ${objects.length} minor planets -> public/data/minor-planets.bin (${(buffer.byteLength / 1e6).toFixed(1)} MB), ` +
      `${withSpectralType} with a known spectral type.`,
  );
}

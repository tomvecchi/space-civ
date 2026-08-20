import type { MinorPlanetRecord } from '../shared/minor-planet-schema';
import type { SbdbRow } from './fetch-sbdb';

/** Typical main-belt (C-type) albedo, used when SBDB has no measured albedo for an object. */
const DEFAULT_ALBEDO = 0.14;

/** Standard absolute-magnitude-to-diameter approximation, used when SBDB has no direct (radiometric/occultation) diameter measurement. */
function estimateDiameterKm(hMagnitude: number, albedo: number): number {
  return (1329 / Math.sqrt(albedo)) * Math.pow(10, -hMagnitude / 5);
}

/** Prefers the SMASSII (`spec_B`) classification over Tholen (`spec_T`) when both are present — SMASSII is the more modern, higher-resolution taxonomy — falling back to Tholen, then null if neither is known. */
function pickSpectralType(specB: string | null, specT: string | null): string | null {
  const trimmedB = specB?.trim();
  if (trimmedB) return trimmedB;
  const trimmedT = specT?.trim();
  if (trimmedT) return trimmedT;
  return null;
}

export interface ReducedMinorPlanet {
  designation: string;
  record: MinorPlanetRecord;
  /** SMASSII or Tholen taxonomic spectral type (see pickSpectralType), or null when SBDB has neither for this object. */
  spectralType: string | null;
}

/** Parses raw SBDB rows (field order: SBDB_FIELDS from fetch-sbdb.ts) into typed records, deriving diameter where SBDB has none. */
export function reduceRows(rows: SbdbRow[]): ReducedMinorPlanet[] {
  const reduced: ReducedMinorPlanet[] = [];

  for (const row of rows) {
    const [fullName, epochStr, aStr, eStr, iStr, omStr, wStr, maStr, hStr, diameterStr, albedoStr, specBStr, specTStr] = row;

    // Every field but diameter/albedo is required to compute a position; skip anything incomplete.
    if (
      fullName === null ||
      epochStr === null ||
      aStr === null ||
      eStr === null ||
      iStr === null ||
      omStr === null ||
      wStr === null ||
      maStr === null ||
      hStr === null
    ) {
      continue;
    }

    // The Kepler solver (src/orbital-mechanics/kepler.ts) only handles elliptical orbits — a
    // handful of catalogued objects are on hyperbolic (interstellar-passage) trajectories with
    // e >= 1, which would otherwise decode to a NaN position and poison the shared point-cloud
    // buffer's bounding sphere, breaking click-picking for every minor planet, not just these.
    const eccentricity = parseFloat(eStr);
    if (eccentricity >= 1) continue;

    const hMagnitude = parseFloat(hStr);
    const albedo = albedoStr !== null ? parseFloat(albedoStr) : null;
    const measuredDiameterKm = diameterStr !== null ? parseFloat(diameterStr) : null;

    const diameterKm = measuredDiameterKm ?? estimateDiameterKm(hMagnitude, albedo ?? DEFAULT_ALBEDO);
    const diameterSource: 'measured' | 'estimated' = measuredDiameterKm !== null ? 'measured' : 'estimated';

    reduced.push({
      designation: fullName.trim(),
      spectralType: pickSpectralType(specBStr, specTStr),
      record: {
        a: parseFloat(aStr),
        e: eccentricity,
        iDeg: parseFloat(iStr),
        omDeg: parseFloat(omStr),
        wDeg: parseFloat(wStr),
        ma0Deg: parseFloat(maStr),
        epochJD: parseFloat(epochStr),
        hMagnitude,
        diameterKm,
        diameterSource,
        albedo,
      },
    });
  }

  // SBDB is queried with sort=H already, but re-sort defensively in case cached batches from
  // different runs ever end up concatenated out of order.
  reduced.sort((a, b) => a.record.hMagnitude - b.record.hMagnitude);
  return reduced;
}

import { fromMeanElements, J2000_JD, type MeanOrbitalElements } from '../src/orbital-mechanics/elements';
import type { CelestialObject } from '../src/data/CelestialObject';

/**
 * Mean orbital elements for the 8 planets, heliocentric ecliptic J2000 frame, valid at the
 * J2000.0 epoch. Source: Standish/JPL "Keplerian Elements for Approximate Positions of the
 * Major Planets" (the standard low-precision table). Secular rates (drift of a/e/i/etc. per
 * century) are intentionally omitted for v1 — elements are held fixed and only mean anomaly
 * is propagated forward via mean motion to the app's epoch. This is a deliberate simplification
 * (no perturbation/N-body modeling in scope); see the project plan for the tradeoff.
 */
const PLANET_MEAN_ELEMENTS: Record<string, Omit<MeanOrbitalElements, 'epochJD'>> = {
  mercury: { a: 0.38709927, e: 0.20563593, iDeg: 7.00497902, LDeg: 252.2503235, longPeriapsisDeg: 77.45779628, longNodeDeg: 48.33076593 },
  venus: { a: 0.72333566, e: 0.00677672, iDeg: 3.39467605, LDeg: 181.9790995, longPeriapsisDeg: 131.60246718, longNodeDeg: 76.67984255 },
  earth: { a: 1.00000261, e: 0.01671123, iDeg: -0.00001531, LDeg: 100.46457166, longPeriapsisDeg: 102.93768193, longNodeDeg: 0.0 },
  mars: { a: 1.52371034, e: 0.0933941, iDeg: 1.84969142, LDeg: -4.55343205, longPeriapsisDeg: -23.94362959, longNodeDeg: 49.55953891 },
  jupiter: { a: 5.202887, e: 0.04838624, iDeg: 1.30439695, LDeg: 34.39644051, longPeriapsisDeg: 14.72847983, longNodeDeg: 100.47390909 },
  saturn: { a: 9.53667594, e: 0.05386179, iDeg: 2.48599187, LDeg: 49.95424423, longPeriapsisDeg: 92.59887831, longNodeDeg: 113.66242448 },
  uranus: { a: 19.18916464, e: 0.04725744, iDeg: 0.77263783, LDeg: 313.23810451, longPeriapsisDeg: 170.9542763, longNodeDeg: 74.01692503 },
  neptune: { a: 30.06992276, e: 0.00859048, iDeg: 1.77004347, LDeg: -55.12002969, longPeriapsisDeg: 44.96476227, longNodeDeg: 131.78422574 },
};

/** Mean equatorial radii, km. */
const PLANET_RADIUS_KM: Record<string, number> = {
  mercury: 2439.7,
  venus: 6051.8,
  earth: 6371.0,
  mars: 3389.5,
  jupiter: 69911,
  saturn: 58232,
  uranus: 25362,
  neptune: 24622,
};

const PLANET_NAMES: Record<string, string> = {
  mercury: 'Mercury',
  venus: 'Venus',
  earth: 'Earth',
  mars: 'Mars',
  jupiter: 'Jupiter',
  saturn: 'Saturn',
  uranus: 'Uranus',
  neptune: 'Neptune',
};

export function buildPlanets(): CelestialObject[] {
  return Object.entries(PLANET_MEAN_ELEMENTS).map(([id, mean]) => ({
    id,
    name: PLANET_NAMES[id],
    kind: 'planet',
    elements: fromMeanElements({ ...mean, epochJD: J2000_JD }),
    physical: {
      radiusKm: PLANET_RADIUS_KM[id],
      diameterSource: 'measured',
    },
    shapeType: 'sphere',
  }));
}

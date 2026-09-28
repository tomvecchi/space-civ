import type { Attachment, CelestialObject } from '../src/data/CelestialObject';
import { fromMeanElements, J2000_JD, type MeanOrbitalElements } from '../src/orbital-mechanics/elements';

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

/**
 * Standard gravitational parameter (GM) per planet, km³/s² — planet-only values, not system values
 * including satellites, since these size orbits close in around the planet itself.
 *
 * The app deliberately carries no GM values (see `OrbitalElements.meanMotionRadPerDayOverride`):
 * a real moon's mean motion comes from the ephemeris it was fetched with, so nothing needed them.
 * A *synthetic* body has no ephemeris, and asking an author to hand-convert an altitude into a mean
 * motion is the kind of arithmetic that silently goes wrong — so the build does it, and this is what
 * it needs. Only consulted at build time; none of this ships.
 */
export const PLANET_GM_KM3_S2: Record<string, number> = {
  mercury: 22031.8685,
  venus: 324858.592,
  earth: 398600.4418,
  mars: 42828.3752,
  jupiter: 126686534.9,
  saturn: 37931207.8,
  uranus: 5793951.3,
  neptune: 6835100.0,
};

/**
 * Each planet's J2 — the oblateness term in its gravity field — with the equatorial radius the
 * value is referenced to. The two always travel together: J2 is dimensionless only relative to a
 * stated radius, so pairing it with the wrong one silently rescales every result.
 *
 * This is the term the rest of the app deliberately ignores (orbits here are pure two-body Kepler,
 * frozen at one epoch). It is needed at build time for exactly one thing: a sun-synchronous orbit
 * is *defined* by J2 precessing its node once per year, and that relation is what fixes the
 * inclination for a given altitude. Build-time only; none of this ships.
 */
export const PLANET_OBLATENESS: Record<string, { j2: number; referenceRadiusKm: number }> = {
  mercury: { j2: 5.03e-5, referenceRadiusKm: 2439.7 },
  venus: { j2: 4.458e-6, referenceRadiusKm: 6051.8 },
  earth: { j2: 1.08263e-3, referenceRadiusKm: 6378.137 },
  mars: { j2: 1.96045e-3, referenceRadiusKm: 3396.19 },
  jupiter: { j2: 1.4736e-2, referenceRadiusKm: 71492 },
  saturn: { j2: 1.6298e-2, referenceRadiusKm: 60268 },
  uranus: { j2: 3.343e-3, referenceRadiusKm: 25559 },
  neptune: { j2: 3.411e-3, referenceRadiusKm: 24764 },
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

/**
 * Tilt of each planet's rotation axis relative to its own orbital plane, degrees. Ring orientation
 * no longer comes from this — it uses PLANET_POLE below, which carries the direction this omits —
 * so this is now the scalar figure for display and for anything that only needs "how tipped over
 * is it". Venus's is its real retrograde value (~177°, i.e. "upside down" rather than a small
 * negative tilt).
 */
const PLANET_AXIAL_TILT_DEG: Record<string, number> = {
  mercury: 0.034,
  venus: 177.36,
  earth: 23.44,
  mars: 25.19,
  jupiter: 3.13,
  saturn: 26.73,
  uranus: 97.77,
  neptune: 28.32,
};

/**
 * Each planet's north pole direction (J2000 equatorial right ascension/declination, degrees) from
 * the IAU Working Group on Cartographic Coordinates and Rotational Elements. This — not
 * PLANET_AXIAL_TILT_DEG above — is what actually orients a planet's equator, and therefore its
 * rings: obliquity alone says how far the pole is tipped but not which way it points.
 *
 * Getting this right is what puts Saturn's rings in the same plane as its inner moons, which is
 * where they physically belong (regular satellites orbit in their primary's equatorial plane).
 * Neptune's published values carry a small periodic term in its precession angle N; these are that
 * expression evaluated at J2000, which is the only epoch this app renders.
 */
const PLANET_POLE: Record<string, { raDeg: number; decDeg: number }> = {
  mercury: { raDeg: 281.0103, decDeg: 61.4155 },
  venus: { raDeg: 272.76, decDeg: 67.16 },
  earth: { raDeg: 0.0, decDeg: 90.0 },
  mars: { raDeg: 317.269202, decDeg: 54.432516 },
  jupiter: { raDeg: 268.056595, decDeg: 64.495303 },
  saturn: { raDeg: 40.589, decDeg: 83.537 },
  uranus: { raDeg: 257.311, decDeg: -15.175 },
  neptune: { raDeg: 299.334, decDeg: 42.95 },
};

/**
 * Natural ring systems for the 4 gas giants — approximate real inner/outer radii (km from planet
 * center) for each system's visually-established "main" extent (e.g. Saturn's C-through-A rings,
 * not the very tenuous, much larger E ring), not exact literature values. Color/opacity are a
 * rough stand-in for each system's real brightness: Saturn's is bright and icy, Uranus's dark and
 * narrow, Jupiter's and Neptune's faint and dusty.
 */
const PLANET_RINGS: Record<string, Attachment[]> = {
  jupiter: [{ kind: 'ring', innerRadiusKm: 92000, outerRadiusKm: 226000, color: 0x8a7f6b, opacity: 0.06 }],
  saturn: [{ kind: 'ring', innerRadiusKm: 74500, outerRadiusKm: 140180, color: 0xcdc2a5, opacity: 0.85 }],
  uranus: [{ kind: 'ring', innerRadiusKm: 38000, outerRadiusKm: 51140, color: 0x6b6f75, opacity: 0.5 }],
  neptune: [{ kind: 'ring', innerRadiusKm: 42000, outerRadiusKm: 63000, color: 0x445566, opacity: 0.15 }],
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
    axialTiltDeg: PLANET_AXIAL_TILT_DEG[id],
    pole: PLANET_POLE[id],
    ...(PLANET_RINGS[id] ? { attachments: PLANET_RINGS[id] } : {}),
  }));
}

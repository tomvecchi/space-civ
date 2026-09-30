/**
 * Per-planet physical constants that orbits around a planet need, as opposed to orbits *of* one.
 *
 * The app deliberately carries no gravitational parameters anywhere else: every real orbit it draws
 * came with its own mean motion from the ephemeris it was fetched with (see
 * `OrbitalElements.meanMotionRadPerDayOverride`), so nothing needed them. A *synthetic* body has no
 * ephemeris, and asking an author to hand-convert an altitude into a mean motion is the kind of
 * arithmetic that silently goes wrong — so syntheticBodies.ts does it, and this is what it needs.
 */

/** Standard gravitational parameter, km³/s² — planet-only values, not system values including satellites, since these size orbits close in around the planet itself. */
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
 * This is the term the rest of the app ignores (orbits here are pure two-body Kepler, frozen at one
 * epoch). It is needed for exactly one thing: a sun-synchronous orbit is *defined* by J2 precessing
 * its node once per year, and that relation is what fixes the inclination for a given altitude.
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

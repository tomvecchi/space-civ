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

/**
 * Sidereal rotation period, seconds — the *star*-relative day, not the solar one.
 *
 * This is what a synchronous orbit matches: a body is stationary over a fixed point on the surface
 * when its orbital period equals one rotation relative to the fixed stars. Using the solar day
 * instead would put an Earth ring 115 km out of position and leave it drifting a degree a day.
 */
export const PLANET_SIDEREAL_DAY_S: Record<string, number> = {
  mercury: 5_067_031.68,
  // Retrograde, hence the sign; a synchronous orbit only needs the magnitude.
  venus: -20_996_798.4,
  earth: 86_164.0905,
  mars: 88_642.663,
  jupiter: 35_730,
  saturn: 38_362,
  uranus: -62_064,
  neptune: 57_996,
};

/**
 * Each planet's north pole, as right ascension and declination in the J2000 equatorial frame — the
 * IAU working-group values.
 *
 * Needed because an equatorial orbit is only defined relative to the planet's own equator, and this
 * app stores every element set in the *ecliptic* frame. The pole is the plane's normal, so converting
 * one to the other is `equatorialToEcliptic` of the pole's unit vector and then reading off (i, Ω) —
 * see the `synchronous` orbit kind. Earth's pole is the frame's own axis by construction, which is
 * why it comes out at exactly the 23.44° obliquity.
 */
export const PLANET_POLE_J2000_DEG: Record<string, { rightAscensionDeg: number; declinationDeg: number }> = {
  mercury: { rightAscensionDeg: 281.0103, declinationDeg: 61.4155 },
  venus: { rightAscensionDeg: 272.76, declinationDeg: 67.16 },
  earth: { rightAscensionDeg: 0, declinationDeg: 90 },
  mars: { rightAscensionDeg: 317.681, declinationDeg: 52.887 },
  jupiter: { rightAscensionDeg: 268.057, declinationDeg: 64.495 },
  saturn: { rightAscensionDeg: 40.589, declinationDeg: 83.537 },
  uranus: { rightAscensionDeg: 257.311, declinationDeg: -15.175 },
  neptune: { rightAscensionDeg: 299.36, declinationDeg: 43.46 },
};

/**
 * The **Sun's** own north pole, same IAU convention as the table above — and deliberately kept out
 * of it, since nothing that table feeds (synchronous orbits, oblateness, sidereal days) applies to
 * the Sun.
 *
 * Worth stating rather than using the ecliptic pole, because the two are 7.25° apart: the Sun's
 * rotation axis is tilted by that much relative to the plane the planets orbit in. Anything placed
 * "over the solar pole" — the statite arrays, see syntheticBodies' `statite` orbit kind — is placed
 * over *this* axis, so the array comes out visibly tipped against the ecliptic rather than
 * suspiciously square to it.
 */
export const SUN_POLE_J2000_DEG = { rightAscensionDeg: 286.13, declinationDeg: 63.87 };

/**
 * Radius of the parent's synchronous orbit, km — `∛(GM·T²/4π²)` against its *sidereal* day. 42,164 km
 * at Earth, 20,428 km at Mars.
 *
 * Shared rather than computed at each call site, because two unrelated things have to agree on it
 * exactly: the geosynchronous habitat rings (see syntheticBodies' `synchronous` orbit kind) and the
 * space elevators, whose whole point is that they reach from the equator *to that orbit*. A tether
 * ending anywhere else would be visibly wrong next to the ring it is supposed to meet.
 */
export function synchronousOrbitRadiusKm(parentId: string): number | undefined {
  const gm = PLANET_GM_KM3_S2[parentId];
  const siderealDayS = PLANET_SIDEREAL_DAY_S[parentId];
  if (gm === undefined || siderealDayS === undefined) return undefined;
  // Magnitude, so a retrograde rotator (Venus, Uranus) still gets the right distance.
  return Math.cbrt((gm * Math.abs(siderealDayS) ** 2) / (4 * Math.PI ** 2));
}

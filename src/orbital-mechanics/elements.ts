/** Julian Date of the J2000.0 epoch (2000-01-01T12:00 TT), the reference epoch for standard planetary element tables. */
export const J2000_JD = 2451545.0;

/**
 * Gaussian gravitational constant (AU^1.5 / day), used to derive heliocentric mean motion
 * from semi-major axis via n = k / a^1.5, without needing GM_sun directly.
 */
export const GAUSSIAN_GRAVITATIONAL_CONSTANT = 0.01720209895;

/**
 * Keplerian orbital elements for a two-body orbit, defined at a specific epoch. Centered on the
 * Sun for every current planet/minor-planet, but centered on a parent planet for a moon (see
 * `CelestialObject.parentId`) — the position `computePosition` returns is always relative to
 * whatever body these elements are centered on, and callers combine that with the parent's own
 * position for anything not directly orbiting the Sun.
 */
export interface OrbitalElements {
  /** Semi-major axis, AU */
  a: number;
  /** Eccentricity */
  e: number;
  /** Inclination to the ecliptic, degrees */
  iDeg: number;
  /** Longitude of ascending node, degrees */
  omDeg: number;
  /** Argument of periapsis, degrees */
  wDeg: number;
  /** Mean anomaly at epochJD, degrees */
  ma0Deg: number;
  /** Epoch at which ma0Deg is valid, Julian Date */
  epochJD: number;
  /**
   * Explicit mean motion (rad/day), used in place of deriving it from `a` via
   * `meanMotionRadPerDay` — that derivation bakes in `GAUSSIAN_GRAVITATIONAL_CONSTANT`, which is
   * the Sun's GM specifically, so it's only correct for a heliocentric orbit. A moon's mean motion
   * depends on its parent planet's (much smaller) GM instead; rather than sourcing/hardcoding
   * planetary GM values ourselves, this is set directly from the ephemeris a moon's other elements
   * came from (JPL Horizons reports mean motion directly per-satellite — see
   * data-pipeline/fetch-horizons-moons.ts), which already accounts for the real system mass.
   * Unset for anything heliocentric, where the Sun-calibrated derivation is correct as-is.
   */
  meanMotionRadPerDayOverride?: number;
}

/** Mean motion (rad/day) for a heliocentric orbit of semi-major axis `aAU`, via Kepler's third law. Wrong for a non-heliocentric orbit — see `OrbitalElements.meanMotionRadPerDayOverride`. */
export function meanMotionRadPerDay(aAU: number): number {
  return GAUSSIAN_GRAVITATIONAL_CONSTANT / Math.pow(aAU, 1.5);
}

/** This orbit's mean motion (rad/day) — `meanMotionRadPerDayOverride` if set, else derived from `a` assuming a heliocentric orbit. */
export function orbitMeanMotionRadPerDay(elements: OrbitalElements): number {
  return elements.meanMotionRadPerDayOverride ?? meanMotionRadPerDay(elements.a);
}

/** Orbital period (days) for `elements`: one full revolution at its mean motion (T = 2π / n). */
export function orbitalPeriodDays(elements: OrbitalElements): number {
  return (2 * Math.PI) / orbitMeanMotionRadPerDay(elements);
}

/**
 * Raw mean-orbital-element form used by JPL's low-precision planetary element tables
 * (mean longitude L, longitude of perihelion, longitude of ascending node — rather than
 * mean anomaly and argument of periapsis directly).
 */
export interface MeanOrbitalElements {
  a: number;
  e: number;
  iDeg: number;
  LDeg: number;
  longPeriapsisDeg: number;
  longNodeDeg: number;
  epochJD: number;
}

/** Converts JPL-table-style mean elements into the {@link OrbitalElements} form used throughout this module. */
export function fromMeanElements(raw: MeanOrbitalElements): OrbitalElements {
  return {
    a: raw.a,
    e: raw.e,
    iDeg: raw.iDeg,
    omDeg: raw.longNodeDeg,
    wDeg: raw.longPeriapsisDeg - raw.longNodeDeg,
    ma0Deg: raw.LDeg - raw.longPeriapsisDeg,
    epochJD: raw.epochJD,
  };
}

/**
 * Converts a proleptic Gregorian calendar date/time (UTC) to a Julian Date.
 * Verified against the defining identity J2000.0 = dateToJulianDate(2000, 1, 1, 12) = 2451545.0.
 */
export function dateToJulianDate(year: number, month: number, day: number, hourUTC = 12): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  const julianDayNumber =
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045;
  return julianDayNumber + (hourUTC - 12) / 24;
}

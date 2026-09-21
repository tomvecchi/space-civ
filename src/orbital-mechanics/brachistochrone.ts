import { AU_KM, type Vector3AU } from './coordinates';

/** Standard gravity, m/s² — the unit the acceleration tiers are quoted in. */
export const STANDARD_GRAVITY_M_S2 = 9.80665;

export const SPEED_OF_LIGHT_M_S = 299_792_458;

/**
 * The acceleration tiers the transit table reports, in g.
 *
 * 0.01 g is roughly what a fusion drive with a plausible power-to-mass ratio can actually sustain
 * for weeks; 0.1 g is an optimistic one; 1 g is the classic "torchship" that makes the inner system
 * feel like a commute; 10 g is frankly a cheat, included to show where the curve goes.
 */
export const BRACHISTOCHRONE_ACCELERATIONS_G = [0.01, 0.1, 1, 10];

/**
 * Above this fraction of c the Newtonian numbers would be visibly wrong, and the coordinate time,
 * ship time and Δv in a leg stop agreeing with each other — the UI flags a leg past this so the
 * three columns aren't read as if they were interchangeable.
 */
export const RELATIVISTIC_FLAG_FRACTION_C = 0.1;

export interface BrachistochroneLeg {
  accelerationG: number;
  /** Elapsed time in the solar system's frame, seconds. */
  travelTimeS: number;
  /** Elapsed time aboard the ship, seconds. Shorter than `travelTimeS`, unmeasurably so below ~0.1c. */
  shipTimeS: number;
  /**
   * Total propulsive Δv the ship must produce, m/s. This is *rapidity* (∫a dτ), not the change in
   * coordinate velocity: rapidity is what the relativistic rocket equation is linear in, so it's
   * the number a mass ratio is actually computed from, and it can legitimately exceed c. Below
   * ~0.1c the two are the same number to within a fraction of a percent.
   */
  deltaVMS: number;
  /** Speed at flip-over, the fastest the ship ever goes, m/s. */
  peakSpeedMS: number;
  peakSpeedFractionC: number;
}

/** Straight-line separation between two heliocentric positions, in AU. */
export function separationAU(a: Vector3AU, b: Vector3AU): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** `acosh(1 + k)` without the cancellation the naive form suffers for small `k` — the low-acceleration legs sit at k ≈ 1e-10, where `Math.acosh(1 + k)` has already lost half its significant digits. */
function acosh1p(k: number): number {
  return Math.log1p(k + Math.sqrt(k * (2 + k)));
}

/**
 * A flip-and-burn transit: accelerate flat out to the halfway point, flip, decelerate the rest of
 * the way, arriving at rest alongside the destination.
 *
 * Relativistic throughout (constant *proper* acceleration, i.e. constant thrust felt aboard),
 * which for everything below about 0.1c is indistinguishable from the Newtonian T = 2√(d/a) and
 * Δv = 2√(a·d) — but the 10 g tier crosses that line somewhere past a hundred AU, and the
 * Newtonian form happily reports superluminal peak speeds out there.
 *
 * Two things this deliberately doesn't model: the Sun's gravity (irrelevant next to even 0.01 g
 * except for transits that graze the inner system) and the fact that both endpoints are moving.
 * The second is the real omission — this is the separation *at the map's epoch*, so it answers
 * "how far apart are these two right now", not "what does a launch window look like".
 */
export function brachistochroneLeg(distanceM: number, accelerationG: number): BrachistochroneLeg {
  const a = accelerationG * STANDARD_GRAVITY_M_S2;
  const c = SPEED_OF_LIGHT_M_S;
  // Each half of the trip is one constant-acceleration leg; by symmetry the second is the first
  // run backwards, so everything below is computed for one half and doubled.
  const halfDistanceM = Math.max(distanceM, 0) / 2;
  const k = (a * halfDistanceM) / (c * c);

  // Hyperbolic motion: x = (c²/a)(√(1 + (at/c)²) − 1), inverted for t.
  const coordinateHalfTimeS = (c / a) * Math.sqrt(k * (2 + k));
  const properHalfTimeS = (c / a) * acosh1p(k);

  return {
    accelerationG,
    travelTimeS: 2 * coordinateHalfTimeS,
    shipTimeS: 2 * properHalfTimeS,
    deltaVMS: 2 * a * properHalfTimeS,
    peakSpeedMS: c * Math.tanh((a * properHalfTimeS) / c),
    peakSpeedFractionC: Math.tanh((a * properHalfTimeS) / c),
  };
}

/** One leg per tier in {@link BRACHISTOCHRONE_ACCELERATIONS_G}, for a separation given in AU. */
export function brachistochroneTable(distanceAU: number): BrachistochroneLeg[] {
  const distanceM = distanceAU * AU_KM * 1000;
  return BRACHISTOCHRONE_ACCELERATIONS_G.map((g) => brachistochroneLeg(distanceM, g));
}

/** Time for light to cross the same gap — the hard floor every row in the table is measured against. */
export function lightTimeS(distanceAU: number): number {
  return (distanceAU * AU_KM * 1000) / SPEED_OF_LIGHT_M_S;
}

const MINUTE_S = 60;
const HOUR_S = 3600;
const DAY_S = 86_400;
const YEAR_S = 365.25 * DAY_S;

/**
 * A duration at two significant figures in the largest unit that leaves it above 1 — these span
 * eleven orders of magnitude across the table (light-minutes to centuries), so a fixed unit would
 * be unreadable at one end or the other.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 s';
  const [value, unit] =
    seconds >= YEAR_S
      ? [seconds / YEAR_S, 'yr']
      : seconds >= DAY_S
        ? [seconds / DAY_S, 'd']
        : seconds >= HOUR_S
          ? [seconds / HOUR_S, 'h']
          : seconds >= MINUTE_S
            ? [seconds / MINUTE_S, 'min']
            : [seconds, 's'];
  const rounded = value >= 100 ? Math.round(value).toLocaleString() : value >= 10 ? value.toFixed(0) : value.toFixed(1);
  return `${rounded} ${unit}`;
}

/** Δv in km/s, or as a fraction of c once it passes the point where km/s stops conveying anything. */
export function formatDeltaV(metersPerSecond: number): string {
  const kmPerSecond = metersPerSecond / 1000;
  if (kmPerSecond >= 100_000) return `${(metersPerSecond / SPEED_OF_LIGHT_M_S).toFixed(2)} c`;
  if (kmPerSecond >= 1000) return `${Math.round(kmPerSecond).toLocaleString()} km/s`;
  return `${kmPerSecond.toFixed(kmPerSecond >= 100 ? 0 : 1)} km/s`;
}

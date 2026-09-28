import type { Vector3AU } from './coordinates';

const DEG2RAD = Math.PI / 180;

/** Mean obliquity of the ecliptic at J2000.0 (IAU 2006), degrees — the rotation between the equatorial frame IAU pole directions are published in and the ecliptic frame this app works in. */
const J2000_OBLIQUITY_DEG = 23.4392911;

/**
 * A body's north pole direction as the IAU publishes it: right ascension and declination in the
 * J2000 equatorial frame. This is the *real* orientation of a planet's equator (and therefore of
 * its ring system and its regular satellites' orbits), as opposed to the scalar obliquity, which
 * gives only how far the pole is tipped and not which way it points.
 */
export interface CelestialPole {
  raDeg: number;
  decDeg: number;
}

/**
 * Unit vector normal to an orbital plane (the specific angular momentum direction) in the same
 * heliocentric ecliptic frame `perifocalToEcliptic` uses — the standard result for a Keplerian
 * orbit of inclination `i` and ascending node `Ω`: ĥ = [sin(Ω)sin(i), -cos(Ω)sin(i), cos(i)].
 * Independent of argument of periapsis (`w`), since that only rotates the orbit's shape within
 * the plane, not the plane itself.
 */
export function orbitNormal(inclinationDeg: number, ascendingNodeDeg: number): Vector3AU {
  const i = inclinationDeg * DEG2RAD;
  const om = ascendingNodeDeg * DEG2RAD;
  return { x: Math.sin(om) * Math.sin(i), y: -Math.cos(om) * Math.sin(i), z: Math.cos(i) };
}

/**
 * Unit vector along a body's ascending node (where its orbital plane crosses the ecliptic heading
 * north) — the natural, well-defined axis to tilt a rotation axis around when only the scalar
 * obliquity is known (see `ringPlaneNormal`'s doc comment for why that's what we have).
 */
export function ascendingNodeDirection(ascendingNodeDeg: number): Vector3AU {
  const om = ascendingNodeDeg * DEG2RAD;
  return { x: Math.cos(om), y: Math.sin(om), z: 0 };
}

/**
 * Rotates a direction from the J2000 **equatorial** frame into the **ecliptic** frame this app
 * works in — a single rotation about the shared x-axis (the vernal equinox) by the obliquity.
 *
 * Needed by anything defined against a planet's equator rather than against the ecliptic: an IAU
 * pole (see `poleToEclipticNormal`), or an orbit whose inclination is quoted equatorially, as a
 * sun-synchronous orbit's is.
 */
export function equatorialToEcliptic(v: Vector3AU): Vector3AU {
  const obliquity = J2000_OBLIQUITY_DEG * DEG2RAD;
  return {
    x: v.x,
    y: v.y * Math.cos(obliquity) + v.z * Math.sin(obliquity),
    z: -v.y * Math.sin(obliquity) + v.z * Math.cos(obliquity),
  };
}

/** The inverse of {@link equatorialToEcliptic} — ecliptic back to J2000 equatorial. */
export function eclipticToEquatorial(v: Vector3AU): Vector3AU {
  const obliquity = J2000_OBLIQUITY_DEG * DEG2RAD;
  return {
    x: v.x,
    y: v.y * Math.cos(obliquity) - v.z * Math.sin(obliquity),
    z: v.y * Math.sin(obliquity) + v.z * Math.cos(obliquity),
  };
}

/**
 * Converts an IAU pole (J2000 equatorial right ascension/declination) into a unit normal in the
 * heliocentric ecliptic frame the rest of this module works in — a spherical-to-Cartesian
 * conversion followed by a rotation about the x-axis by the obliquity.
 */
export function poleToEclipticNormal(pole: CelestialPole): Vector3AU {
  const ra = pole.raDeg * DEG2RAD;
  const dec = pole.decDeg * DEG2RAD;
  return equatorialToEcliptic({
    x: Math.cos(dec) * Math.cos(ra),
    y: Math.cos(dec) * Math.sin(ra),
    z: Math.sin(dec),
  });
}

/** Rotates unit vector `v` by `angleRad` around unit axis `axis`, via Rodrigues' rotation formula. */
function rotateAroundAxis(v: Vector3AU, axis: Vector3AU, angleRad: number): Vector3AU {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dot = axis.x * v.x + axis.y * v.y + axis.z * v.z;
  const cross = {
    x: axis.y * v.z - axis.z * v.y,
    y: axis.z * v.x - axis.x * v.z,
    z: axis.x * v.y - axis.y * v.x,
  };
  return {
    x: v.x * cos + cross.x * sin + axis.x * dot * (1 - cos),
    y: v.y * cos + cross.y * sin + axis.y * dot * (1 - cos),
    z: v.z * cos + cross.z * sin + axis.z * dot * (1 - cos),
  };
}

/**
 * Unit normal for a body's equatorial/ring plane.
 *
 * Uses the body's real IAU pole when one is known, which is what every ringed planet in this
 * dataset carries. That matters for more than cosmetics: a planet's rings and its regular inner
 * satellites both lie in its equatorial plane, so any orientation that isn't the true pole puts
 * the rings visibly out of plane with the moons orbiting through them. Saturn is the clearest
 * case — its inner moons sit within 0.31° of each other, and its true pole matches that plane to
 * 0.010°.
 *
 * `axialTiltDeg` is the fallback for a body with no published pole. It tilts the orbital-plane
 * normal by the obliquity around the orbit's own line of nodes, which recovers the right *amount*
 * of tilt but not its direction — the missing second angle is the longitude of the ascending node
 * of the body's equator. For Saturn that approximation lands 25.96° away from the true pole, even
 * though it reproduces the 26.73° obliquity to within 0.01°, which is exactly the failure mode to
 * expect: right magnitude, wrong way round.
 */
export function ringPlaneNormal(
  inclinationDeg: number,
  ascendingNodeDeg: number,
  axialTiltDeg: number,
  pole?: CelestialPole,
): Vector3AU {
  if (pole) return poleToEclipticNormal(pole);
  const normal = orbitNormal(inclinationDeg, ascendingNodeDeg);
  const axis = ascendingNodeDirection(ascendingNodeDeg);
  return rotateAroundAxis(normal, axis, axialTiltDeg * DEG2RAD);
}

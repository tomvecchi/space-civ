import type { Vector3AU } from './coordinates';

const DEG2RAD = Math.PI / 180;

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
 * Unit normal for a body's equatorial/ring plane, given its orbital inclination/ascending node
 * and its axial tilt (obliquity) relative to its own orbit — derived by tilting the orbital-plane
 * normal by `axialTiltDeg` around the orbit's own ascending-node line (`ascendingNodeDirection`).
 *
 * This is a deliberate simplification, not the body's true pole direction: a real pole needs a
 * second angle (the longitude of the ascending node of the body's *equator*, i.e. which way around
 * the orbit the tilt actually points) that we don't model — real ephemerides publish it as a
 * pole right-ascension/declination pair, generally not fixed in the ecliptic frame the way this
 * function treats it. Tilting around the orbit's line of nodes is at least one well-defined,
 * consistent choice: it reliably turns a flat, wrong-looking ring into a visibly non-flat one
 * with roughly the correct *magnitude* of tilt (Uranus's near-edge-on rings still read as
 * near-edge-on), just not necessarily the real body's exact orientation at the app's epoch. Good
 * enough for a natural ring system's silhouette; revisit if a future feature needs true pole
 * accuracy (e.g. a day/night terminator that has to line up with real seasons).
 */
export function ringPlaneNormal(inclinationDeg: number, ascendingNodeDeg: number, axialTiltDeg: number): Vector3AU {
  const normal = orbitNormal(inclinationDeg, ascendingNodeDeg);
  const axis = ascendingNodeDirection(ascendingNodeDeg);
  return rotateAroundAxis(normal, axis, axialTiltDeg * DEG2RAD);
}

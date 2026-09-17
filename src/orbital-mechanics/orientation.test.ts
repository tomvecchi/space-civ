import { describe, expect, it } from 'vitest';
import type { Vector3AU } from './coordinates';
import { orbitNormal, poleToEclipticNormal, ringPlaneNormal } from './orientation';

function angleBetweenDeg(a: Vector3AU, b: Vector3AU): number {
  const dot = a.x * b.x + a.y * b.y + a.z * b.z;
  return (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;
}

/** Straight out of public/data/planets.json and moons.json. */
const SATURN = { iDeg: 2.48599187, omDeg: 113.66242448, axialTiltDeg: 26.73, pole: { raDeg: 40.589, decDeg: 83.537 } };
const URANUS = { iDeg: 0.77263783, omDeg: 74.01692503, axialTiltDeg: 97.77, pole: { raDeg: 257.311, decDeg: -15.175 } };
/** Saturn's inner regular satellites, which orbit in its equatorial plane — the same plane the rings occupy. */
const SATURN_INNER_MOONS = [
  { name: 'Mimas', iDeg: 26.993, omDeg: 172.039 },
  { name: 'Enceladus', iDeg: 28.052, omDeg: 169.507 },
  { name: 'Tethys', iDeg: 27.222, omDeg: 167.992 },
  { name: 'Dione', iDeg: 28.041, omDeg: 169.47 },
  { name: 'Rhea', iDeg: 28.242, omDeg: 168.984 },
  { name: 'Titan', iDeg: 27.718, omDeg: 169.239 },
];

describe('ring plane orientation', () => {
  /**
   * The physical fact this whole thing rests on: a planet's rings and its regular inner satellites
   * both lie in its equatorial plane, so they must be coplanar on screen. Regressing the ring
   * orientation shows up here as moons visibly orbiting out of the ring plane.
   */
  it('puts Saturn\'s rings in the same plane as its inner moons', () => {
    const ring = ringPlaneNormal(SATURN.iDeg, SATURN.omDeg, SATURN.axialTiltDeg, SATURN.pole);
    // 2°, not 0°, because these moons are not exactly coplanar in reality: Mimas carries a genuine
    // 1.574° inclination to Saturn's equator, and this reproduces it to 1.571° — an independent
    // check that the pole table and the moon ephemerides agree, since neither was derived from
    // the other.
    for (const moon of SATURN_INNER_MOONS) {
      expect(angleBetweenDeg(ring, orbitNormal(moon.iDeg, moon.omDeg))).toBeLessThan(2);
    }
  });

  it('agrees with the moons more closely than they agree with each other', () => {
    const ring = ringPlaneNormal(SATURN.iDeg, SATURN.omDeg, SATURN.axialTiltDeg, SATURN.pole);
    const moonNormals = SATURN_INNER_MOONS.map((moon) => orbitNormal(moon.iDeg, moon.omDeg));
    const worstRingOffset = Math.max(...moonNormals.map((normal) => angleBetweenDeg(ring, normal)));
    const worstMoonSpread = Math.max(
      ...moonNormals.flatMap((a) => moonNormals.map((b) => angleBetweenDeg(a, b))),
    );
    // The moons are not perfectly coplanar themselves (~1° of real spread), so the pole landing
    // inside that spread is as close as this can meaningfully get.
    expect(worstRingOffset).toBeLessThanOrEqual(worstMoonSpread);
  });

  it('keeps the obliquity fallback available but shows why it is not used', () => {
    // Same magnitude of tilt — the fallback was never wrong about how far Saturn leans...
    const fallback = ringPlaneNormal(SATURN.iDeg, SATURN.omDeg, SATURN.axialTiltDeg);
    const orbit = orbitNormal(SATURN.iDeg, SATURN.omDeg);
    expect(angleBetweenDeg(fallback, orbit)).toBeCloseTo(SATURN.axialTiltDeg, 1);
    // ...only about which way it leans, which is the entire visible bug.
    const pole = poleToEclipticNormal(SATURN.pole);
    expect(angleBetweenDeg(fallback, pole)).toBeGreaterThan(20);
  });

  it('reproduces each planet\'s obliquity from its IAU pole', () => {
    // Cross-check of two independently sourced tables: the angle between a planet's pole and its
    // orbit normal is, by definition, its axial tilt.
    //
    // Compared as an unsigned *plane* tilt, because the two tables don't share a sign convention
    // for retrograde rotators. The IAU north pole is the one lying north of the solar system's
    // invariable plane, whereas obliquity is measured to the right-hand-rule angular momentum
    // vector — and for a retrograde rotator like Uranus those point opposite ways, so its pole
    // sits 82.23° from the orbit normal against a quoted obliquity of 97.77°. The two sum to 180°
    // and describe the same plane, which is all a ring's orientation depends on.
    const planeTilt = (angle: number) => Math.min(angle, 180 - angle);
    for (const planet of [SATURN, URANUS]) {
      const tilt = angleBetweenDeg(poleToEclipticNormal(planet.pole), orbitNormal(planet.iDeg, planet.omDeg));
      expect(planeTilt(tilt)).toBeCloseTo(planeTilt(planet.axialTiltDeg), 0);
    }
  });

  it('returns unit vectors', () => {
    for (const planet of [SATURN, URANUS]) {
      const normal = poleToEclipticNormal(planet.pole);
      expect(Math.hypot(normal.x, normal.y, normal.z)).toBeCloseTo(1, 12);
    }
  });
});

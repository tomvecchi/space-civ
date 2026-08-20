import { describe, expect, it } from 'vitest';
import { dateToJulianDate, fromMeanElements, J2000_JD, meanMotionRadPerDay } from './elements';
import { computePosition, sampleOrbitPath, solveEccentricAnomaly } from './kepler';

describe('dateToJulianDate', () => {
  it('reproduces the defining J2000.0 epoch', () => {
    expect(dateToJulianDate(2000, 1, 1, 12)).toBe(J2000_JD);
  });

  it('advances by exactly one day per calendar day', () => {
    const d1 = dateToJulianDate(2526, 1, 1);
    const d2 = dateToJulianDate(2526, 1, 2);
    expect(d2 - d1).toBeCloseTo(1, 9);
  });
});

describe('solveEccentricAnomaly', () => {
  it('satisfies Kepler\'s equation for a range of eccentricities and mean anomalies', () => {
    for (const e of [0, 0.1, 0.5, 0.8, 0.95]) {
      for (const mDeg of [0, 30, 90, 145, 200, 300]) {
        const M = (mDeg * Math.PI) / 180;
        const E = solveEccentricAnomaly(M, e);
        const residual = E - e * Math.sin(E) - ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        expect(Math.abs(residual)).toBeLessThan(1e-9);
      }
    }
  });

  it('reduces to E = M for a circular orbit (e = 0)', () => {
    const M = 1.2345;
    expect(solveEccentricAnomaly(M, 0)).toBeCloseTo(M, 10);
  });
});

describe('meanMotionRadPerDay', () => {
  it('matches Earth\'s known orbital period of ~365.25 days at a = 1 AU', () => {
    const n = meanMotionRadPerDay(1);
    const periodDays = (2 * Math.PI) / n;
    expect(periodDays).toBeCloseTo(365.25, 0);
  });

  it('gives Jupiter (a ~5.20 AU) a period of roughly 11.86 years', () => {
    const n = meanMotionRadPerDay(5.2028);
    const periodYears = (2 * Math.PI) / n / 365.25;
    expect(periodYears).toBeCloseTo(11.86, 1);
  });
});

describe('computePosition', () => {
  it('places a circular, unit-radius, zero-inclination orbit at the expected point for a given mean anomaly', () => {
    const elements = fromMeanElements({
      a: 1,
      e: 0,
      iDeg: 0,
      LDeg: 90,
      longPeriapsisDeg: 0,
      longNodeDeg: 0,
      epochJD: J2000_JD,
    });
    const position = computePosition(elements, J2000_JD);
    // Mean anomaly = 90deg on a circular orbit -> true anomaly = 90deg -> (x, y) = (0, 1)
    expect(position.x).toBeCloseTo(0, 6);
    expect(position.y).toBeCloseTo(1, 6);
    expect(position.z).toBeCloseTo(0, 6);
  });

  it('reproduces Earth\'s known heliocentric position at the J2000.0 epoch', () => {
    // Standard J2000 mean elements for the Earth-Moon barycenter (Standish/JPL low-precision table).
    const earth = fromMeanElements({
      a: 1.00000261,
      e: 0.01671123,
      iDeg: -0.00001531,
      LDeg: 100.46457166,
      longPeriapsisDeg: 102.93768193,
      longNodeDeg: 0.0,
      epochJD: J2000_JD,
    });

    const position = computePosition(earth, J2000_JD);
    const radiusAU = Math.hypot(position.x, position.y, position.z);
    const longitudeDeg = ((Math.atan2(position.y, position.x) * 180) / Math.PI + 360) % 360;

    // Earth is near perihelion in early January, so radius should be a bit under 1 AU...
    expect(radiusAU).toBeGreaterThan(0.97);
    expect(radiusAU).toBeLessThan(0.99);
    // ...and its heliocentric ecliptic longitude should be close to the Sun's well-known
    // geocentric mean longitude at J2000.0 (~280.46deg) plus 180deg.
    expect(longitudeDeg).toBeCloseTo(100.46, 0);
    // Inclination is ~0 for the EM barycenter, so z should be tiny relative to x/y.
    expect(Math.abs(position.z)).toBeLessThan(0.001);
  });

  it('is periodic: position repeats after exactly one orbital period', () => {
    const elements = fromMeanElements({
      a: 2.5,
      e: 0.3,
      iDeg: 10,
      LDeg: 40,
      longPeriapsisDeg: 15,
      longNodeDeg: 200,
      epochJD: J2000_JD,
    });
    const n = meanMotionRadPerDay(elements.a);
    const periodDays = (2 * Math.PI) / n;

    const p1 = computePosition(elements, J2000_JD + 123.4);
    const p2 = computePosition(elements, J2000_JD + 123.4 + periodDays);

    expect(p2.x).toBeCloseTo(p1.x, 6);
    expect(p2.y).toBeCloseTo(p1.y, 6);
    expect(p2.z).toBeCloseTo(p1.z, 6);
  });
});

describe('sampleOrbitPath', () => {
  it('produces points all lying at distance `a` from the origin for a circular orbit', () => {
    const elements = fromMeanElements({
      a: 3,
      e: 0,
      iDeg: 25,
      LDeg: 0,
      longPeriapsisDeg: 0,
      longNodeDeg: 50,
      epochJD: J2000_JD,
    });
    const points = sampleOrbitPath(elements, 60);
    for (const p of points) {
      expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(3, 6);
    }
  });

  it('closes the loop: first and last sampled points coincide', () => {
    const elements = fromMeanElements({
      a: 1.5,
      e: 0.4,
      iDeg: 5,
      LDeg: 0,
      longPeriapsisDeg: 30,
      longNodeDeg: 60,
      epochJD: J2000_JD,
    });
    const points = sampleOrbitPath(elements, 40);
    const first = points[0];
    const last = points[points.length - 1];
    expect(last.x).toBeCloseTo(first.x, 9);
    expect(last.y).toBeCloseTo(first.y, 9);
    expect(last.z).toBeCloseTo(first.z, 9);
  });
});

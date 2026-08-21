import { orbitMeanMotionRadPerDay, type OrbitalElements } from './elements';
import { perifocalToEcliptic, type Vector3AU } from './coordinates';

const DEG2RAD = Math.PI / 180;
const TWO_PI = 2 * Math.PI;

function normalizeAngleRad(angleRad: number): number {
  let a = angleRad % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a;
}

/**
 * Solves Kepler's equation M = E - e*sin(E) for the eccentric anomaly E, via Newton-Raphson.
 * Converges to double-precision in a handful of iterations for e < ~0.95; excludes near-parabolic
 * and hyperbolic orbits (e >= 1), which are out of scope for v1 (comets excluded from the dataset).
 */
export function solveEccentricAnomaly(meanAnomalyRad: number, eccentricity: number): number {
  const M = normalizeAngleRad(meanAnomalyRad);
  let E = eccentricity < 0.8 ? M : Math.PI;
  for (let iteration = 0; iteration < 100; iteration++) {
    const delta = (E - eccentricity * Math.sin(E) - M) / (1 - eccentricity * Math.cos(E));
    E -= delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return E;
}

/**
 * Computes the ecliptic position (AU) of a body on the given orbit, at `targetEpochJD` — relative
 * to whatever `elements` is centered on (the Sun for planets/minor-planets, a parent planet for a
 * moon; see the `OrbitalElements` doc comment). `targetEpochJD` is an explicit parameter (not read
 * from a fixed constant) so a future time slider can call this every tick with a changing value —
 * no architectural change needed later.
 */
export function computePosition(elements: OrbitalElements, targetEpochJD: number): Vector3AU {
  const n = orbitMeanMotionRadPerDay(elements);
  const daysSinceEpoch = targetEpochJD - elements.epochJD;
  const meanAnomalyRad = elements.ma0Deg * DEG2RAD + n * daysSinceEpoch;

  const E = solveEccentricAnomaly(meanAnomalyRad, elements.e);

  const trueAnomaly = 2 * Math.atan2(
    Math.sqrt(1 + elements.e) * Math.sin(E / 2),
    Math.sqrt(1 - elements.e) * Math.cos(E / 2),
  );
  const radiusAU = elements.a * (1 - elements.e * Math.cos(E));

  const xPerifocal = radiusAU * Math.cos(trueAnomaly);
  const yPerifocal = radiusAU * Math.sin(trueAnomaly);

  return perifocalToEcliptic(xPerifocal, yPerifocal, elements.iDeg, elements.omDeg, elements.wDeg);
}

/**
 * Samples `segments` points around a full orbit (true anomaly 0..360deg) to build a closed path
 * for orbit-line rendering. Independent of `targetEpochJD` since the orbit's shape doesn't depend
 * on where the body currently sits along it.
 */
export function sampleOrbitPath(elements: OrbitalElements, segments = 180): Vector3AU[] {
  const points: Vector3AU[] = [];
  for (let step = 0; step <= segments; step++) {
    const trueAnomaly = (step / segments) * TWO_PI;
    const radiusAU = (elements.a * (1 - elements.e * elements.e)) / (1 + elements.e * Math.cos(trueAnomaly));
    const xPerifocal = radiusAU * Math.cos(trueAnomaly);
    const yPerifocal = radiusAU * Math.sin(trueAnomaly);
    points.push(perifocalToEcliptic(xPerifocal, yPerifocal, elements.iDeg, elements.omDeg, elements.wDeg));
  }
  return points;
}

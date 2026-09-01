/** A position in AU, in the heliocentric ecliptic J2000 frame. Deliberately not a THREE.Vector3 — this module stays framework-agnostic so it's reusable outside a Three.js scene (e.g. in the data-pipeline Node scripts). */
export interface Vector3AU {
  x: number;
  y: number;
  z: number;
}

const DEG2RAD = Math.PI / 180;

/** 1 AU in km (IAU-defined exact value) — used to display moon-around-planet distances in km, where AU reads as an awkwardly small number. */
export const AU_KM = 149_597_870.7;

export function addVectorsAU(a: Vector3AU, b: Vector3AU): Vector3AU {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

/**
 * Unit vector from a heliocentric position toward the Sun (at the origin) — the light direction
 * used for a body's analytic ring/planet shadows (see scene-map/analyticShadows.ts). The app's
 * epoch is fixed (no time animation — see MapScene), so this only ever needs computing once per
 * body, not re-derived per frame.
 */
export function sunDirectionFrom(positionAU: Vector3AU): Vector3AU {
  const length = Math.sqrt(positionAU.x * positionAU.x + positionAU.y * positionAU.y + positionAU.z * positionAU.z);
  return { x: -positionAU.x / length, y: -positionAU.y / length, z: -positionAU.z / length };
}

/**
 * Rotates a point from the orbital (perifocal) plane into the heliocentric ecliptic frame,
 * via the standard three-angle rotation R3(-om) * R1(-i) * R3(-w).
 */
export function perifocalToEcliptic(
  xPerifocal: number,
  yPerifocal: number,
  inclinationDeg: number,
  ascendingNodeDeg: number,
  argPeriapsisDeg: number,
): Vector3AU {
  const i = inclinationDeg * DEG2RAD;
  const om = ascendingNodeDeg * DEG2RAD;
  const w = argPeriapsisDeg * DEG2RAD;

  const cosOm = Math.cos(om);
  const sinOm = Math.sin(om);
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cosI = Math.cos(i);
  const sinI = Math.sin(i);

  const r11 = cosOm * cosW - sinOm * sinW * cosI;
  const r12 = -cosOm * sinW - sinOm * cosW * cosI;
  const r21 = sinOm * cosW + cosOm * sinW * cosI;
  const r22 = -sinOm * sinW + cosOm * cosW * cosI;
  const r31 = sinW * sinI;
  const r32 = cosW * sinI;

  return {
    x: r11 * xPerifocal + r12 * yPerifocal,
    y: r21 * xPerifocal + r22 * yPerifocal,
    z: r31 * xPerifocal + r32 * yPerifocal,
  };
}

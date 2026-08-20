import * as THREE from 'three';
import type { Vector3AU } from '../orbital-mechanics/coordinates';

/**
 * Maps a heliocentric ecliptic AU position (orbital-mechanics' frame, Z = ecliptic north)
 * onto Three.js's Y-up scene axes. 1 AU = 1 scene unit for now; floating-origin rebasing
 * (to handle scale/precision at extreme zoom) is introduced in a later milestone, not here.
 */
export function toSceneVector(v: Vector3AU): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.z, -v.y);
}

/** Inverse of {@link toSceneVector}: a Three.js scene-space vector back to ecliptic AU. */
export function fromSceneVector(v: THREE.Vector3): Vector3AU {
  return { x: v.x, y: -v.z, z: v.y };
}

/**
 * True heliocentric AU position -> scene-space position relative to `originAU`. The subtraction
 * happens here, in JS double precision, before the result ever becomes a (float32-backed)
 * THREE.Vector3 — that ordering is what actually fixes the precision problem: by the time Three.js
 * sees the number, it's already small (close to whatever the camera is currently focused on),
 * rather than a huge value that Three would otherwise have to combine with another huge value
 * (e.g. a group offset) in float32 and lose precision doing so.
 */
export function toSceneVectorRelative(trueAU: Vector3AU, originAU: Vector3AU): THREE.Vector3 {
  return toSceneVector({
    x: trueAU.x - originAU.x,
    y: trueAU.y - originAU.y,
    z: trueAU.z - originAU.z,
  });
}

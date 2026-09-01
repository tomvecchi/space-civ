import * as THREE from 'three';

/**
 * How much an analytically-shadowed vertex is darkened (a multiplier on the base material color,
 * applied via vertex colors) — not fully black, since a real ring/planet shadow isn't perfectly
 * opaque either (some light scatters in), and a hard black patch reads as a rendering glitch
 * rather than a shadow.
 */
export const SHADOW_DARKEN_FACTOR = 0.2;

/**
 * Whether a point (relative to a planet's center) falls in that planet's own shadow, given the
 * Sun's direction from the planet as a unit vector — a parallel-ray sphere-shadow test (the Sun
 * is effectively infinitely far away at planet-and-ring scale, so its rays are parallel rather
 * than radiating from a nearby point): the point is shadowed if the ray from it toward the Sun
 * passes within `planetRadius` of the planet's center before actually reaching the Sun. Used for
 * a ring's shadow-from-its-planet.
 */
export function isPointInSphereShadow(point: THREE.Vector3, sunDir: THREE.Vector3, planetRadius: number): boolean {
  const b = point.dot(sunDir);
  if (b >= 0) return false; // the planet is behind the point, not between it and the Sun
  const distMinSq = point.lengthSq() - b * b;
  return distMinSq < planetRadius * planetRadius;
}

/**
 * Whether a point on a planet's own surface (relative to its center) falls in the shadow of its
 * ring — parallel-ray test against the ring's flat annulus: shadowed if the ray toward the Sun
 * crosses the ring plane within the ring's inner/outer radius before actually reaching the Sun.
 * Used for a planet's shadow-from-its-own-ring (the dark band a ring casts across its planet).
 */
export function isPointInRingShadow(
  point: THREE.Vector3,
  sunDir: THREE.Vector3,
  ringNormal: THREE.Vector3,
  innerRadius: number,
  outerRadius: number,
): boolean {
  const denom = sunDir.dot(ringNormal);
  if (Math.abs(denom) < 1e-12) return false; // Sun exactly edge-on to the ring plane — no meaningful shadow band
  const t = -point.dot(ringNormal) / denom;
  if (t <= 0) return false; // the ring crossing isn't between the point and the Sun
  const crossingRadius = Math.hypot(point.x + t * sunDir.x, point.y + t * sunDir.y, point.z + t * sunDir.z);
  return crossingRadius >= innerRadius && crossingRadius <= outerRadius;
}

/**
 * Builds a per-vertex color attribute for `positionAttribute` (1,1,1 = fully lit,
 * SHADOW_DARKEN_FACTOR grey = shadowed) by testing each vertex against `isShadowed`, after
 * `toWorldPosition` maps it from raw local geometry coordinates into whatever consistent frame
 * `isShadowed` expects (e.g. scaled by a sphere's radius, or rotated by a ring mesh's own
 * orientation quaternion). Combined with the mesh's base material color via `vertexColors: true`,
 * this leaves the base color untouched everywhere outside the shadowed region — only ever computed
 * once, at construction, since the app's epoch (and so every shadow's shape) is fixed.
 */
export function buildShadowColorAttribute(
  positionAttribute: THREE.BufferAttribute,
  toWorldPosition: (localVertex: THREE.Vector3) => THREE.Vector3,
  isShadowed: (worldPosition: THREE.Vector3) => boolean,
): THREE.BufferAttribute {
  const count = positionAttribute.count;
  const colors = new Float32Array(count * 3);
  const vertex = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    vertex.fromBufferAttribute(positionAttribute, i);
    const shadowed = isShadowed(toWorldPosition(vertex));
    const value = shadowed ? SHADOW_DARKEN_FACTOR : 1;
    colors[i * 3] = value;
    colors[i * 3 + 1] = value;
    colors[i * 3 + 2] = value;
  }
  return new THREE.BufferAttribute(colors, 3);
}

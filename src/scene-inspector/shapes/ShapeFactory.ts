import * as THREE from 'three';
import type { InspectableObject } from '../../data/CelestialObject';
import { spectralTypeAppearance } from '../../data/spectralTypeColor';
import { FINE_SPHERE_SEGMENTS, planetTexture } from './planetTextures';
import { withRockSurface, type RockSurfaceOptions } from './rockSurface';

/** Fine enough for an atmosphere drawn against a perfect sphere (see FINE_SPHERE_SEGMENTS) — affordable, since the inspector shows one body at a time. */
const SPHERE_SEGMENTS = FINE_SPHERE_SEGMENTS;

/**
 * Builds the standalone 3D mesh shown in the inspector sidebar, dispatching on `shapeType`.
 * Natural bodies only: a habitat's model comes from HabitatShape.ts instead, keyed on its habitat
 * type rather than `shapeType` — so 'cylinder' | 'torus' (synthetic bodies) only ever reach this as
 * a plain sphere, for the rare synthetic body with no habitat to draw.
 *
 * 'irregular' (a minor planet or minor moon's deformed, cratered shape) falls back to a plain
 * sphere here rather than the real thing: real generation is async (a Worker round-trip — see
 * AsteroidGeometry.ts's AsteroidShapeGenerator), since it's expensive enough to want off the main
 * thread and only getting more so. This synchronous fallback exists purely as a safety net for a
 * hypothetical caller that wants *a* mesh right now and doesn't want to deal with async — the only
 * real caller, InspectorScene, uses AsteroidShapeGenerator directly instead and never hits this case.
 */
export function buildShapeMesh(object: InspectableObject): THREE.Mesh {
  switch (object.shapeType) {
    case 'sphere':
      return buildSphere(object);
    case 'spheroid':
      return buildSpheroid(object);
    case 'irregular':
    case 'cylinder':
    case 'torus':
      return buildSphere(object);
  }
}

/** The radius used to frame the inspector camera — the largest semi-axis for a spheroid. */
export function boundingRadiusKm(object: InspectableObject): number {
  if (object.physical.dimensionsKm) {
    return Math.max(...object.physical.dimensionsKm);
  }
  return object.physical.radiusKm ?? 1;
}

function buildSphere(object: InspectableObject): THREE.Mesh {
  const radiusKm = object.physical.radiusKm ?? 1;
  const geometry = new THREE.SphereGeometry(radiusKm, SPHERE_SEGMENTS, SPHERE_SEGMENTS);
  return new THREE.Mesh(geometry, buildBodyMaterial(object));
}

function buildSpheroid(object: InspectableObject): THREE.Mesh {
  const [a, b, c] = object.physical.dimensionsKm ?? [1, 1, 1];
  const geometry = new THREE.SphereGeometry(1, SPHERE_SEGMENTS, SPHERE_SEGMENTS);
  geometry.scale(a, b, c);
  return new THREE.Mesh(geometry, buildBodyMaterial(object));
}

/**
 * Exported for InspectorScene, which builds the real 'irregular' mesh itself once AsteroidShapeGenerator's async result comes back, rather than through buildShapeMesh above.
 *
 * A body with a surface map (see planetTextures.ts — Earth, and terraformed Venus and Moon) wears it. Anything else gets a flat kind-based color — fine for a planet/major moon (sphere/spheroid) or the synchronous safety-net fallback above, but NOT composition-realistic, so the real 'irregular' mesh uses buildIrregularBodyMaterial below instead.
 */
export function buildBodyMaterial(object: InspectableObject): THREE.Material {
  const map = planetTexture(object.id);
  if (map) return new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0 });
  const color = object.kind === 'minorPlanet' ? 0x8a7f6b : 0x9fb4d8;
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.05 });
}

/**
 * Material for the real, async-generated 'irregular' mesh (a minor planet/minor moon — see InspectorScene) — color, roughness, and metalness all driven by the object's spectral type (see spectralTypeColor.ts) for a composition-realistic look, e.g. grey stony/metallic inner-system material vs. dark reddish-brown outer-system tholins.
 * Its surface is cratered and boulder-strewn regolith (see rockSurface.ts), proportioned to the body by `surface`.
 */
export function buildIrregularBodyMaterial(spectralType: string, surface: RockSurfaceOptions): THREE.Material {
  const appearance = spectralTypeAppearance(spectralType);
  return withRockSurface(new THREE.MeshStandardMaterial({ color: appearance.color, roughness: appearance.roughness, metalness: appearance.metalness }), surface);
}

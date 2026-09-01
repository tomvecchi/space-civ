import * as THREE from 'three';
import type { InspectableObject } from '../../data/CelestialObject';
import { buildAsteroidGeometry, DEFAULT_ICY_SPECTRAL_TYPE } from './AsteroidGeometry';

const SPHERE_SEGMENTS = 48;

/**
 * Builds the standalone 3D mesh shown in the inspector sidebar, dispatching on `shapeType`.
 * Purely additive: a future 'cylinder' | 'torus' case (space habitats, out of v1 scope) plugs in
 * here without touching sphere/spheroid/irregular handling or anything upstream of this factory.
 */
export function buildShapeMesh(object: InspectableObject): THREE.Mesh {
  switch (object.shapeType) {
    case 'sphere':
      return buildSphere(object);
    case 'spheroid':
      return buildSpheroid(object);
    case 'irregular':
      return buildIrregularAsteroid(object);
    case 'cylinder':
    case 'torus':
      // No real v1 object uses these yet — fall back to a sphere rather than throwing.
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
  return new THREE.Mesh(geometry, makeMaterial(object));
}

function buildSpheroid(object: InspectableObject): THREE.Mesh {
  const [a, b, c] = object.physical.dimensionsKm ?? [1, 1, 1];
  const geometry = new THREE.SphereGeometry(1, SPHERE_SEGMENTS, SPHERE_SEGMENTS);
  geometry.scale(a, b, c);
  return new THREE.Mesh(geometry, makeMaterial(object));
}

function buildIrregularAsteroid(object: InspectableObject): THREE.Mesh {
  const radiusKm = boundingRadiusKm(object);
  // spectralType is undefined only for a minor moon (see MinorMoonField.getInspectableAt) — every
  // minor planet always has one, real or procedurally generated, by this point.
  const geometry = buildAsteroidGeometry(object.name, radiusKm * 2, object.physical.spectralType ?? DEFAULT_ICY_SPECTRAL_TYPE);
  geometry.scale(radiusKm, radiusKm, radiusKm);
  return new THREE.Mesh(geometry, makeMaterial(object));
}

function makeMaterial(object: InspectableObject): THREE.Material {
  const color = object.kind === 'minorPlanet' ? 0x8a7f6b : 0x9fb4d8;
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.05 });
}

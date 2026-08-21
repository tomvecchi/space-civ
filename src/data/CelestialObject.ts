import type { OrbitalElements } from '../orbital-mechanics/elements';

export type CelestialKind = 'planet' | 'moon' | 'minorPlanet';

/** How a body's shape is approximated in the inspector's 3D viewer. Additive: future kinds (space habitats -> 'cylinder' | 'torus') plug into ShapeFactory without touching this file's existing cases. */
export type ShapeType = 'sphere' | 'spheroid' | 'cylinder' | 'torus';

export interface PhysicalProperties {
  /** For shapeType 'sphere': the body's radius in km. */
  radiusKm?: number;
  /** For shapeType 'spheroid': semi-axes [a, b, c] in km. */
  dimensionsKm?: [number, number, number];
  /** Whether the size above is directly measured or estimated (e.g. from absolute magnitude + assumed albedo). */
  diameterSource: 'measured' | 'estimated';
  albedo?: number;
  /** SMASSII or Tholen taxonomic spectral type (minor planets only, and only when a survey has classified the object — see data-pipeline/reduce-sbdb.ts). */
  spectralType?: string;
}

/** Unified data model for anything that can appear on the map and be inspected: planets, moons, minor planets, and (later) fictional objects like habitats. */
export interface CelestialObject {
  id: string;
  name: string;
  kind: CelestialKind;
  elements: OrbitalElements;
  physical: PhysicalProperties;
  shapeType: ShapeType;
  /** `id` of the body this one orbits, for anything not heliocentric — currently only moons, set to their parent planet's id. `elements` is centered on this body (see OrbitalElements), and a heliocentric position needs the parent's own position added to it. Undefined for anything heliocentric (planets, minor planets). */
  parentId?: string;
}

/**
 * What the sidebar inspector actually needs: name, shape, and physical properties — never
 * orbital elements, since an object's *shape* doesn't depend on its orbit. Deliberately slimmer
 * than CelestialObject so minor planets (selected straight off the map's point cloud, where we
 * only have decoded physical arrays on hand, not full orbital elements on the main thread) don't
 * need a synthetic OrbitalElements just to satisfy the type.
 */
export interface InspectableObject {
  id: string;
  name: string;
  kind: CelestialKind;
  shapeType: ShapeType;
  physical: PhysicalProperties;
  /** Present whenever the object's orbit is known. Heliocentric for a planet/minor planet, but relative to a parent planet for a moon (see CelestialObject.parentId) — callers that display this (e.g. the inspector) branch on `kind` to show AU vs. km accordingly. */
  orbit?: OrbitalElements;
}

/**
 * One entry of public/data/minor-moons.json (see data-pipeline/build-minor-moons.ts) — every
 * satellite of a gas giant not curated into moons.json as one of the 20 "major" ones. Deliberately
 * not a CelestialObject: there are hundreds of these, rendered as a point cloud (MinorMoonField)
 * rather than individual sprites, so they don't need an `id` (buffer index serves that role, same
 * as MinorPlanetField) or a `shapeType` (always a plain sphere at this level of detail).
 */
export interface MinorMoonRecord {
  name: string;
  /** `id` of the parent planet this moon orbits — same role as CelestialObject.parentId. */
  parentId: string;
  /** Relative to the parent planet, same convention as a major moon's CelestialObject.elements. */
  elements: OrbitalElements;
  radiusKm: number;
  diameterSource: 'measured' | 'estimated';
}

export function toInspectable(object: CelestialObject): InspectableObject {
  return {
    id: object.id,
    name: object.name,
    kind: object.kind,
    shapeType: object.shapeType,
    physical: object.physical,
    orbit: object.elements,
  };
}

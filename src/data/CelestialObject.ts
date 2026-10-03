import type { Vector3AU } from '../orbital-mechanics/coordinates';
import type { OrbitalElements } from '../orbital-mechanics/elements';
import type { CelestialPole } from '../orbital-mechanics/orientation';
import type { HabitatAssignment } from './proceduralHabitat';
import { settledWorldFor, type SettledWorld } from './settledWorlds';

export type CelestialKind = 'planet' | 'moon' | 'minorPlanet' | 'synthetic';

/**
 * How a body's shape is approximated in the inspector's 3D viewer (and, for 'irregular', also the
 * main map's to-scale sphere for the selected minor planet — see SelectedBodySphere). The natural
 * body only: habitats are modelled per habitat type by HabitatShape.ts (see BodyView), so
 * 'cylinder' | 'torus' are descriptive tags on synthetic bodies rather than a rendering path.
 *  - 'irregular': a procedurally deformed, lumpy, cratered body (minor planets) — see
 *    scene-inspector/shapes/AsteroidGeometry.ts.
 */
export type ShapeType = 'sphere' | 'spheroid' | 'irregular' | 'cylinder' | 'torus';

export interface PhysicalProperties {
  /** For shapeType 'sphere': the body's radius in km. */
  radiusKm?: number;
  /** For shapeType 'spheroid': semi-axes [a, b, c] in km. */
  dimensionsKm?: [number, number, number];
  /** Whether the size above is directly measured or estimated (e.g. from absolute magnitude + assumed albedo). */
  diameterSource: 'measured' | 'estimated';
  albedo?: number;
  /**
   * SMASSII or Tholen taxonomic spectral type (minor planets only). A real survey classification
   * when one exists (see data-pipeline/reduce-sbdb.ts); otherwise a deterministic, seeded
   * procedural guess (see data/proceduralSpectralType.ts) — real surveys have classified only
   * ~0.14% of this dataset, but every minor planet needs a plausible composition signal as an
   * input into what kind of habitat it can become, so this is always populated one way or the
   * other. See `spectralTypeSource` for which.
   */
  spectralType?: string;
  /** Whether `spectralType` above is a real survey classification or a procedural guess — mirrors `diameterSource`'s measured/estimated distinction. Undefined for anything without a `spectralType` at all (planets, moons). */
  spectralTypeSource?: 'measured' | 'estimated';
}

/**
 * A natural ring system today; later, artificial megastructures (orbital rings, space elevators,
 * …) join this as new union members — see `Attachment`'s doc comment.
 */
export interface RingAttachment {
  kind: 'ring';
  innerRadiusKm: number;
  outerRadiusKm: number;
  color: number;
  opacity: number;
}

/**
 * Space elevators: tethers from the equator out to synchronous orbit, `count` of them spaced evenly
 * around the equator.
 *
 * Nothing here says how *long* one is, deliberately. A space elevator's whole definition is that it
 * reaches the synchronous orbit — that is the altitude where the tether's own weight and centrifugal
 * load balance — so the length is `synchronousOrbitRadiusKm(parent) − parent radius` and is derived
 * where it is drawn (see AttachmentFactory's `buildElevators`). Storing it would allow a tether whose
 * tip misses the geostationary habitat ring it is supposed to serve.
 */
export interface ElevatorAttachment {
  kind: 'elevator';
  /** How many, spaced evenly around the equator. */
  count: number;
}

/**
 * Anything rendered at a body's position alongside its to-scale sphere/spheroid in the main map,
 * gated by the same "zoomed in enough to resolve" visibility the sphere itself uses (see
 * PlanetSphereField, and AttachmentFactory.buildAttachmentMesh, which dispatches on `kind` the
 * same way the inspector's ShapeFactory.buildShapeMesh dispatches on `shapeType`). Additive: a
 * future megastructure kind (an orbital ring, say) is a new member of this union plus a new case in
 * that factory — nothing upstream (CelestialObject, PlanetSphereField) needs to change. The space
 * elevators above were added exactly that way.
 */
export type Attachment = RingAttachment | ElevatorAttachment;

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
  /** Natural ring systems today, later artificial megastructures too — see the `Attachment` union. */
  attachments?: Attachment[];
  /**
   * Tilt of this body's rotation axis relative to its own orbital plane, degrees. A scalar: it
   * says how far the pole is tipped, not which way it points, so it is only a fallback for
   * orienting rings — `pole` below is what actually does that.
   */
  axialTiltDeg?: number;
  /**
   * The body's true north pole (IAU J2000 right ascension/declination), which fixes the
   * orientation of its equatorial plane and hence its ring system — see `ringPlaneNormal`. Present
   * for all planets; absent for anything with no published pole, which falls back to `axialTiltDeg`.
   */
  pole?: CelestialPole;
  /**
   * The hand-authored habitat for a `kind: 'synthetic'` body (see data-pipeline/build-synthetic-bodies.ts)
   * — a complete {@link HabitatDesign} stated outright rather than rolled by `proceduralHabitat.ts`'s
   * asteroid-derived generation, since a synthetic body (an L5 torus, a Dyson swarm collector) has
   * no host asteroid to derive one from. It is the *same record* a generated habitat carries, which
   * is what makes the two indistinguishable downstream: `habitatRows` renders either identically,
   * so an authored body can't end up with a different set of rows. Undefined for every other kind.
   * Mutually exclusive with `settledWorldFor(id)`, same as `InspectableObject.habitat` vs.
   * `.settlement` — see `toInspectable`.
   */
  authoredHabitat?: HabitatAssignment;
  /**
   * This body holds a fixed position instead of orbiting, so its `elements` are a **placement
   * device, not a trajectory** — the circular element set that happens to evaluate to the right
   * point at the app's fixed epoch, nothing more. Set by the `statite` orbit kind (see
   * syntheticBodies.ts), whose sails hover on sunlight pressure.
   *
   * Everything that would otherwise present those elements as an orbit checks this first: the
   * selected-orbit loop (MapScene) and the inspector's orbit block, which would otherwise quote a
   * periapsis, an eccentricity and above all a period that the body does not have. Position itself
   * is unaffected — `computePosition` is still how the body gets placed.
   */
  hovers?: boolean;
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
  /** Present whenever the object's orbit is known. Heliocentric for a planet/minor planet, but relative to a parent planet for a moon (see CelestialObject.parentId) — callers that display this (e.g. the inspector) branch on `parentId` to show AU vs. km accordingly. */
  orbit?: OrbitalElements;
  /** Mirrors `CelestialObject.parentId` — present when `orbit` above is parent-relative rather than heliocentric (a moon, or a `kind: 'synthetic'` body built the same way), so a caller doesn't need to special-case `kind` to tell the two apart. */
  parentId?: string;
  /** Mirrors `CelestialObject.hovers` — when set, `orbit` above is a placement device rather than a trajectory, and must not be presented as an orbit. */
  hovers?: boolean;
  /**
   * What this object became in the settled solar system, and how big it ended up — a deterministic
   * procedural assignment (see data/proceduralHabitat.ts), generated on demand for the one object
   * being inspected rather than stored for ~1.5M of them, exactly like `spectralType`. Minor
   * planets only; planets and moons have none.
   */
  habitat?: HabitatAssignment;
  /**
   * Hand-authored settlement, for the planets and major moons only — see data/settledWorlds.ts.
   * Mutually exclusive with `habitat` in practice: a body either gets a procedural habitat roll
   * (minor planets and minor moons) or an authored population, never both.
   */
  settlement?: SettledWorld;
  /**
   * Where this object actually is at the map's (fixed) epoch, heliocentric AU — absolute even for
   * a moon, unlike `orbit`, which is parent-relative for one. Attached by whoever resolved the
   * selection (see MapScene.handleClick), because that's the only place the position is already
   * known: the sidebar has no way to derive it for a moon, whose elements alone don't say where
   * its planet was. Feeds the two-object transit readout (orbital-mechanics/brachistochrone.ts).
   */
  heliocentricPositionAU?: Vector3AU;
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
    parentId: object.parentId,
    hovers: object.hovers,
    habitat: object.authoredHabitat,
    settlement: object.authoredHabitat ? undefined : settledWorldFor(object.id),
  };
}

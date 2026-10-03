import * as THREE from 'three';
import type { CelestialObject, InspectableObject, MinorMoonRecord } from '../data/CelestialObject';
import { addVectorsAU, type Vector3AU } from '../orbital-mechanics/coordinates';
import type { OrbitalElements } from '../orbital-mechanics/elements';
import { computePosition } from '../orbital-mechanics/kepler';
import { minorMoonHabitat } from '../data/minorMoonHabitat';
import { toSceneVectorRelative } from './coordinateFrame';
import { makeSoftPointTexture } from './markers';
import { PLANET_COLORS } from './planetColors';

// Deliberately not 'minor-moon-': MinorPlanetField's id prefix is 'minor-', which is itself a
// string-prefix of 'minor-moon-' — every minor-moon id would *also* satisfy
// `id.startsWith('minor-')`, making minorPlanetIndexFromId silently return NaN (not null, so
// `!== null` checks pass) for every minor moon and hijack its selection before
// minorMoonIndexFromId ever ran. No hyphen after "minor" here avoids that collision outright.
const MINOR_MOON_ID_PREFIX = 'minormoon-';

/** Extracts the point-cloud buffer index encoded in an id produced by {@link MinorMoonField.getInspectableAt}, or null if `id` isn't a minor moon's. */
export function minorMoonIndexFromId(id: string): number | null {
  if (!id.startsWith(MINOR_MOON_ID_PREFIX)) return null;
  return Number(id.slice(MINOR_MOON_ID_PREFIX.length));
}

// Constant on-screen size in CSS pixels, same sizeAttenuation:false convention as the minor-planet
// field and the planet/moon marker sprites — see markers.ts. A little bigger than a minor-planet
// dot (there are hundreds here, not millions, so there's headroom before it reads as clutter).
const POINT_SIZE_PX = 4;

// Raycasting threshold in AU, scaled by camera distance the same way the old (pre-GPU-picking)
// minor-planet field worked — a constant-pixel-size point still needs a world-space click
// tolerance that grows as the camera pulls back, since the same screen-pixel radius covers more
// AU at a distance. Tuned an order of magnitude smaller than minor planets' equivalent constants
// since minor moons live within a small fraction of an AU of their planet, not spread across the
// whole solar system — a CPU raycaster sweep over a few hundred points is instant either way, so
// (unlike MinorPlanetField) there was no need to build GPU-based picking for this dataset's scale.
const MIN_THRESHOLD_AU = 0.0002;
const MAX_THRESHOLD_AU = 0.05;
const THRESHOLD_FACTOR = 0.01;

/**
 * Renders every "minor" gas-giant moon (i.e. every satellite of Jupiter/Saturn/Uranus/Neptune not
 * curated into moons.json as one of the 20 "major" ones — see data-pipeline/build-minor-moons.ts)
 * as one GPU point cloud, colored by parent planet. Same "points only, orbit shown on selection"
 * treatment as MinorPlanetField, for the same reason: there are too many to give each one a
 * persistent marker + orbit line the way OrbitPathRenderer/PlanetMarkers do for the 20 majors.
 *
 * Positions are computed once at construction (parent's heliocentric position, from `planets`,
 * plus each moon's own parent-relative orbit) rather than re-solved per frame — the app's epoch is
 * fixed, so nothing here goes stale except on a floating-origin rebase (`updateOrigin`), same as
 * OrbitPathRenderer/PlanetMarkers.
 */
export class MinorMoonField {
  readonly points: THREE.Points;
  private geometry: THREE.BufferGeometry;
  private records: MinorMoonRecord[];
  private count: number;
  private absolutePositionsAU: Float64Array;
  private parentPositionAUById = new Map<string, Vector3AU>();
  /** The parent planet's *heliocentric* elements, kept alongside its position because a moon's habitat is decided by where its planet is, not by its own orbit around that planet — see getInspectableAt. */
  private parentElementsById = new Map<string, OrbitalElements>();

  constructor(records: MinorMoonRecord[], planets: CelestialObject[], targetEpochJD: number, pixelRatio: number) {
    this.records = records;
    this.count = records.length;

    for (const planet of planets) {
      if (planet.parentId) continue;
      this.parentPositionAUById.set(planet.id, computePosition(planet.elements, targetEpochJD));
      this.parentElementsById.set(planet.id, planet.elements);
    }

    this.absolutePositionsAU = new Float64Array(this.count * 3);
    for (let i = 0; i < this.count; i++) {
      const parentPositionAU = this.parentPositionAUById.get(records[i].parentId);
      const relativePositionAU = computePosition(records[i].elements, targetEpochJD);
      const positionAU = parentPositionAU ? addVectorsAU(parentPositionAU, relativePositionAU) : relativePositionAU;
      this.absolutePositionsAU[i * 3] = positionAU.x;
      this.absolutePositionsAU[i * 3 + 1] = positionAU.y;
      this.absolutePositionsAU[i * 3 + 2] = positionAU.z;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.buildColorAttribute(), 3));

    const material = new THREE.PointsMaterial({
      size: POINT_SIZE_PX * pixelRatio,
      sizeAttenuation: false,
      vertexColors: true,
      map: makeSoftPointTexture(),
      transparent: true,
      opacity: 0.9,
      // See SyntheticBodyField's material: no depth written, and a plain depth test against the
      // opaque spheres is what keeps these moons on the correct side of their gas giant.
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
  }

  private buildColorAttribute(): Float32Array {
    const array = new Float32Array(this.count * 3);
    const tmpColor = new THREE.Color();
    for (let i = 0; i < this.count; i++) {
      tmpColor.setHex(PLANET_COLORS[this.records[i].parentId] ?? 0xffffff);
      array[i * 3] = tmpColor.r;
      array[i * 3 + 1] = tmpColor.g;
      array[i * 3 + 2] = tmpColor.b;
    }
    return array;
  }

  /** Raycasting threshold (AU) for the current camera distance-to-focus — see the class-level comment on the threshold constants. */
  static pickingThresholdAU(cameraDistanceAU: number): number {
    return THREE.MathUtils.clamp(cameraDistanceAU * THRESHOLD_FACTOR, MIN_THRESHOLD_AU, MAX_THRESHOLD_AU);
  }

  /** Recomputes every point's scene position relative to a new floating-origin offset. Called only on rebase, not every frame. */
  updateOrigin(originAU: Vector3AU): void {
    const positionAttribute = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const array = positionAttribute.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const scenePosition = toSceneVectorRelative(
        { x: this.absolutePositionsAU[i * 3], y: this.absolutePositionsAU[i * 3 + 1], z: this.absolutePositionsAU[i * 3 + 2] },
        originAU,
      );
      array[i * 3] = scenePosition.x;
      array[i * 3 + 1] = scenePosition.y;
      array[i * 3 + 2] = scenePosition.z;
    }
    positionAttribute.needsUpdate = true;
  }

  /** True heliocentric AU position of the moon at buffer index `index` (used to re-focus the camera on click, and as one endpoint of its selected-orbit highlight). */
  getTruePositionAt(index: number): Vector3AU {
    return {
      x: this.absolutePositionsAU[index * 3],
      y: this.absolutePositionsAU[index * 3 + 1],
      z: this.absolutePositionsAU[index * 3 + 2],
    };
  }

  /** Parent planet's heliocentric AU position for the moon at buffer index `index` — the offset SelectedOrbitHighlight needs to place a parent-relative orbit loop correctly (see its setSelection doc comment). */
  getParentPositionAt(index: number): Vector3AU | undefined {
    return this.parentPositionAUById.get(this.records[index].parentId);
  }

  /** The moon's own orbital elements (relative to its parent), at buffer index `index` — used to draw its orbit path when selected. */
  getOrbitalElementsAt(index: number): OrbitalElements {
    return this.records[index].elements;
  }

  /** Radius in km for the moon at buffer index `index` — for SelectedBodySphere's to-scale mesh. */
  getRadiusKmAt(index: number): number {
    return this.records[index].radiusKm;
  }

  /** Stable display/seed name for the moon at buffer index `index` — for SelectedBodySphere's shape generation (see AsteroidGeometry.ts), same role as MinorPlanetField.getDesignationAt. Always defined (unlike a minor planet's, MinorMoonRecord.name isn't optional), so no fallback needed. */
  getDesignationAt(index: number): string {
    return this.records[index].name;
  }

  getInspectableAt(index: number): InspectableObject {
    const record = this.records[index];
    // Keyed off the parent planet's heliocentric orbit, not the moon's own — see minorMoonHabitat.
    const parent = this.parentElementsById.get(record.parentId);
    const habitat = parent ? minorMoonHabitat(record.name, record.radiusKm, parent) : undefined;
    return {
      id: `${MINOR_MOON_ID_PREFIX}${index}`,
      name: record.name,
      kind: 'moon',
      // 'irregular': treated the same as a minor planet — a real deformed, cratered shape (see
      // AsteroidGeometry.ts), not a plain sphere. `physical.spectralType` carries the same
      // procedural classification the habitat roll used, so the inspector and the rendered shape
      // agree on what the body is made of rather than the shape falling back to generic ice.
      shapeType: 'irregular',
      physical: {
        radiusKm: record.radiusKm,
        diameterSource: record.diameterSource,
        spectralType: habitat?.composition?.spectralType,
        spectralTypeSource: habitat ? 'estimated' : undefined,
      },
      orbit: record.elements,
      parentId: record.parentId,
      habitat,
    };
  }
}

import * as THREE from 'three';
import type { CelestialObject } from '../data/CelestialObject';
import { SYNTHETIC_ONLY_TYPES } from '../data/habitatCatalog';
import { classifyMinorPlanet, MINOR_PLANET_CATEGORY_COLOR } from '../data/minorPlanetClassification';
import type { MinorPlanetFilterState } from '../data/minorPlanetFilters';
import { addVectorsAU, type Vector3AU } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { toSceneVectorRelative } from './coordinateFrame';
import { applyScreenSpaceScale, makeCircleSprite } from './markers';
import { MOON_COLOR, PLANET_COLORS } from './planetColors';

// A constant on-screen size (see makeCircleSprite/applyScreenScale) rather than a world size —
// planet markers used to grow without bound on zoom-in, which at moon-system zoom levels made a
// single planet marker many times wider than a moon's entire orbit. Slightly larger than a
// minor-planet dot since planets are the more important reference points.
const MARKER_PIXEL_SIZE = 10;
/** Smaller than a planet marker so a moon reads as orbiting its planet rather than competing with it, but still clearly bigger than a minor-planet dot. */
const MOON_MARKER_PIXEL_SIZE = 6;
/** Same as MinorPlanetField's POINT_SIZE_PX — a synthetic body reads as part of the asteroid population, not a planet/moon-scale reference point (see markerStyleFor). */
const SYNTHETIC_MARKER_PIXEL_SIZE = 3;
/** Same grey ShapeFactory's minorPlanet fallback uses — only reached if a synthetic body's `parentId` names an unknown body, which build-synthetic-bodies.ts already validates against. */
const ASTEROID_FALLBACK_COLOR = 0x8a7f6b;

/**
 * Marker color/size for one body. A synthetic body is deliberately styled like a minor planet, not
 * a planet/moon (see the class doc comment): same small point size, and colored by the same
 * dynamical category a real asteroid's default point-cloud color uses (see
 * MinorPlanetField.writeColors's 'category' mode) — classified off its own heliocentric a/e, or
 * its parent's for a parent-relative body, the same substitution minorMoonHabitat.ts makes, since
 * a tiny parent-relative orbit says nothing about where in the solar system the body actually is.
 */
function markerStyleFor(object: CelestialObject, objectsById: Map<string, CelestialObject>): { color: number; pixelSize: number } {
  if (object.kind === 'synthetic') {
    const classifyFrom = (object.parentId ? objectsById.get(object.parentId)?.elements : undefined) ?? object.elements;
    const category = classifyMinorPlanet(classifyFrom.a, classifyFrom.e);
    return { color: MINOR_PLANET_CATEGORY_COLOR[category] ?? ASTEROID_FALLBACK_COLOR, pixelSize: SYNTHETIC_MARKER_PIXEL_SIZE };
  }
  const isMoon = object.kind === 'moon';
  return {
    color: isMoon ? MOON_COLOR : (PLANET_COLORS[object.id] ?? 0xffffff),
    pixelSize: isMoon ? MOON_MARKER_PIXEL_SIZE : MARKER_PIXEL_SIZE,
  };
}

/**
 * Flat marker sprites for every planet, major moon, and synthetic body — see `markerStyleFor` for
 * why a synthetic body gets minor-planet styling rather than planet/moon styling despite living in
 * this same small-N sprite field (there's no need for a whole second GPU point-cloud/binary-buffer
 * pipeline, the one MinorPlanetField uses, just for a few hundred hand-authored objects).
 */
export class PlanetMarkers {
  readonly group = new THREE.Group();
  private spritesById = new Map<string, THREE.Sprite>();
  private objects: CelestialObject[];
  /** Ids the filter panel has excluded — tracked apart from `sprite.visible` for the reason `isPickable` gives. */
  private filteredOutIds = new Set<string>();

  constructor(objects: CelestialObject[]) {
    this.objects = objects;
    const objectsById = new Map(objects.map((object) => [object.id, object]));
    for (const object of objects) {
      const { color, pixelSize } = markerStyleFor(object, objectsById);
      // Synthetic bodies are scenery, not reference points, so they recede with distance exactly as
      // the minor-planet point cloud does — see makeCircleSprite.
      const sprite = makeCircleSprite(color, pixelSize, object.kind === 'synthetic');
      sprite.userData.celestialId = object.id;
      this.group.add(sprite);
      this.spritesById.set(object.id, sprite);
    }
  }

  /**
   * Shows or hides the synthetic bodies per the filter panel.
   *
   * Only the filters that *describe* an object apply. The size slider is deliberately not one of
   * them: its 5 km floor exists to stop a weak machine rendering 1.5M points (see
   * DEFAULT_MIN_DIAMETER_KM), which is a performance throttle rather than a statement about the
   * object, and it would hide almost every synthetic body — they run from a 250 m Bernal sphere to
   * a 16 km O'Neill. The dynamical categories are likewise skipped: these aren't minor planets, so
   * unchecking "Near-Earth Object" has no business deleting the Venus Lagrange swarm.
   */
  applySyntheticFilters(filters: MinorPlanetFilterState): void {
    const query = filters.nameQuery.trim().toLowerCase();
    for (const object of this.objects) {
      if (object.kind !== 'synthetic') continue;
      const sprite = this.spritesById.get(object.id);
      if (!sprite) continue;

      const habitatType = object.authoredHabitat?.type;
      // Megastructures answer to their own switch. A body with no habitat at all (a bare relay marker)
      // is ordinary synthetic scenery, so it follows `showSynthetic`.
      const isMegastructure = habitatType !== undefined && SYNTHETIC_ONLY_TYPES.has(habitatType);
      const passes =
        (isMegastructure ? filters.showMegastructures : filters.showSynthetic) &&
        (habitatType === undefined || filters.habitatTypes.has(habitatType)) &&
        (query === '' || object.name.toLowerCase().includes(query));
      sprite.visible = passes;
      // Recorded as well as hidden, because a click has to be able to tell this apart from the
      // sphere-takeover case — see isPickable.
      if (passes) this.filteredOutIds.delete(object.id);
      else this.filteredOutIds.add(object.id);
    }
  }

  /**
   * Whether a click that lands on this marker should select it.
   *
   * A marker can be invisible for two unrelated reasons, and only one of them means "not on the map":
   *
   *  - **Excluded by the filter panel** (`applySyntheticFilters`). It isn't drawn, so it must not be
   *    clickable either — otherwise hiding a category still leaves its objects selectable through
   *    empty space, which is what this exists to prevent. The minor-planet cloud already behaves this
   *    way by construction: its pick pass multiplies `gl_PointSize` by the same `filterMask` the
   *    visible pass uses, so a filtered point has zero pick footprint.
   *  - **Superseded by its own to-scale sphere.** Once a planet or moon is close enough to resolve,
   *    PlanetSphereField hides the flat marker and shows the real sphere (`setMarkerVisible`). The
   *    body is right there on screen — but the sphere is not in the picking list, so the hidden sprite
   *    is precisely what keeps it clickable. Reading `sprite.visible` here instead of this set would
   *    make every planet unselectable the moment you zoomed in far enough to see it properly.
   */
  isPickable(id: string): boolean {
    return !this.filteredOutIds.has(id);
  }

  /** Recomputes every marker's `sprite.scale` for the current camera FOV/viewport so they stay a constant on-screen size — see `screenSpaceScaleFactor`. Call on resize and once at startup, not per frame (the whole point is that it doesn't depend on camera distance). */
  applyScreenScale(scaleFactor: number): void {
    for (const sprite of this.spritesById.values()) {
      applyScreenSpaceScale(sprite, scaleFactor);
    }
  }

  /** Current scene-space position of a planet/moon marker by celestial id, or undefined if `id` doesn't name one (e.g. it's a minor planet). */
  getPositionById(id: string): THREE.Vector3 | undefined {
    return this.spritesById.get(id)?.position;
  }

  /** Shows/hides a single marker sprite by id — used by PlanetSphereField to swap the flat marker out once the real to-scale sphere is close enough to take over (and swap it back in once zoomed back out). No-op if `id` doesn't name a marker here. */
  setMarkerVisible(id: string, visible: boolean): void {
    const sprite = this.spritesById.get(id);
    if (sprite) sprite.visible = visible;
  }

  /**
   * Two passes: heliocentric bodies (planets) first, so their positions are on hand when the
   * second pass resolves each moon's position as its parent's position plus its own
   * parent-relative orbit (see `CelestialObject.parentId` and `OrbitalElements`'s class doc
   * comment) — a moon's `elements` alone only give where it is relative to its planet, not the Sun.
   */
  updatePositions(targetEpochJD: number, originAU: Vector3AU): void {
    const heliocentricPositionById = new Map<string, Vector3AU>();

    for (const object of this.objects) {
      if (object.parentId) continue;
      const positionAU = computePosition(object.elements, targetEpochJD);
      heliocentricPositionById.set(object.id, positionAU);
      this.spritesById.get(object.id)?.position.copy(toSceneVectorRelative(positionAU, originAU));
    }

    for (const object of this.objects) {
      if (!object.parentId) continue;
      const parentPositionAU = heliocentricPositionById.get(object.parentId);
      if (!parentPositionAU) continue;
      const relativePositionAU = computePosition(object.elements, targetEpochJD);
      const positionAU = addVectorsAU(parentPositionAU, relativePositionAU);
      this.spritesById.get(object.id)?.position.copy(toSceneVectorRelative(positionAU, originAU));
    }
  }
}

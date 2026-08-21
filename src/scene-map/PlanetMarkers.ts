import * as THREE from 'three';
import type { CelestialObject } from '../data/CelestialObject';
import { addVectorsAU, type Vector3AU } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { toSceneVectorRelative } from './coordinateFrame';
import { applyScreenSpaceScale, makeCircleSprite } from './markers';
import { PLANET_COLORS } from './planetColors';

/** Every major moon shares one neutral color rather than 20 hand-picked hues — the visual hierarchy that matters is Sun > planet > moon > minor planet, not per-moon identity (names/selection already disambiguate on click). Minor moons are colored by parent instead (see MinorMoonField) since there are far more of them and no persistent orbit line to help place them. */
const MOON_COLOR = 0xb8bcc4;

// A constant on-screen size (see makeCircleSprite/applyScreenScale) rather than a world size —
// planet markers used to grow without bound on zoom-in, which at moon-system zoom levels made a
// single planet marker many times wider than a moon's entire orbit. Slightly larger than a
// minor-planet dot since planets are the more important reference points.
const MARKER_PIXEL_SIZE = 10;
/** Smaller than a planet marker so a moon reads as orbiting its planet rather than competing with it, but still clearly bigger than a minor-planet dot. */
const MOON_MARKER_PIXEL_SIZE = 6;

export class PlanetMarkers {
  readonly group = new THREE.Group();
  private spritesById = new Map<string, THREE.Sprite>();
  private objects: CelestialObject[];

  constructor(objects: CelestialObject[]) {
    this.objects = objects;
    for (const object of objects) {
      const isMoon = object.kind === 'moon';
      const color = isMoon ? MOON_COLOR : (PLANET_COLORS[object.id] ?? 0xffffff);
      const pixelSize = isMoon ? MOON_MARKER_PIXEL_SIZE : MARKER_PIXEL_SIZE;
      const sprite = makeCircleSprite(color, pixelSize);
      sprite.userData.celestialId = object.id;
      this.group.add(sprite);
      this.spritesById.set(object.id, sprite);
    }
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

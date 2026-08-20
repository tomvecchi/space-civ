import * as THREE from 'three';
import type { CelestialObject } from '../data/CelestialObject';
import type { Vector3AU } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { toSceneVectorRelative } from './coordinateFrame';
import { applyScreenSpaceScale, makeCircleSprite } from './markers';

const PLANET_COLORS: Record<string, number> = {
  mercury: 0x9b9b9b,
  venus: 0xd9c27a,
  earth: 0x5b9bd5,
  mars: 0xc1440e,
  jupiter: 0xd8ae70,
  saturn: 0xe3cfa3,
  uranus: 0x9fd8e0,
  neptune: 0x4f6fdd,
};

// A constant on-screen size (see makeCircleSprite/applyScreenScale) rather than a world size —
// planet markers used to grow without bound on zoom-in, which at moon-system zoom levels made a
// single planet marker many times wider than a moon's entire orbit. Slightly larger than a
// minor-planet dot since planets are the more important reference points.
const MARKER_PIXEL_SIZE = 10;

export class PlanetMarkers {
  readonly group = new THREE.Group();
  private spritesById = new Map<string, THREE.Sprite>();
  private objects: CelestialObject[];

  constructor(objects: CelestialObject[]) {
    this.objects = objects;
    for (const object of objects) {
      const sprite = makeCircleSprite(PLANET_COLORS[object.id] ?? 0xffffff, MARKER_PIXEL_SIZE);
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

  updatePositions(targetEpochJD: number, originAU: Vector3AU): void {
    for (const object of this.objects) {
      const sprite = this.spritesById.get(object.id);
      if (!sprite) continue;
      const positionAU = computePosition(object.elements, targetEpochJD);
      sprite.position.copy(toSceneVectorRelative(positionAU, originAU));
    }
  }
}

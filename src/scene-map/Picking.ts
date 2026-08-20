import * as THREE from 'three';
import type { CelestialObject, InspectableObject } from '../data/CelestialObject';
import { toInspectable } from '../data/CelestialObject';
import type { MinorPlanetField } from './MinorPlanetField';
import type { PlanetMarkers } from './PlanetMarkers';

export interface PickResult {
  inspectable: InspectableObject;
  /** Scene-space position of the hit, for re-focusing the camera. */
  scenePosition: THREE.Vector3;
}

/**
 * Resolves a pointer click against both the planet/moon marker sprites and the minor-planet point
 * cloud, resolving a hit back to an InspectableObject. Planet markers are checked first via a CPU
 * `Raycaster` sweep — there are only a handful of them, so an O(count) sweep is trivial regardless
 * of dataset size. The minor-planet field is checked via GPU picking instead (see
 * MinorPlanetField.pickAt) — at up to ~1.5M points a CPU raycast over the whole point cloud is the
 * one thing here that would actually scale badly with dataset size.
 */
export class Picking {
  private raycaster = new THREE.Raycaster();

  pick(
    renderer: THREE.WebGLRenderer,
    ndc: THREE.Vector2,
    canvasPx: THREE.Vector2,
    camera: THREE.PerspectiveCamera,
    planets: CelestialObject[],
    planetMarkers: PlanetMarkers,
    minorPlanetField: MinorPlanetField | undefined,
  ): PickResult | null {
    this.raycaster.setFromCamera(ndc, camera);

    const spriteHits = this.raycaster.intersectObjects(planetMarkers.group.children, false);
    if (spriteHits.length > 0) {
      const hit = spriteHits[0];
      const id = hit.object.userData.celestialId as string | undefined;
      const object = planets.find((p) => p.id === id);
      if (object) {
        return { inspectable: toInspectable(object), scenePosition: hit.object.position.clone() };
      }
    }

    if (minorPlanetField) {
      const index = minorPlanetField.pickAt(renderer, camera, canvasPx.x, canvasPx.y);
      if (index !== null) {
        return {
          inspectable: minorPlanetField.getInspectableAt(index),
          scenePosition: minorPlanetField.getScenePositionAt(index),
        };
      }
    }

    return null;
  }
}

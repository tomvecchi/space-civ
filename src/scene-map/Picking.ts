import * as THREE from 'three';
import type { CelestialObject, InspectableObject } from '../data/CelestialObject';
import { toInspectable } from '../data/CelestialObject';
import { MinorMoonField } from './MinorMoonField';
import type { MinorPlanetField } from './MinorPlanetField';
import type { PlanetMarkers } from './PlanetMarkers';

export interface PickResult {
  inspectable: InspectableObject;
  /** Scene-space position of the hit, for re-focusing the camera. */
  scenePosition: THREE.Vector3;
}

/**
 * Resolves a pointer click against the planet/moon marker sprites, the minor-moon point cloud, and
 * the minor-planet point cloud, resolving a hit back to an InspectableObject. Planet markers are
 * checked first via a CPU `Raycaster` sweep — there are only a handful of them, so an O(count)
 * sweep is trivial regardless of dataset size. The minor-moon field also uses a CPU raycast (a few
 * hundred points, still trivial) with a distance-scaled threshold — see MinorMoonField's class
 * comment for why that dataset didn't need the GPU-based picking the minor-planet field uses (see
 * MinorPlanetField.pickAt): at up to ~1.5M points a CPU raycast over the whole point cloud is the
 * one thing here that would actually scale badly with dataset size, but minor moons are nowhere
 * near that.
 */
export class Picking {
  private raycaster = new THREE.Raycaster();

  pick(
    renderer: THREE.WebGLRenderer,
    ndc: THREE.Vector2,
    canvasPx: THREE.Vector2,
    camera: THREE.PerspectiveCamera,
    cameraDistanceAU: number,
    celestialBodies: CelestialObject[],
    planetMarkers: PlanetMarkers,
    minorMoonField: MinorMoonField | undefined,
    minorPlanetField: MinorPlanetField | undefined,
  ): PickResult | null {
    this.raycaster.setFromCamera(ndc, camera);

    const spriteHits = this.raycaster.intersectObjects(planetMarkers.group.children, false);
    if (spriteHits.length > 0) {
      const hit = spriteHits[0];
      const id = hit.object.userData.celestialId as string | undefined;
      const object = celestialBodies.find((p) => p.id === id);
      if (object) {
        return { inspectable: toInspectable(object), scenePosition: hit.object.position.clone() };
      }
    }

    if (minorMoonField) {
      this.raycaster.params.Points = { threshold: MinorMoonField.pickingThresholdAU(cameraDistanceAU) };
      const moonHits = this.raycaster.intersectObject(minorMoonField.points, false);
      if (moonHits.length > 0 && moonHits[0].index !== undefined) {
        const index = moonHits[0].index;
        return { inspectable: minorMoonField.getInspectableAt(index), scenePosition: moonHits[0].point.clone() };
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

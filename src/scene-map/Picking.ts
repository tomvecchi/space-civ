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
 *
 * `fogNear`/`fogFar` (the scene's *current* scene.fog range) are threaded through to
 * `minorPlanetField.pickAt` so a heavily fogged, barely-visible point can't win picking over a
 * clearly-visible one nearer the click just because it happens to render at the same on-screen
 * pixel size (see FOG_PICK_DISCARD_THRESHOLD in MinorPlanetField.ts) — planet markers and minor
 * moons don't need this: markers are only a handful of always-legible reference points, and minor
 * moons are clustered near their own planet rather than spread across the whole solar system, so
 * the "a distant, greyed-out point steals a click meant for a nearby bright one" failure mode this
 * fixes doesn't really arise for either.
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
    fogNear: number,
    fogFar: number,
  ): PickResult | null {
    this.raycaster.setFromCamera(ndc, camera);

    // Every hit in distance order, not just the nearest, and each one checked against
    // `isPickable`. Three.js's raycaster tests only `layers` and never `visible`, so a marker the
    // filter panel has hidden is still a solid click target unless it is skipped here — and taking
    // only `spriteHits[0]` would let a hidden marker in front swallow a click meant for a visible one
    // behind it, which is exactly what happens in a Lagrange swarm.
    const spriteHits = this.raycaster.intersectObjects(planetMarkers.group.children, false);
    for (const hit of spriteHits) {
      const id = hit.object.userData.celestialId as string | undefined;
      if (id === undefined || !planetMarkers.isPickable(id)) continue;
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
      const index = minorPlanetField.pickAt(renderer, camera, canvasPx.x, canvasPx.y, fogNear, fogFar);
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

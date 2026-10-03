import * as THREE from 'three';
import type { CelestialObject, InspectableObject } from '../data/CelestialObject';
import { toInspectable } from '../data/CelestialObject';
import { MinorMoonField } from './MinorMoonField';
import type { MinorPlanetField } from './MinorPlanetField';
import type { PlanetMarkers } from './PlanetMarkers';
import type { SyntheticBodyField } from './SyntheticBodyField';
import { toSceneVectorRelative } from './coordinateFrame';
import type { Vector3AU } from '../orbital-mechanics/coordinates';

export interface PickResult {
  inspectable: InspectableObject;
  /** Scene-space position of the hit, for re-focusing the camera. */
  scenePosition: THREE.Vector3;
}

/**
 * Resolves a pointer click against the planet/moon marker sprites and the three point clouds —
 * minor moons, synthetic bodies and minor planets — resolving a hit back to an InspectableObject. Planet markers are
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
    syntheticField: SyntheticBodyField | undefined,
    /** The floating-origin offset, for turning a synthetic body's true AU position into a scene one. */
    originAU: Vector3AU,
    fogNear: number,
    fogFar: number,
  ): PickResult | null {
    this.raycaster.setFromCamera(ndc, camera);

    // Nearest sprite wins outright: every marker in this field is a planet or major moon, all of
    // them always pickable. (They can be *invisible* — PlanetSphereField hides a marker once its
    // to-scale sphere takes over — but the body is still there to be clicked, and three.js's
    // raycaster ignores `visible` anyway, which is what makes that work.)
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

    // Synthetic bodies before minor planets: there are three orders of magnitude fewer of them and
    // they are deliberately placed, so a click near one is much more likely to have meant it. Both
    // are GPU id-buffer picks, so each pass returns its own nearest and the first non-null wins —
    // the same precedence the minor-moon pass above already has over this one.
    if (syntheticField) {
      const index = syntheticField.pickAt(renderer, camera, canvasPx.x, canvasPx.y, fogNear, fogFar);
      if (index !== null) {
        const object = syntheticField.objectAt(index);
        return {
          inspectable: toInspectable(object),
          scenePosition: toSceneVectorRelative(syntheticField.getTruePositionAt(index), originAU),
        };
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

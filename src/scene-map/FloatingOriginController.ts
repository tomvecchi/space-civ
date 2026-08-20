import * as THREE from 'three';
import type { Vector3AU } from '../orbital-mechanics/coordinates';
import { fromSceneVector } from './coordinateFrame';

/**
 * Tracks the true heliocentric AU position that scene-space (0,0,0) currently represents, and
 * re-zeroes it ("rebases") whenever the camera's focus has drifted far enough away that nearby
 * geometry would otherwise be expressed with large, imprecise scene coordinates. See
 * `toSceneVectorRelative` for where the actual precision fix happens; this class only owns
 * *when* to shift the origin and by how much.
 */
export class FloatingOriginController {
  private originAU: Vector3AU = { x: 0, y: 0, z: 0 };

  get origin(): Readonly<Vector3AU> {
    return this.originAU;
  }

  /**
   * If `referenceScenePosition` (typically the camera's orbit target) is farther than
   * `thresholdAU` from the current origin, shifts the origin to coincide with it and returns the
   * scene-space delta the caller must subtract from the camera position and orbit target to keep
   * the view visually unchanged. Returns null when no rebase was needed.
   */
  rebaseIfNeeded(referenceScenePosition: THREE.Vector3, thresholdAU = 8): THREE.Vector3 | null {
    if (referenceScenePosition.length() < thresholdAU) return null;

    const deltaAU = fromSceneVector(referenceScenePosition);
    this.originAU = {
      x: this.originAU.x + deltaAU.x,
      y: this.originAU.y + deltaAU.y,
      z: this.originAU.z + deltaAU.z,
    };
    return referenceScenePosition.clone();
  }
}

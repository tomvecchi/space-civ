import * as THREE from 'three';
import type { Vector3AU } from '../orbital-mechanics/coordinates';
import type { OrbitalElements } from '../orbital-mechanics/elements';
import { sampleOrbitPath } from '../orbital-mechanics/kepler';
import { toSceneVectorRelative } from './coordinateFrame';
import { applyScreenSpaceScale, makeCircleSprite } from './markers';

const HIGHLIGHT_COLOR = 0xffcc55;
// A constant on-screen size (see makeCircleSprite/applyScreenScale), sized relative to
// PlanetMarkers' MARKER_PIXEL_SIZE (10) so the highlight marker stays visibly larger than the
// dot it's drawn over regardless of zoom level.
const HIGHLIGHT_MARKER_PIXEL_SIZE = 13;
const ORBIT_SEGMENTS = 180;
const ZERO_AU: Vector3AU = { x: 0, y: 0, z: 0 };

/**
 * Highlights whichever single object is currently selected: its true elliptical orbit (sampled on
 * demand — unlike OrbitPathRenderer's fixed, always-visible lines for the curated planets, minor
 * planets are far too numerous to all get a persistent one) plus a marker sprite at its current
 * position. The marker matters because that position sits exactly on the orbit line being drawn —
 * without it, the tiny point-cloud dot for the selected object gets visually lost against its own
 * highlighted orbit.
 */
export class SelectedOrbitHighlight {
  readonly group = new THREE.Group();
  private readonly line: THREE.LineLoop;
  private readonly marker: THREE.Sprite;
  private rawPointsAU: Vector3AU[] = [];
  private truePositionAU: Vector3AU | null = null;

  constructor() {
    const material = new THREE.LineBasicMaterial({
      color: HIGHLIGHT_COLOR,
      transparent: true,
      opacity: 0.9,
      fog: false,
    });
    this.line = new THREE.LineLoop(new THREE.BufferGeometry(), material);
    this.marker = makeCircleSprite(HIGHLIGHT_COLOR, HIGHLIGHT_MARKER_PIXEL_SIZE);
    this.group.add(this.line, this.marker);
    this.group.visible = false;
  }

  /** Recomputes the marker's `sprite.scale` for the current camera FOV/viewport — see PlanetMarkers.applyScreenScale. */
  applyScreenScale(scaleFactor: number): void {
    applyScreenSpaceScale(this.marker, scaleFactor);
  }

  /**
   * Re-samples the orbit for `elements` and places the marker at `truePositionAU`, or hides both
   * when either is null (nothing selected, or the selection isn't an orbiting body).
   */
  setSelection(elements: OrbitalElements | null, truePositionAU: Vector3AU | null): void {
    if (!elements || !truePositionAU) {
      this.group.visible = false;
      this.rawPointsAU = [];
      this.truePositionAU = null;
      return;
    }

    this.rawPointsAU = sampleOrbitPath(elements, ORBIT_SEGMENTS);
    this.line.geometry.dispose();
    this.line.geometry = new THREE.BufferGeometry().setFromPoints(
      this.rawPointsAU.map((p) => toSceneVectorRelative(p, ZERO_AU)),
    );
    this.truePositionAU = truePositionAU;
    this.group.visible = true;
  }

  /** Re-projects the cached orbit shape and marker onto a new floating-origin offset. No-op while hidden. */
  updateOrigin(originAU: Vector3AU): void {
    if (!this.group.visible) return;

    const positionAttribute = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.rawPointsAU.length; i++) {
      const scenePosition = toSceneVectorRelative(this.rawPointsAU[i], originAU);
      positionAttribute.setXYZ(i, scenePosition.x, scenePosition.y, scenePosition.z);
    }
    positionAttribute.needsUpdate = true;

    if (this.truePositionAU) {
      this.marker.position.copy(toSceneVectorRelative(this.truePositionAU, originAU));
    }
  }
}

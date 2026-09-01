import * as THREE from 'three';
import { addVectorsAU, type Vector3AU } from '../orbital-mechanics/coordinates';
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
 * demand — unlike OrbitPathRenderer's fixed, always-visible lines for planets/moons, minor planets
 * are far too numerous to all get a persistent one) plus a marker sprite at its current position.
 * Also used for a selected moon even though its orbit already has a persistent (dim) line from
 * OrbitPathRenderer — with several moons' orbits overlapping around one planet, this highlight is
 * what makes it obvious which one is actually selected. The marker matters because that position
 * sits exactly on the orbit line being drawn — without it, the object itself can get visually lost
 * against its own highlighted orbit (a minor planet's point-cloud dot, or a moon marker crossing
 * the line at a shallow angle).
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
      // Same depth-fog treatment as OrbitPathRenderer's persistent lines now uses (see its
      // comment) — if the camera wanders far from whatever's currently selected, its highlighted
      // orbit fades out the same way every other reference line does, rather than staying a lone
      // crisp line deep in an otherwise fogged-out view. The marker sprite is deliberately left
      // out of this (see makeCircleSprite/markers.ts) — it's from the same "always-visible
      // reference point" family as the Sun/planet/moon markers, not the fading-with-distance one.
      fog: true,
      // Same reasoning as OrbitPathRenderer's lines: thin, often near-edge-on orbit geometry
      // flickers under the logarithmic depth buffer, and there's nothing solid in this scene for
      // it to be meaningfully occluded by anyway.
      depthTest: false,
      depthWrite: false,
    });
    this.line = new THREE.LineLoop(new THREE.BufferGeometry(), material);
    // Above OrbitPathRenderer's persistent lines (renderOrder 1) so a selected moon's highlight
    // reliably wins over its own dim always-on line instead of the two flickering against each
    // other at the exact same position; below marker sprites (999), which should stay on top.
    this.line.renderOrder = 500;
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
   * when either is null (nothing selected, or the selection isn't an orbiting body). `elements`
   * is centered on the Sun for a minor planet/planet, but on a parent planet for a moon (see
   * `OrbitalElements`'s doc comment) — pass that parent's current heliocentric position as
   * `parentPositionAU` in the moon case so the sampled orbit loop lands in the right place
   * (`truePositionAU` itself is always absolute/heliocentric regardless of kind — the caller
   * already has to compute that combination to place the marker, same as PlanetMarkers does).
   */
  setSelection(elements: OrbitalElements | null, truePositionAU: Vector3AU | null, parentPositionAU?: Vector3AU): void {
    if (!elements || !truePositionAU) {
      this.group.visible = false;
      this.rawPointsAU = [];
      this.truePositionAU = null;
      return;
    }

    const localPointsAU = sampleOrbitPath(elements, ORBIT_SEGMENTS);
    this.rawPointsAU = parentPositionAU ? localPointsAU.map((p) => addVectorsAU(p, parentPositionAU)) : localPointsAU;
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

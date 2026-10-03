import * as THREE from 'three';
import type { Vector3AU } from '../orbital-mechanics/coordinates';
import { toSceneVectorRelative } from './coordinateFrame';
import { applyScreenSpaceScale, makeCircleSprite } from './markers';

/** Cooler than SelectedOrbitHighlight's amber, so the second-of-two marker reads as a different role rather than a second primary selection. */
const LINK_COLOR = 0x6fd3ff;
/** A touch smaller than the primary highlight's 13 px, same reason. */
const LINK_MARKER_PIXEL_SIZE = 11;
/** Dash length in AU. Fixed in world units rather than screen ones, so the dashes double as a coarse ruler: at any zoom, a longer line visibly carries more of them. */
const DASH_SIZE_AU = 0.05;

/**
 * The straight line between the two objects a transit is being measured across (see
 * ui/store.ts's `comparison` and orbital-mechanics/brachistochrone.ts), plus a marker on the
 * second one.
 *
 * Dashed, and deliberately not an orbit: it's the chord the brachistochrone is flown along, which
 * is exactly the thing the sidebar's numbers describe — a solid line would read as a trajectory
 * that had been solved for, rather than the straight-line approximation it is. The marker earns
 * its place for the same reason SelectedOrbitHighlight's does: with the line's far end landing
 * somewhere in a dense point cloud, nothing else says *which* dot is the other end.
 */
export class SelectionLink {
  readonly group = new THREE.Group();
  private readonly line: THREE.Line;
  private readonly marker: THREE.Sprite;
  private endpointsAU: [Vector3AU, Vector3AU] | null = null;

  constructor() {
    const material = new THREE.LineDashedMaterial({
      color: LINK_COLOR,
      transparent: true,
      opacity: 0.85,
      dashSize: DASH_SIZE_AU,
      gapSize: DASH_SIZE_AU,
      // The one line that still opts out of depth entirely, and deliberately so — the orbit lines
      // next door now depth-test (see ORBIT_LINE_RENDER_ORDER) precisely so a planet can hide the far
      // half of a moon's orbit. This is not an orbit: it is a measurement between two bodies the user
      // explicitly picked, and a measurement that vanished behind whatever happened to lie along it
      // would be worse than one that passes through. Fog stays off for the same reason — half of it
      // fading out would make the measurement look like it had gone out of range.
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), material);
    this.line.renderOrder = 600;
    this.marker = makeCircleSprite(LINK_COLOR, LINK_MARKER_PIXEL_SIZE);
    this.group.add(this.line, this.marker);
    this.group.visible = false;
  }

  /** See PlanetMarkers.applyScreenScale. */
  applyScreenScale(scaleFactor: number): void {
    applyScreenSpaceScale(this.marker, scaleFactor);
  }

  /** Shows the link between two heliocentric positions, or hides it when either end is missing (nothing to compare against, or a field that hasn't loaded yet). */
  setEndpoints(fromAU: Vector3AU | null, toAU: Vector3AU | null, originAU: Vector3AU): void {
    this.endpointsAU = fromAU && toAU ? [fromAU, toAU] : null;
    this.group.visible = this.endpointsAU !== null;
    if (this.endpointsAU) this.updateOrigin(originAU);
  }

  /** Re-projects both endpoints onto a new floating-origin offset. No-op while hidden. */
  updateOrigin(originAU: Vector3AU): void {
    if (!this.endpointsAU) return;
    const [fromScene, toScene] = this.endpointsAU.map((p) => toSceneVectorRelative(p, originAU));
    const positionAttribute = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    positionAttribute.setXYZ(0, fromScene.x, fromScene.y, fromScene.z);
    positionAttribute.setXYZ(1, toScene.x, toScene.y, toScene.z);
    positionAttribute.needsUpdate = true;
    // LineDashedMaterial dashes by accumulated vertex distance, which Three only computes on
    // request — without this the line renders solid.
    this.line.computeLineDistances();
    this.marker.position.copy(toScene);
  }
}

import * as THREE from 'three';
import { buildAsteroidGeometry } from '../scene-inspector/shapes/AsteroidGeometry';
import { AU_KM, type Vector3AU } from '../orbital-mechanics/coordinates';
import { MIN_RESOLVED_DIAMETER_PX, projectedDiameterPx } from './apparentSize';
import { toSceneVectorRelative } from './coordinateFrame';
import { TO_SCALE_RENDER_ORDER, UNIT_SPHERE_GEOMETRY } from './toScaleRendering';

/** Identity/composition a minor planet's shape is generated from — see AsteroidGeometry.ts. Not passed for a minor moon (see setSelection), which stays a plain sphere for now. */
export interface ShapeSeed {
  identity: string;
  spectralType: string;
}

/**
 * To-scale sphere for whichever single minor planet or minor moon is currently selected — the
 * only one of either dataset ever rendered at true size. Unlike planets/major moons (a fixed
 * couple dozen bodies, several of which can be simultaneously resolvable when zoomed into a moon
 * system), minor planets/moons number in the hundreds of thousands and sit far enough apart
 * relative to their own size that resolving more than one at once essentially never happens — so
 * there's no need for anything more than a single mesh here, keeping this feature's cost
 * independent of dataset size.
 *
 * A minor planet (see `shapeSeed` in `setSelection`) gets a unique, deterministically-generated
 * irregular/cratered shape (see AsteroidGeometry.ts) — a fresh, per-selection, un-shared geometry,
 * since every asteroid's shape is unique; disposed and rebuilt on every selection change rather
 * than kept around, since only one is ever displayed at a time anyway. A minor moon (no
 * `shapeSeed`) instead reuses the shared `UNIT_SPHERE_GEOMETRY` from PlanetSphereField, same as
 * before this feature existed.
 *
 * Color is set per-selection to match whatever hue the object's point-cloud dot already used (its
 * dynamical category for a minor planet, its parent planet for a minor moon — see
 * MinorPlanetField.getColorHexAt/MinorMoonField.getColorHexAt), so the swap from point to sphere
 * is a pure size (and, for a minor planet, shape) change, never a color change.
 */
export class SelectedBodySphere {
  readonly mesh: THREE.Mesh;
  private material: THREE.MeshStandardMaterial;
  private radiusSceneUnits = 0;
  private truePositionAU: Vector3AU | null = null;
  /** The currently-assigned per-object geometry, if any — set only for a minor planet (see setSelection); disposed whenever it's replaced or cleared, unlike the shared UNIT_SPHERE_GEOMETRY. */
  private ownGeometry: THREE.BufferGeometry | null = null;

  constructor() {
    // Lit (not Basic), same roughness/metalness as PlanetSphereField and the inspector's
    // ShapeFactory, and `transparent: true` at full opacity for the same reason PlanetSphereField
    // sets it — see its constructor comment: puts this mesh in the same (transparent) render list
    // as the depthTest:false orbit lines, so TO_SCALE_RENDER_ORDER can actually put it after them.
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.05, fog: false, transparent: true });
    this.mesh = new THREE.Mesh(UNIT_SPHERE_GEOMETRY, this.material);
    this.mesh.visible = false;
    // See TO_SCALE_RENDER_ORDER's comment: orbit lines render with depthTest:false and would
    // otherwise paint over this sphere regardless of actual depth.
    this.mesh.renderOrder = TO_SCALE_RENDER_ORDER;
  }

  /**
   * Called on selection change (see MapScene.handleSelectionChange). Pass `null` for
   * `truePositionAU` to clear — nothing selected, or the new selection isn't a minor planet/minor
   * moon (planets/major moons are handled by PlanetSphereField instead, unconditionally on zoom
   * rather than on selection). Pass `shapeSeed` only for a minor planet — its presence, not `kind`,
   * is what decides whether this gets a unique deformed shape or stays the shared plain sphere.
   */
  setSelection(colorHex: number, radiusKm: number, truePositionAU: Vector3AU | null, originAU: Vector3AU, shapeSeed?: ShapeSeed): void {
    this.truePositionAU = truePositionAU;
    if (!truePositionAU) {
      this.mesh.visible = false;
      this.releaseOwnGeometry();
      return;
    }
    this.material.color.setHex(colorHex);
    this.radiusSceneUnits = radiusKm / AU_KM;
    this.mesh.scale.setScalar(this.radiusSceneUnits);
    this.mesh.position.copy(toSceneVectorRelative(truePositionAU, originAU));

    this.releaseOwnGeometry();
    if (shapeSeed) {
      this.ownGeometry = buildAsteroidGeometry(shapeSeed.identity, radiusKm * 2, shapeSeed.spectralType);
      this.mesh.geometry = this.ownGeometry;
    } else {
      this.mesh.geometry = UNIT_SPHERE_GEOMETRY;
    }
  }

  /** Disposes and clears any per-object geometry from a previous minor-planet selection — a no-op if the current geometry is the shared UNIT_SPHERE_GEOMETRY. */
  private releaseOwnGeometry(): void {
    this.ownGeometry?.dispose();
    this.ownGeometry = null;
  }

  /** Re-projects onto a new floating-origin offset. No-op while nothing's selected. */
  updateOrigin(originAU: Vector3AU): void {
    if (!this.truePositionAU) return;
    this.mesh.position.copy(toSceneVectorRelative(this.truePositionAU, originAU));
  }

  /** Cheap: exactly one distance/size check per frame, regardless of dataset size — see class comment. */
  updateVisibility(camera: THREE.PerspectiveCamera, viewportHeightPx: number): void {
    if (!this.truePositionAU) return;
    const distance = camera.position.distanceTo(this.mesh.position);
    const diameterPx = projectedDiameterPx(this.radiusSceneUnits, distance, camera.fov, viewportHeightPx);
    this.mesh.visible = diameterPx >= MIN_RESOLVED_DIAMETER_PX;
  }

  dispose(): void {
    this.material.dispose();
    this.releaseOwnGeometry();
  }
}

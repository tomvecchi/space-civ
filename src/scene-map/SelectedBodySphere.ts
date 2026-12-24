import * as THREE from 'three';
import { AsteroidShapeGenerator } from '../scene-inspector/shapes/AsteroidGeometry';
import { buildHabitatModel, type HabitatModel } from '../scene-inspector/shapes/HabitatShape';
import { regolithSeed, setRockRelief, setRockSurface, withRockSurface } from '../scene-inspector/shapes/rockSurface';
import { solidSurfaceDistance } from '../scene-inspector/surfaceFlight';
import type { SurfaceProbe } from './CameraController';
import type { BodyView } from '../data/bodyView';
import type { HabitatAssignment } from '../data/proceduralHabitat';
import { spectralTypeAppearance, type SpectralTypeAppearance } from '../data/spectralTypeColor';
import { AU_KM, type Vector3AU } from '../orbital-mechanics/coordinates';
import { MIN_RESOLVED_DIAMETER_PX, projectedDiameterPx } from './apparentSize';
import { toSceneVector, toSceneVectorRelative } from './coordinateFrame';
import { UNIT_SPHERE_GEOMETRY } from './toScaleRendering';

/**
 * How many multiples of the object's own radius the two lights sit offset from it — arbitrary
 * (only the *direction* matters for an unshadowed DirectionalLight — see class doc comment), just
 * large enough to stay clear of the mesh itself.
 */
const LIGHT_OFFSET_RADII = 4;
/** InspectorScene's keyLight.position (3, 2, 4) — the reference the fill light is placed relative to, see `sunRig`. */
const KEY_LIGHT_DIRECTION = new THREE.Vector3(3, 2, 4).normalize();
/** InspectorScene's fillLight.position (-4, -1, -2) — see `sunRig`. */
const FILL_LIGHT_DIRECTION = new THREE.Vector3(-4, -1, -2).normalize();
/** Ecliptic north in scene space (see coordinateFrame) — the "up" a torus keeps its axis on. */
const ECLIPTIC_NORTH = new THREE.Vector3(0, 1, 0);
/** How far past the object's own bounding radius the dedicated camera's `far` clip plane sits — see `render`'s doc comment. Generous since the displaced surface can bulge somewhat past radius 1 (macro bumps especially — see asteroidShapeMath.ts). */
const CAMERA_MARGIN_RADII = 4;
/**
 * `near` as a fraction of the current camera-to-object distance — see `render`'s doc comment. A
 * fixed *fraction* of distance, not a fixed offset subtracted from it (e.g. `distance - margin`):
 * an offset goes negative once the camera gets closer than `margin`, collapsing `near` to an
 * absolute epsilon floor and blowing the near:far ratio back out to the same pathological scale
 * this class exists to avoid — just triggered by zooming in *too close* instead of the object
 * being small/far, but the same underlying depth-precision collapse either way. Scaling with
 * distance instead means `near` shrinks smoothly as the camera approaches, keeping the near:far
 * ratio (and therefore depth precision at the object's own surface) roughly constant at any zoom
 * level, including when the camera ends up closer to the object than `CAMERA_MARGIN_RADII`.
 */
const CAMERA_NEAR_FRACTION = 0.05;
/**
 * But never past the camera's own orbit target, nor this share of the way to it: close in on a habitat,
 * the target is a pivot just in front of the camera (see surfaceFlight.ts), and the decks round it are
 * nearer than any share of the way to the habitat's centre — a `near` set by that distance alone cut
 * through them.
 */
const TARGET_NEAR_FRACTION = 0.01;
/** How far out from its centre anything of the body can reach, in its radii: a rock's bumps, or a habitat's bound. */
const REACH_RADII = 1.4;

/** The material's look before anything's selected, and for a natural body with no spectral type to colour it by (a synthetic body with no habitat). */
const DEFAULT_APPEARANCE: SpectralTypeAppearance = { color: 0xffffff, roughness: 0.9, metalness: 0.05 };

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
 * A minor planet or minor moon (see `shapeSeed` in `setSelection`) gets a unique, deterministically
 * generated irregular/cratered shape (see AsteroidGeometry.ts) — a fresh, per-selection, un-shared
 * geometry, since every asteroid's shape is unique. Generation runs off the main thread (see
 * AsteroidShapeGenerator) and takes a moment at this feature's resolution, so `setSelection` shows
 * the shared plain `UNIT_SPHERE_GEOMETRY` immediately (already correctly sized/positioned/colored)
 * as its own "loading" placeholder, swapping in the real shape once the worker responds — no
 * separate spinner needed here the way the inspector sidebar's viewport needs one, since this
 * mesh already reads as "a sphere, becoming detailed" rather than sitting empty.
 *
 * Color (and roughness/metalness) is set per-selection from the object's spectral type — see
 * spectralTypeColor.ts — approximating its real composition (grey stony/metallic inner-system
 * material vs. dark reddish-brown outer-system tholins), a different, deliberately unrelated
 * question from the point-cloud dot's own color (dynamical category/parent planet — see
 * MinorPlanetField.getColorHexAt/MinorMoonField.getColorHexAt), so the swap from point to sphere is
 * a genuine color change (population hue -> composition hue), on top of the size (and, once
 * generation finishes, shape) change.
 *
 * Owns a fully independent WebGLRenderer/scene/camera — deliberately NOT sharing the main map's
 * renderer, canvas, or camera at all — rendering into its own transparent, absolutely-positioned
 * canvas layered on top of the main map canvas (see MapCanvas.tsx's DOM structure and the sibling
 * CSS class). This exists to definitively rule out any possible cross-contamination from the main
 * renderer's `logarithmicDepthBuffer` context flag (which affects shader compilation for
 * *everything* rendered through that context, not just whatever camera near/far happens to be set
 * at the time), after a dedicated-but-shared-context second scene/camera (same renderer, same
 * canvas, same WebGL context, just a second `render()` call) failed to eliminate a stippled,
 * z-fighting-looking artifact near concave (crater) geometry at the limb of a selected asteroid —
 * an artifact that never appears in the inspector sidebar's completely separate renderer/canvas
 * (InspectorScene). `keyLight`/`fillLight` also mirror InspectorScene's own lighting rig (same
 * colors, intensities, no shadows) for the same reason: eliminate every possible difference from the
 * one rendering path that's never shown this bug. The one deliberate difference is direction: here
 * the key light comes from the real Sun, with the fill kept where it sits relative to the key in the
 * inspector — a habitat turned to face the Sun (see HabitatModel.orient) has to be lit from it too.
 *
 * `render()` (called once per frame from MapScene, after the main scene's own render) syncs this
 * class's own camera to the main camera's position/orientation/fov/aspect every frame — so the
 * object projects to the exact same screen position/size the main camera would put it at — but
 * gives it its own `near`/`far`, framed tightly around just this object's own bounding sphere
 * (`CAMERA_MARGIN_RADII`) rather than the main camera's, which has to cover the whole solar
 * system's ~10-order-of-magnitude zoom range (see CameraController) and so floors `far` at 10 AU
 * regardless of how small or close the selected object actually is — for a several-km asteroid a
 * few radii from the camera, that floor forces a depth-buffer near:far ratio far too coarse to
 * tell apart two points on the object's own surface.
 *
 * There's no shared depth buffer with the main canvas (a second, separate WebGL context can't
 * share one), so this can't participate in real depth-tested occlusion against the rest of the
 * solar system — it always draws on top. In practice that's never wrong: this only ever shows a
 * single to-scale object once it's zoomed in close enough to resolve (see `updateVisibility`),
 * at which point nothing else in the scene is realistically ever closer to the camera along that
 * same sightline.
 *
 * An object with a habitat (see `setSelection`) carries a second face: the habitat model (see
 * HabitatShape.ts), built synchronously at its own true size alongside `mesh` under the shared `root`.
 * `setView` flips which of the two is visible without rebuilding either, and switches the radius
 * everything else keys off, so the habitat resolves on its own size — a 3 km torus pops in far later
 * than the 50 km rock it was built from would. The model animates (a torus spins at its real rate)
 * off `render`'s per-frame call.
 */
export class SelectedBodySphere {
  /** Positioned at the body; holds `mesh` (the natural face) and the habitat model, if any. Its `visible` is the resolve check's verdict. */
  private root = new THREE.Group();
  /** The natural face — a placeholder sphere, then the generated asteroid shape. */
  readonly mesh: THREE.Mesh;
  readonly keyLight: THREE.DirectionalLight;
  readonly fillLight: THREE.DirectionalLight;
  private scene = new THREE.Scene();
  private renderer: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera();
  private material: THREE.MeshStandardMaterial;
  /** Radius of whichever face is showing — drives the mesh's scale, the lights' offset, the resolve check and the camera's depth range. */
  private radiusSceneUnits = 0;
  /** Unit vectors toward the Sun and for the fill light, from the selected body — see `sunRig`. */
  private sunDirection = KEY_LIGHT_DIRECTION.clone();
  private fillDirection = FILL_LIGHT_DIRECTION.clone();
  private naturalRadiusSceneUnits = 0;
  /** The current selection's habitat model (unit-sized, see HabitatModel) — null when it has none. */
  private habitatModel: HabitatModel | null = null;
  private view: BodyView = 'natural';
  private truePositionAU: Vector3AU | null = null;
  private shapeGenerator = new AsteroidShapeGenerator();
  /** The currently-assigned per-object geometry, if any — set only once a minor planet/minor moon's async generation resolves (see setSelection); disposed whenever it's replaced or cleared, unlike the shared UNIT_SPHERE_GEOMETRY. */
  private ownGeometry: THREE.BufferGeometry | null = null;
  /** Bumped on every setSelection() call so a since-superseded async generation (the user picked something else before the previous shape's worker round-trip finished) can recognize itself as stale and discard its result. */
  private selectionToken = 0;

  constructor(container: HTMLElement) {
    // Same renderer options as InspectorScene — see class doc comment: deliberately no
    // logarithmicDepthBuffer, matching the one rendering path that's never shown this bug.
    // \`stencil: true\` for its side effect on depth: with no stencil buffer requested, some platforms
    // (Chrome/ANGLE on Windows among them) hand back a 16-bit depth buffer, far too coarse for a
    // habitat whose parts sit a few kilometres apart a thousand kilometres from the camera — it showed
    // as surfaces flickering through one another on the Bishop ring. Asking for a stencil buffer gets a
    // combined 24-bit depth / 8-bit stencil one instead.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = 'map-canvas__selected-body-canvas';
    container.appendChild(this.renderer.domElement);

    // Lit (not Basic), same roughness/metalness as PlanetSphereField and the inspector's
    // ShapeFactory. No `transparent`/renderOrder trickery needed here (unlike before this owned
    // its own render pass): this renders in its own pass, strictly after the main scene, on its
    // own transparent canvas layered on top — see class doc comment.
    // With the inspector's regolith, in colour rather than relief (see RockSurfaceOptions.relief), pointed
    // at each body in turn as it's selected.
    this.material = withRockSurface(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.05 }), { radiusKm: 1, kmPerUnit: 1, seed: 0, relief: false });
    this.mesh = new THREE.Mesh(UNIT_SPHERE_GEOMETRY, this.material);
    this.root.add(this.mesh);
    this.root.visible = false;

    // Same color/intensity/relative-direction as InspectorScene's keyLight/fillLight — see class
    // doc comment. No castShadow anywhere here, exactly mirroring the inspector.
    this.keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    this.fillLight = new THREE.DirectionalLight(0xaeccff, 0.5);
    this.scene.add(
      this.root,
      this.keyLight,
      this.keyLight.target,
      this.fillLight,
      this.fillLight.target,
      new THREE.AmbientLight(0x404040, 0.7),
    );
  }

  /**
   * Called on selection change (see MapScene.handleSelectionChange). Pass `null` for
   * `truePositionAU` to clear — nothing selected, or the new selection isn't a minor planet/minor
   * moon (planets/major moons are handled by PlanetSphereField instead, unconditionally on zoom
   * rather than on selection). Pass `shapeSeed` only for a minor planet/minor moon — its presence,
   * not `kind`, is what decides whether this gets a unique deformed shape or stays the shared plain
   * sphere. Pass `habitat` for anything with one, with the body's `id` (which seeds its look — see
   * buildHabitatModel); which face actually shows is `setView`'s call.
   */
  setSelection(
    radiusKm: number,
    truePositionAU: Vector3AU | null,
    originAU: Vector3AU,
    shapeSeed?: ShapeSeed,
    habitat?: HabitatAssignment,
    id = '',
  ): void {
    this.truePositionAU = truePositionAU;
    const token = ++this.selectionToken;
    this.releaseOwnGeometry();
    if (!truePositionAU) {
      this.root.visible = false;
      return;
    }
    const appearance = shapeSeed ? spectralTypeAppearance(shapeSeed.spectralType) : DEFAULT_APPEARANCE;
    this.material.color.setHex(appearance.color);
    this.material.roughness = appearance.roughness;
    this.material.metalness = appearance.metalness;
    // Built at unit radius, so a unit of it is the body's radius.
    setRockSurface(this.material, { radiusKm, kmPerUnit: radiusKm, seed: regolithSeed(id), relief: false });
    this.naturalRadiusSceneUnits = radiusKm / AU_KM;
    this.mesh.scale.setScalar(this.naturalRadiusSceneUnits);
    this.sunRig(truePositionAU);
    this.habitatModel = habitat ? buildHabitatModel(habitat, radiusKm, id) : null;
    if (this.habitatModel) {
      // Its host rock, likewise in colour.
      setRockRelief(this.habitatModel.object, false);
      this.habitatModel.orient(this.sunDirection, ECLIPTIC_NORTH);
      this.habitatModel.object.scale.setScalar(this.habitatModel.boundingRadiusKm / AU_KM);
      this.root.add(this.habitatModel.object);
    }
    this.root.position.copy(toSceneVectorRelative(truePositionAU, originAU));
    // The natural face starts as the plain placeholder sphere — see class doc comment.
    this.applyView();
    if (!shapeSeed) return;

    this.shapeGenerator
      .generate(shapeSeed.identity, radiusKm * 2, shapeSeed.spectralType)
      .then((geometry) => {
        if (token !== this.selectionToken) {
          // Superseded by a newer selection before this shape's worker round-trip finished.
          geometry.dispose();
          return;
        }
        this.ownGeometry = geometry;
        // A habitat carved from this rock (a Robinson terrarium) takes its shape too.
        this.habitatModel?.setHostShape?.(geometry);
        this.applyView();
      })
      .catch((error: unknown) => {
        // Leaves the plain placeholder sphere showing — see class doc comment — rather than an
        // empty/broken mesh.
        console.error('Failed to generate asteroid shape:', error);
      });
  }

  /** Shows the natural body or the habitat — see class doc comment. Falls back to the natural body when the selection has no habitat. */
  setView(view: BodyView): void {
    this.view = view;
    if (this.truePositionAU) this.applyView();
  }

  private applyView(): void {
    const habitat = this.view === 'habitat' ? this.habitatModel : null;
    this.mesh.geometry = this.ownGeometry ?? UNIT_SPHERE_GEOMETRY;
    this.mesh.visible = !habitat;
    if (this.habitatModel) this.habitatModel.object.visible = !!habitat;
    this.radiusSceneUnits = habitat ? habitat.boundingRadiusKm / AU_KM : this.naturalRadiusSceneUnits;
    this.repositionLights();
  }

  /** Disposes and clears the per-object resources from the previous selection — the generated asteroid shape and the habitat model. Never the shared UNIT_SPHERE_GEOMETRY. */
  private releaseOwnGeometry(): void {
    this.mesh.geometry = UNIT_SPHERE_GEOMETRY;
    this.ownGeometry?.dispose();
    this.ownGeometry = null;
    if (this.habitatModel) {
      this.root.remove(this.habitatModel.object);
      this.habitatModel.dispose();
      this.habitatModel = null;
    }
  }

  /**
   * Keeps both lights offset from the mesh along the same fixed relative directions InspectorScene
   * uses (see class doc comment) — called whenever the mesh's own position changes, so the lights
   * move with it exactly like a camera-independent, object-relative rig would.
   */
  private repositionLights(): void {
    const offset = this.radiusSceneUnits * LIGHT_OFFSET_RADII;
    this.keyLight.target.position.copy(this.root.position);
    this.keyLight.position.copy(this.root.position).addScaledVector(this.sunDirection, offset);
    this.fillLight.target.position.copy(this.root.position);
    this.fillLight.position.copy(this.root.position).addScaledVector(this.fillDirection, offset);
  }

  /**
   * Points the key light from the Sun — which sits at the heliocentric origin, so the direction is
   * just the body's position reversed — and carries the fill light round with it, keeping the angle
   * between the two that the inspector's rig has. The epoch is fixed, so this only changes with the
   * selection.
   */
  private sunRig(truePositionAU: Vector3AU): void {
    this.sunDirection.copy(toSceneVector({ x: -truePositionAU.x, y: -truePositionAU.y, z: -truePositionAU.z })).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(KEY_LIGHT_DIRECTION, this.sunDirection);
    this.fillDirection.copy(FILL_LIGHT_DIRECTION).applyQuaternion(turn);
  }

  /** Re-projects onto a new floating-origin offset. No-op while nothing's selected. */
  updateOrigin(originAU: Vector3AU): void {
    if (!this.truePositionAU) return;
    this.root.position.copy(toSceneVectorRelative(this.truePositionAU, originAU));
    this.repositionLights();
  }

  /** Cheap: exactly one distance/size check per frame, regardless of dataset size — see class comment. */
  updateVisibility(camera: THREE.PerspectiveCamera, viewportHeightPx: number): void {
    if (!this.truePositionAU) return;
    const distance = camera.position.distanceTo(this.root.position);
    const diameterPx = projectedDiameterPx(this.radiusSceneUnits, distance, camera.fov, viewportHeightPx);
    this.root.visible = diameterPx >= MIN_RESOLVED_DIAMETER_PX;
  }

  /** Matches this renderer's canvas size/pixel ratio to the main map canvas — call from MapScene's own resize handler. */
  handleResize(widthPx: number, heightPx: number): void {
    if (widthPx === 0 || heightPx === 0) return;
    this.renderer.setSize(widthPx, heightPx);
    this.camera.aspect = widthPx / heightPx;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Renders this object's own scene through its own renderer/camera — call once per frame from
   * MapScene, after the main scene's own render. Syncs `camera` to `mainCamera`'s
   * position/orientation/fov every frame so the object lines up with where the main camera would
   * put it, but frames `near`/`far` tightly around this object's own bounding sphere instead of
   * inheriting `mainCamera`'s — see class doc comment for why that's the whole point of this class
   * owning a separate camera (and renderer/canvas) at all.
   */
  render(mainCamera: THREE.PerspectiveCamera, focusDistance: number): void {
    if (this.root.visible) {
      const distance = mainCamera.position.distanceTo(this.root.position);
      const margin = this.radiusSceneUnits * CAMERA_MARGIN_RADII;
      this.camera.position.copy(mainCamera.position);
      this.camera.quaternion.copy(mainCamera.quaternion);
      this.camera.fov = mainCamera.fov;
      // Well outside the body, most of the way to it; inside its reach, a share of the way to the target.
      const clearance = distance - this.radiusSceneUnits * REACH_RADII;
      this.camera.near = Math.max(clearance > 0 ? clearance * 0.9 : 0, Math.min(distance * CAMERA_NEAR_FRACTION, focusDistance * TARGET_NEAR_FRACTION), 1e-17);
      this.camera.far = distance + margin;
      this.camera.updateProjectionMatrix();
      // After the camera is placed: a model that draws detail near the camera needs to know where it is.
      this.habitatModel?.update(performance.now() / 1000, { camera: this.camera, heightPx: this.renderer.domElement.clientHeight });
    }
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * The wheel's surface to fly to (see CameraController.SurfaceProbe): whichever face is showing, when
   * it's resolved on screen — its habitat, or the rock.
   */
  readonly probe: SurfaceProbe = {
    covers: (ray) => this.root.visible && ray.intersectsSphere(new THREE.Sphere(this.root.position, this.radiusSceneUnits * REACH_RADII)),
    distance: (raycaster) => {
      this.root.updateMatrixWorld(true);
      const face = this.habitatModel?.object.visible ? this.habitatModel.object : this.mesh;
      return solidSurfaceDistance(raycaster, face);
    },
    radius: () => this.radiusSceneUnits,
  };

  dispose(): void {
    this.material.dispose();
    this.releaseOwnGeometry();
    this.shapeGenerator.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

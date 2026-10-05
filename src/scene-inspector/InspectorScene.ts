import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BodyView } from '../data/bodyView';
import type { InspectableObject } from '../data/CelestialObject';
import { AsteroidShapeGenerator, DEFAULT_ICY_SPECTRAL_TYPE } from './shapes/AsteroidGeometry';
import { buildHabitatModel, type HabitatModel } from './shapes/HabitatShape';
import { SUN_DIRECTION } from './shapes/habitats/habitatMaterials';
import { boundingRadiusKm, buildIrregularBodyMaterial, buildShapeMesh } from './shapes/ShapeFactory';

/** Camera distance as a multiple of the object's bounding radius — this is what makes framing "normalized": a 5km asteroid and a 60,000km planet both end up filling the viewport the same way. */
const FRAMING_DISTANCE_FACTOR = 3;
const DEFAULT_VIEW_DIRECTION = new THREE.Vector3(0, 0, 1);

/** One face of the inspected object, ready to show, with the radius the camera frames it on. */
interface ShownFace {
  object: THREE.Object3D;
  radiusKm: number;
  dispose(): void;
  /** The habitat model, for its animation and preferred framing — absent for a natural body. */
  model?: HabitatModel;
}

/** How close the camera may get, as a fraction of the framing distance. A habitat gets much closer than a rock: its interesting detail (a torus's tube, its windows) is a small fraction of its bounding radius. */
const MIN_DISTANCE_FRACTION = { natural: 0.2, habitat: 0.002 };
/**
 * `near` as a fraction of the camera's distance to what it's looking at. Re-fitted every frame (see
 * fitClipPlanes) rather than fixed at framing time: a habitat can be zoomed from whole-ring view down
 * to its 10 m street grid, a range no single near/far pair holds without the depth buffer collapsing.
 */
const NEAR_FRACTION = 0.01;

function naturalFace(mesh: THREE.Mesh, radiusKm: number): ShownFace {
  return {
    object: mesh,
    radiusKm,
    dispose() {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    },
  };
}

/**
 * The sidebar's standalone Three.js scene: its own renderer, camera, lights, and OrbitControls,
 * fully decoupled from the main map's camera — spinning the inspected object never touches the
 * map's view. Renders exactly one object at a time.
 *
 * An 'irregular' object (a minor planet/minor moon — see AsteroidGeometry.ts) is generated
 * asynchronously off the main thread, so `setObject` doesn't block while it's in flight;
 * `onLoadingChange` (passed to the constructor) is how the caller finds out to show a loading
 * indicator meanwhile — see InspectorSidebar.tsx. A `sphere`/`spheroid` object (planet, major
 * moon) stays synchronous, since ShapeFactory builds those instantly either way.
 *
 * `onScaleChange` reports how many km one rendered pixel covers, so the sidebar can draw a scale
 * bar over the viewport — the only cue to absolute size, given that framing is normalized and a
 * 5 km asteroid therefore looks exactly as big as Jupiter.
 *
 * An object with a habitat has two faces — its natural body and the habitat built from it — and
 * `setView` flips between them (see BodyView). The habitat model is synchronous (HabitatShape.ts).
 */
export class InspectorScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  /** Whichever of `natural`/`habitat` is currently on stage — the one the scale bar measures. */
  private shown?: ShownFace;
  /** The current object's natural body (sphere, spheroid, or generated asteroid) — undefined while an asteroid is still generating. */
  private natural?: ShownFace;
  /** The current object's habitat model — undefined for anything without one (see resolveBodyView). */
  private habitat?: ShownFace;
  private naturalPending = false;
  private view: BodyView = 'natural';
  private resizeObserver: ResizeObserver;
  private animationHandle = 0;
  private container: HTMLElement;
  private shapeGenerator = new AsteroidShapeGenerator();
  /** Last value handed to `onScaleChange`, to keep OrbitControls' damping from re-rendering the sidebar every frame with an imperceptibly different number. 0 means "nothing on screen". */
  private lastKmPerPixel = 0;
  /** Bumped on every clear()/setObject() call so a since-superseded async generation (e.g. the user picked a different object, possibly not even an 'irregular' one, before the previous one's worker round-trip finished) can recognize itself as stale and discard its result instead of overwriting whatever's now showing. */
  private currentObjectToken = 0;
  /** Bounding radius of whatever's on stage, km — what fitClipPlanes fits the depth range around. */
  private framedRadiusKm = 1;

  // Declared as fields and assigned in the body rather than as constructor parameter properties:
  // tsconfig's `erasableSyntaxOnly` rules the latter out.
  private onLoadingChange?: (loading: boolean) => void;
  private onScaleChange?: (kmPerPixel: number | undefined) => void;

  constructor(
    container: HTMLElement,
    onLoadingChange?: (loading: boolean) => void,
    onScaleChange?: (kmPerPixel: number | undefined) => void,
  ) {
    this.container = container;
    this.onLoadingChange = onLoadingChange;
    this.onScaleChange = onScaleChange;

    // \`stencil: true\` for its side effect on depth: with no stencil buffer requested, some platforms
    // (Chrome/ANGLE on Windows among them) hand back a 16-bit depth buffer, far too coarse for a
    // habitat whose parts sit a few kilometres apart a thousand kilometres from the camera — it showed
    // as surfaces flickering through one another on the Bishop ring. Asking for a stencil buffer gets a
    // combined 24-bit depth / 8-bit stencil one instead.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1_000_000);
    this.camera.position.set(0, 0, 3);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;

    // The inspector's Sun: habitats orient to it (see setObject), and their reflections show it here.
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.copy(SUN_DIRECTION);
    this.scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xaeccff, 0.5);
    fillLight.position.set(-4, -1, -2);
    this.scene.add(fillLight);
    this.scene.add(new THREE.AmbientLight(0x404040, 0.7));

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.handleResize();

    this.animate();
  }

  /**
   * Shows `object`, in whichever of its two faces `view` names — callers pass the already-resolved
   * view (see resolveBodyView). Both faces are built up front, so a later `setView` is just a swap:
   * flipping back to an asteroid never waits on the worker a second time.
   */
  setObject(object: InspectableObject, view: BodyView): void {
    this.clear();
    this.view = view;
    const token = this.currentObjectToken;
    const radiusKm = boundingRadiusKm(object);

    if (object.habitat) {
      const model = buildHabitatModel(object.habitat, radiusKm, object.id);
      if (model) {
        // Sun at the key light; "north" is screen-up, which is where a torus keeps its axis.
        model.orient(SUN_DIRECTION, new THREE.Vector3(0, 1, 0));
        model.object.scale.setScalar(model.boundingRadiusKm);
        this.habitat = { object: model.object, radiusKm: model.boundingRadiusKm, dispose: () => model.dispose(), model };
      }
    }

    if (object.shapeType !== 'irregular') {
      this.natural = naturalFace(buildShapeMesh(object), radiusKm);
      this.showCurrentView();
      return;
    }

    this.naturalPending = true;
    this.showCurrentView();
    // spectralType is undefined only for a minor moon (no real spectral-classification concept) —
    // every minor planet always has one, real or procedurally generated, by this point.
    const spectralType = object.physical.spectralType ?? DEFAULT_ICY_SPECTRAL_TYPE;
    this.shapeGenerator
      .generate(object.name, radiusKm * 2, spectralType)
      .then((geometry) => {
        if (token !== this.currentObjectToken) {
          geometry.dispose();
          return;
        }
        // A habitat carved from this rock takes its shape too — handed over unit-radius, before scaling.
        this.habitat?.model?.setHostShape?.(geometry);
        geometry.scale(radiusKm, radiusKm, radiusKm);
        this.natural = naturalFace(new THREE.Mesh(geometry, buildIrregularBodyMaterial(spectralType)), radiusKm);
        this.naturalPending = false;
        if (this.view === 'natural') this.showCurrentView();
      })
      .catch((error: unknown) => {
        console.error('Failed to generate asteroid shape:', error);
        if (token !== this.currentObjectToken) return;
        // Fall back to a plain sphere rather than leaving the viewport empty forever.
        this.natural = naturalFace(
          buildShapeMesh({ ...object, shapeType: 'sphere', physical: { ...object.physical, radiusKm } }),
          radiusKm,
        );
        this.naturalPending = false;
        if (this.view === 'natural') this.showCurrentView();
      });
  }

  /** Flips the current object between its natural body and its habitat — no rebuild, see setObject. */
  setView(view: BodyView): void {
    if (view === this.view) return;
    this.view = view;
    this.showCurrentView();
  }

  /** Puts the current view's mesh (if it's ready) on stage and frames it — the two faces can differ in size by orders of magnitude, so the camera is re-fitted on every swap. */
  private showCurrentView(): void {
    if (this.shown) this.scene.remove(this.shown.object);
    const face = this.view === 'habitat' ? this.habitat : this.natural;
    this.shown = face;
    if (face) {
      this.scene.add(face.object);
      // The model's preferred view is in its own frame, so it turns with the model's orientation.
      const direction = face.model?.viewDirection?.clone().applyQuaternion(face.model.object.quaternion);
      this.frameCamera(face.radiusKm, direction, MIN_DISTANCE_FRACTION[face.model ? 'habitat' : 'natural']);
    }
    this.onLoadingChange?.(this.view === 'natural' && this.naturalPending);
  }

  private frameCamera(radiusKm: number, direction = DEFAULT_VIEW_DIRECTION, minDistanceFraction = MIN_DISTANCE_FRACTION.natural): void {
    const distance = radiusKm * FRAMING_DISTANCE_FACTOR;
    this.framedRadiusKm = radiusKm;
    this.camera.position.copy(direction).setLength(distance);
    // A habitat is explored rather than just turned over: zoom toward whatever's under the cursor, and
    // faster, since there's three orders of magnitude between the whole ring and a city block.
    const exploring = minDistanceFraction < MIN_DISTANCE_FRACTION.natural;
    this.controls.zoomToCursor = exploring;
    this.controls.zoomSpeed = exploring ? 2 : 1;
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = distance * minDistanceFraction;
    this.controls.maxDistance = distance * 5;
  }

  clear(): void {
    this.currentObjectToken++;
    this.naturalPending = false;
    this.onLoadingChange?.(false);
    if (this.shown) this.scene.remove(this.shown.object);
    this.shown = undefined;
    for (const face of [this.natural, this.habitat]) face?.dispose();
    this.natural = undefined;
    this.habitat = undefined;
  }

  /**
   * Fits near/far to where the camera is now (see NEAR_FRACTION): `near` a fraction of the way to the
   * target — or, while the camera is still outside the object altogether, most of the way to its
   * bounding sphere — and `far` just past the far side of that sphere.
   */
  private fitClipPlanes(): void {
    const toCentre = this.camera.position.length();
    const toTarget = this.camera.position.distanceTo(this.controls.target);
    const clearance = toCentre - this.framedRadiusKm;
    const near = Math.max(toTarget * NEAR_FRACTION, clearance * 0.9, 1e-7);
    const far = toCentre + this.framedRadiusKm * 1.05;
    if (near === this.camera.near && far === this.camera.far) return;
    this.camera.near = near;
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  private handleResize = (): void => {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  /**
   * How much of the world one vertical pixel covers, measured on the plane through the object's
   * centre (where OrbitControls' target sits) — the same plane the widest part of the body is on,
   * so a bar drawn from this reads as "this far across the middle of what you're looking at".
   */
  private emitScale(): void {
    if (!this.onScaleChange) return;
    const heightPx = this.renderer.domElement.clientHeight;
    const kmPerPixel =
      this.shown && heightPx > 0
        ? (2 * this.camera.position.distanceTo(this.controls.target) * Math.tan((this.camera.fov * Math.PI) / 360)) /
          heightPx
        : 0;
    // Damping settles asymptotically, so only report changes big enough to move the bar.
    if (Math.abs(kmPerPixel - this.lastKmPerPixel) <= this.lastKmPerPixel * 0.002) return;
    this.lastKmPerPixel = kmPerPixel;
    this.onScaleChange(kmPerPixel > 0 ? kmPerPixel : undefined);
  }

  private animate = (): void => {
    this.animationHandle = requestAnimationFrame(this.animate);
    this.controls.update();
    this.fitClipPlanes();
    this.shown?.model?.update(performance.now() / 1000);
    this.emitScale();
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.animationHandle);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.shapeGenerator.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

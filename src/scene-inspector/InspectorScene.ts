import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BodyView } from '../data/bodyView';
import type { InspectableObject } from '../data/CelestialObject';
import { AsteroidShapeGenerator, DEFAULT_ICY_SPECTRAL_TYPE } from './shapes/AsteroidGeometry';
import { buildHabitatModel, type HabitatModel } from './shapes/HabitatShape';
import { SUN_DIRECTION } from './shapes/habitats/habitatMaterials';
import { loadReferenceShape, referenceSpectralType } from './shapes/referenceShapes';
import { regolithSeed } from './shapes/rockSurface';
import { boundingRadiusKm, buildIrregularBodyMaterial, buildShapeMesh } from './shapes/ShapeFactory';
import { worldDressing } from './shapes/worldDressing';
import { CLOSE_SHARE, flyStep, FLY_STANDOFF_KM, LOOK_PIVOT_MIN_KM, pointerNdc, solidSurfaceDistance, wheelPixels } from './surfaceFlight';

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
  /** Anything else that moves each frame — a world's clouds and sky (see worldDressing). */
  update?(elapsedS: number): void;
  /** Settles once this face's shaders are compiled — started the first time it's staged (see showCurrentView). */
  compiled?: Promise<void>;
}

/**
 * Runs `callback` once the browser has painted the current frame: `requestAnimationFrame` fires just
 * before a paint, and a task queued from it runs just after. Used to get the loading spinner on screen
 * before a long synchronous build blocks the main thread.
 */
function afterNextPaint(callback: () => void): void {
  requestAnimationFrame(() => setTimeout(callback, 0));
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
 * asynchronously off the main thread, so `setObject` doesn't block while it's in flight. A habitat
 * model is built synchronously but can take most of a second, so it's deferred until a loading
 * indicator has painted; and every face's shaders are compiled before it goes on stage. While any of
 * that is outstanding for the face being viewed, `onLoadingChange` (passed to the constructor) reports
 * true — how the caller knows to show a spinner (see ViewportSpinner in InspectorSidebar.tsx). A
 * `sphere`/`spheroid` object (planet, major moon) builds instantly either way.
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
  /** The habitat model is waiting on a painted frame before its synchronous build — see setObject. */
  private building = false;
  /** A habitat built on its host's shape is showing its stand-in rock until the generated one arrives (see HabitatModel.setHostShape). */
  private hostShapePending = false;
  /** The face whose shaders are compiling, to go on stage once they're done — see showCurrentView. */
  private staging?: ShownFace;
  /** Last value handed to `onLoadingChange`, so it fires only on a change. */
  private lastLoading = false;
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
  /** Wheel movement waiting for the next frame — see flyToCursor — and where the cursor was, in normalised device coordinates. */
  private pendingFly?: { deltaPx: number; pointer: THREE.Vector2 };
  private raycaster = new THREE.Raycaster();
  /** Whether the camera has been framed on the current object yet. Only the first face shown is framed afresh; a later swap carries the camera over (see carryCamera), so flipping views never loses the angle the user turned to. */
  private framed = false;
  /** World-space direction the current object is first framed from — the habitat's preferred view when it has one, so both faces open on the same angle. */
  private preferredDirection = DEFAULT_VIEW_DIRECTION;
  /**
   * The habitat's orientation, when it's built on the host's own shape (see HabitatModel.setHostShape):
   * the natural rock is turned to match, so the two faces line up and a flip compares the same rock
   * before and after. Undefined when the habitat is a separate structure, whose turn means nothing for the rock.
   */
  private hostQuaternion?: THREE.Quaternion;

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
    this.renderer.domElement.addEventListener('wheel', this.handleWheel, { passive: false });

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
    if (!object.habitat) {
      this.buildFaces(object, token);
      return;
    }
    // Both faces wait, not just the habitat: the natural one takes its framing and orientation from
    // the model, so showing it first would open on a different angle than the habitat does.
    this.building = true;
    this.reportLoading();
    afterNextPaint(() => {
      if (token !== this.currentObjectToken) return;
      this.building = false;
      this.buildFaces(object, token);
    });
  }

  /** setObject's work, once any spinner it needed is up. `token` is the setObject call this belongs to. */
  private buildFaces(object: InspectableObject, token: number): void {
    const radiusKm = boundingRadiusKm(object);

    if (object.habitat) {
      const model = buildHabitatModel(object.habitat, radiusKm, object.id);
      if (model) {
        // Sun at the key light; "north" is screen-up, which is where a torus keeps its axis.
        model.orient(SUN_DIRECTION, new THREE.Vector3(0, 1, 0));
        model.object.scale.setScalar(model.boundingRadiusKm);
        this.habitat = { object: model.object, radiusKm: model.boundingRadiusKm, dispose: () => model.dispose(), model };
        // The model's preferred view is in its own frame, so it turns with the model's orientation.
        if (model.viewDirection) this.preferredDirection = model.viewDirection.clone().applyQuaternion(model.object.quaternion);
        if (model.setHostShape) this.hostQuaternion = model.object.quaternion.clone();
        this.hostShapePending = model.setHostShape !== undefined && object.shapeType === 'irregular';
      }
    }

    // A body with a measured shape (Phobos, Deimos) wears it, as rock, in place of its ellipsoid.
    const reference = loadReferenceShape(object.id);
    if (reference) {
      this.naturalPending = true;
      this.showCurrentView();
      const settle = (face: ShownFace) => {
        this.natural = face;
        this.alignToHost(face);
        this.naturalPending = false;
        if (this.view === 'natural') this.showCurrentView();
        else this.reportLoading();
      };
      reference
        .then((geometry) => {
          if (token !== this.currentObjectToken) {
            geometry.dispose();
            return;
          }
          const reachKm = geometry.boundingSphere?.radius ?? radiusKm;
          const surface = { radiusKm, kmPerUnit: 1, seed: regolithSeed(object.id) };
          settle(naturalFace(new THREE.Mesh(geometry, buildIrregularBodyMaterial(referenceSpectralType(object.id), surface)), reachKm));
        })
        .catch((error: unknown) => {
          console.error(`Failed to load ${object.name}'s shape:`, error);
          if (token === this.currentObjectToken) settle(this.dressedFace(object, buildShapeMesh(object), radiusKm));
        });
      return;
    }

    if (object.shapeType !== 'irregular') {
      this.natural = this.dressedFace(object, buildShapeMesh(object), radiusKm);
      this.alignToHost(this.natural);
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
        // Built in km (scaled above), its regolith seeded by the body's identity — as the map's view of it is.
        const surface = { radiusKm, kmPerUnit: 1, seed: regolithSeed(object.id) };
        this.natural = naturalFace(new THREE.Mesh(geometry, buildIrregularBodyMaterial(spectralType, surface)), radiusKm);
        this.alignToHost(this.natural);
        this.naturalPending = false;
        this.hostShapePending = false;
        if (this.view === 'natural') this.showCurrentView();
        else this.reportLoading();
      })
      .catch((error: unknown) => {
        console.error('Failed to generate asteroid shape:', error);
        if (token !== this.currentObjectToken) return;
        // Fall back to a plain sphere rather than leaving the viewport empty forever.
        this.natural = naturalFace(
          buildShapeMesh({ ...object, shapeType: 'sphere', physical: { ...object.physical, radiusKm } }),
          radiusKm,
        );
        this.alignToHost(this.natural);
        this.naturalPending = false;
        // The habitat keeps its stand-in rock, which is all it will get.
        this.hostShapePending = false;
        if (this.view === 'natural') this.showCurrentView();
        else this.reportLoading();
      });
  }

  /**
   * A planet or moon's natural face, with its atmosphere, clouds or tent if it has any (see
   * worldDressing) — framed to take them in.
   */
  private dressedFace(object: InspectableObject, mesh: THREE.Mesh, radiusKm: number): ShownFace {
    const dressing = worldDressing(object.id, { fog: false });
    if (!dressing) return naturalFace(mesh, radiusKm);
    dressing.group.scale.setScalar(radiusKm);
    const group = new THREE.Group();
    group.add(mesh, dressing.group);
    return {
      object: group,
      radiusKm: radiusKm * dressing.extent,
      dispose() {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        dressing.dispose();
      },
      update: (elapsedS) => dressing.update(elapsedS, this.camera, SUN_DIRECTION),
    };
  }

  /** Turns the natural face to match a habitat carved from it — see hostQuaternion. */
  private alignToHost(face: ShownFace): void {
    if (this.hostQuaternion) face.object.quaternion.copy(this.hostQuaternion);
  }

  /** Flips the current object between its natural body and its habitat — no rebuild, see setObject. */
  setView(view: BodyView): void {
    if (view === this.view) return;
    this.view = view;
    this.showCurrentView();
  }

  /**
   * Puts the current view's mesh (if it's ready) on stage, once its shaders are compiled. Left to the
   * first render, that compile blocks the main thread — for seconds, on a model with many materials —
   * with nothing on screen to say so; compiled ahead with compileAsync, it runs behind the spinner
   * instead, and in parallel where the browser supports it. A face already compiled is staged on the
   * next microtask, before the next frame, so flipping views never flashes an empty viewport.
   */
  private showCurrentView(): void {
    if (this.shown) this.scene.remove(this.shown.object);
    this.shown = undefined;
    const face = this.view === 'habitat' ? this.habitat : this.natural;
    this.staging = face;
    if (face) {
      // Compiled against this.scene, though the face isn't in it yet, so the programs are built for its lights.
      face.compiled ??= this.renderer.compileAsync(face.object, this.camera, this.scene).then(
        () => undefined,
        (error: unknown) => console.error('Failed to precompile inspector shaders:', error),
      );
      void face.compiled.then(() => {
        if (this.staging === face) this.stage(face);
      });
    }
    this.reportLoading();
  }

  /**
   * The first face shown is framed afresh; any later one inherits the camera's angle (see carryCamera)
   * — the two faces can differ in size by orders of magnitude, so the distance is still re-fitted on
   * every swap.
   */
  private stage(face: ShownFace): void {
    this.staging = undefined;
    this.shown = face;
    this.scene.add(face.object);
    const minDistanceFraction = MIN_DISTANCE_FRACTION[face.model ? 'habitat' : 'natural'];
    if (this.framed) this.carryCamera(face.radiusKm, minDistanceFraction);
    else this.frameCamera(face.radiusKm, this.preferredDirection, minDistanceFraction);
    this.framed = true;
    this.reportLoading();
  }

  /** Whether the face being viewed is still on its way — see the class doc comment for what counts. */
  private reportLoading(): void {
    const loading =
      this.building || this.staging !== undefined || (this.view === 'natural' ? this.naturalPending : this.hostShapePending);
    if (loading === this.lastLoading) return;
    this.lastLoading = loading;
    this.onLoadingChange?.(loading);
  }

  private frameCamera(radiusKm: number, direction = DEFAULT_VIEW_DIRECTION, minDistanceFraction = MIN_DISTANCE_FRACTION.natural): void {
    const distance = radiusKm * FRAMING_DISTANCE_FACTOR;
    this.framedRadiusKm = radiusKm;
    this.camera.position.copy(direction).setLength(distance);
    // A habitat is explored rather than just turned over: the wheel flies toward whatever's under the
    // cursor (flyToCursor) in place of OrbitControls' zoom, and the camera may come right up to it.
    const exploring = minDistanceFraction < MIN_DISTANCE_FRACTION.natural;
    this.controls.enableZoom = !exploring;
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = exploring ? 1e-9 : distance * minDistanceFraction;
    this.controls.maxDistance = distance * 5;
  }

  /**
   * Re-fits the camera to a face of a different size without turning it: the view direction (and any
   * off-centre target zoomToCursor has drifted to) is kept, and the distance scaled so the new face
   * fills the view as much as the old one did. A habitat built on the host's own shape is the same
   * rock at the same size, so there nothing is scaled at all — the view is exactly the one just left.
   */
  private carryCamera(radiusKm: number, minDistanceFraction: number): void {
    const scale = this.hostQuaternion ? 1 : radiusKm / this.framedRadiusKm;
    const target = this.controls.target.clone().multiplyScalar(scale);
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(scale);
    const direction = offset.clone().normalize();
    this.frameCamera(radiusKm, direction, minDistanceFraction);
    this.controls.target.copy(target);
    this.camera.position.copy(target).add(offset);
  }

  clear(): void {
    this.currentObjectToken++;
    this.framed = false;
    this.preferredDirection = DEFAULT_VIEW_DIRECTION;
    this.hostQuaternion = undefined;
    this.naturalPending = false;
    this.building = false;
    this.hostShapePending = false;
    this.staging = undefined;
    if (this.shown) this.scene.remove(this.shown.object);
    this.shown = undefined;
    this.reportLoading();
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

  private handleWheel = (event: WheelEvent): void => {
    if (this.controls.enableZoom || !this.shown) return;
    event.preventDefault();
    this.pendingFly = { deltaPx: (this.pendingFly?.deltaPx ?? 0) + wheelPixels(event), pointer: pointerNdc(event, this.renderer.domElement) };
  };

  /**
   * The wheel, exploring a habitat: flies toward the surface under the cursor (see surfaceFlight.ts).
   * Once a frame, however many wheel events came in: a raycast through a whole habitat isn't free.
   */
  private flyToCursor(): void {
    const fly = this.pendingFly;
    this.pendingFly = undefined;
    if (!fly || !this.shown) return;
    this.raycaster.setFromCamera(fly.pointer, this.camera);
    // Nothing under the cursor: toward the middle of the habitat, as far off as it is.
    const distance = solidSurfaceDistance(this.raycaster, this.shown.object) ?? this.camera.position.length();
    const { position, target } = flyStep(this.raycaster.ray, this.camera.getWorldDirection(new THREE.Vector3()), distance, fly.deltaPx, {
      standoff: FLY_STANDOFF_KM,
      maxDistance: this.controls.maxDistance,
      closeDistance: CLOSE_SHARE * this.framedRadiusKm,
      minPivot: LOOK_PIVOT_MIN_KM,
    });
    this.camera.position.copy(position);
    this.controls.target.copy(target);
  }

  private animate = (): void => {
    this.animationHandle = requestAnimationFrame(this.animate);
    this.flyToCursor();
    this.controls.update();
    this.fitClipPlanes();
    this.camera.updateMatrixWorld();
    this.shown?.update?.(performance.now() / 1000);
    this.shown?.model?.update(performance.now() / 1000, { camera: this.camera, heightPx: this.renderer.domElement.clientHeight });
    this.emitScale();
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    // Also what stops a build still waiting on afterNextPaint from running against a disposed renderer.
    this.clear();
    cancelAnimationFrame(this.animationHandle);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('wheel', this.handleWheel);
    this.controls.dispose();
    this.shapeGenerator.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

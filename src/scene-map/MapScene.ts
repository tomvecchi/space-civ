import * as THREE from 'three';
import type { CelestialObject, InspectableObject } from '../data/CelestialObject';
import { loadMinorPlanets } from '../data/loadMinorPlanets';
import { useAppStore } from '../ui/store';
import { CameraController } from './CameraController';
import { toSceneVectorRelative } from './coordinateFrame';
import { FloatingOriginController } from './FloatingOriginController';
import { applyScreenSpaceScale, makeCircleSprite, screenSpaceScaleFactor } from './markers';
import { minorPlanetIndexFromId, MinorPlanetField } from './MinorPlanetField';
import { OrbitPathRenderer } from './OrbitPathRenderer';
import { Picking } from './Picking';
import { PlanetMarkers } from './PlanetMarkers';
import { SelectedOrbitHighlight } from './SelectedOrbitHighlight';

const ZERO_AU = { x: 0, y: 0, z: 0 };
/** How often (in frames) to check whether the floating origin needs rebasing — cheap to check, but no need to do it every single frame. */
const REBASE_CHECK_INTERVAL_FRAMES = 15;
/** Pointer movements up to this many pixels between down and up still count as a click, not a camera-pan drag. */
const CLICK_DRAG_THRESHOLD_PX = 5;

/** Matches the page background (see index.css `body`) so fogged-out points fade into the surrounding space rather than a mismatched grey. */
const FOG_COLOR = 0x05060a;
/**
 * Depth-fog near/far as multiples of the current camera-to-focus distance (same "distance-adaptive"
 * pattern CameraController uses for near/far clip planes) — gives the minor-planet point cloud a
 * sense of depth at every zoom level instead of reading as a flat, uniformly-lit scatter.
 */
const FOG_NEAR_FACTOR = 0.6;
const FOG_FAR_FACTOR = 3.5;

/**
 * The main orbital-map scene: plain Three.js, not a React component. Owns its own renderer,
 * camera, and render loop. React only mounts/unmounts this via a ref (see MapCanvas.tsx) — the
 * imperative control this class needs (floating-origin rebasing, LOD buffer updates in later
 * milestones) doesn't map cleanly onto a declarative reconciler.
 */
export class MapScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private cameraController: CameraController;
  private floatingOrigin = new FloatingOriginController();
  private sun: THREE.Sprite;
  private orbits: OrbitPathRenderer;
  private planetMarkers: PlanetMarkers;
  private minorPlanetField?: MinorPlanetField;
  private picking = new Picking();
  private selectedOrbit = new SelectedOrbitHighlight();
  private planets: CelestialObject[];
  private epochJD: number;
  private resizeObserver: ResizeObserver;
  private animationHandle = 0;
  private frameCount = 0;
  private container: HTMLElement;
  private disposed = false;
  private unsubscribeSelection: () => void;
  private unsubscribeFilters: () => void;
  private pointerDownPosition: THREE.Vector2 | null = null;

  constructor(container: HTMLElement, planets: CelestialObject[], epochJD: number) {
    this.container = container;
    this.planets = planets;
    this.epochJD = epochJD;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);

    // Range gets rewritten every frame in `animate` to track the camera's current distance to
    // focus; only the minor-planet point cloud reacts to it (every other material opts out).
    this.scene.fog = new THREE.Fog(FOG_COLOR, 1, 1000);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 10000);
    this.camera.position.set(0, 18, 40);

    this.cameraController = new CameraController(this.camera, this.renderer.domElement);

    // A constant on-screen size (see makeCircleSprite/applyScreenScale), larger than
    // PlanetMarkers' MARKER_PIXEL_SIZE so the Sun stays the most prominent marker at any zoom
    // level without dwarfing everything at moon-system zoom levels the way a world-space size did.
    this.sun = makeCircleSprite(0xffdd66, 16);
    this.sun.position.copy(toSceneVectorRelative(ZERO_AU, this.floatingOrigin.origin));
    this.scene.add(this.sun);

    this.orbits = new OrbitPathRenderer(planets);
    this.scene.add(this.orbits.group);

    this.planetMarkers = new PlanetMarkers(planets);
    this.planetMarkers.updatePositions(epochJD, this.floatingOrigin.origin);
    this.scene.add(this.planetMarkers.group);

    this.scene.add(this.selectedOrbit.group);
    this.unsubscribeSelection = useAppStore.subscribe((state) => this.handleSelectionChange(state.selected));
    // Guards on reference equality (every filter-mutating action replaces the object) rather than
    // firing on any store change — applyFilters is O(dataset size), too heavy to redo on
    // unrelated updates like a click changing `selected`.
    this.unsubscribeFilters = useAppStore.subscribe((state, prevState) => {
      if (state.minorPlanetFilters === prevState.minorPlanetFilters) return;
      this.minorPlanetField?.applyFilters(state.minorPlanetFilters);
    });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.handleResize();

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('click', this.handleClick);

    this.loadMinorPlanetsAsync(epochJD);
    this.animate();
  }

  private handlePointerDown = (event: PointerEvent): void => {
    this.pointerDownPosition = new THREE.Vector2(event.clientX, event.clientY);
  };

  private handleClick = (event: MouseEvent): void => {
    const downPosition = this.pointerDownPosition;
    this.pointerDownPosition = null;
    if (downPosition) {
      const dragDistance = downPosition.distanceTo(new THREE.Vector2(event.clientX, event.clientY));
      if (dragDistance > CLICK_DRAG_THRESHOLD_PX) {
        // OrbitControls just panned/orbited the camera under this click — a released drag,
        // not an intentional click — so leave the current selection untouched.
        return;
      }
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    const canvasPx = new THREE.Vector2(event.clientX - rect.left, event.clientY - rect.top);
    const ndc = new THREE.Vector2((canvasPx.x / rect.width) * 2 - 1, -(canvasPx.y / rect.height) * 2 + 1);

    const result = this.picking.pick(
      this.renderer,
      ndc,
      canvasPx,
      this.camera,
      this.planets,
      this.planetMarkers,
      this.minorPlanetField,
    );

    // Deliberately no camera focus here — snapping the view on every click makes it easy to lose
    // track of where you are. Re-centering is an explicit action now, see `snapToSelection`.
    useAppStore.getState().select(result?.inspectable ?? null);
  };

  /** Re-centers the camera on whatever's currently selected, keeping the current viewing offset/angle — invoked from the bottom-left panel's "Snap to selection" control, not automatically on select. */
  snapToSelection(): void {
    const selected = useAppStore.getState().selected;
    if (!selected) return;

    const minorIndex = minorPlanetIndexFromId(selected.id);
    if (minorIndex !== null) {
      if (!this.minorPlanetField) return;
      const trueAU = this.minorPlanetField.getTruePositionAt(minorIndex);
      this.cameraController.focusOn(toSceneVectorRelative(trueAU, this.floatingOrigin.origin));
      return;
    }

    const scenePosition = this.planetMarkers.getPositionById(selected.id);
    if (scenePosition) {
      this.cameraController.focusOn(scenePosition);
    }
  }

  private handleSelectionChange(selected: InspectableObject | null): void {
    const index = selected ? minorPlanetIndexFromId(selected.id) : null;
    if (index !== null && this.minorPlanetField) {
      const elements = this.minorPlanetField.getOrbitalElementsAt(index);
      const truePosition = this.minorPlanetField.getTruePositionAt(index);
      this.selectedOrbit.setSelection(elements, truePosition);
    } else {
      this.selectedOrbit.setSelection(null, null);
    }
    this.selectedOrbit.updateOrigin(this.floatingOrigin.origin);
  }

  private async loadMinorPlanetsAsync(epochJD: number): Promise<void> {
    try {
      const decoded = await loadMinorPlanets(epochJD);
      if (this.disposed) return;

      const field = new MinorPlanetField(decoded, this.renderer.getPixelRatio());
      field.updateOrigin(this.floatingOrigin.origin);
      this.scene.add(field.points);
      this.minorPlanetField = field;

      // Seeds the size-range filter's slider bounds (and opens the active range to match) now
      // that the dataset's true min/max diameter is known, then applies whatever filters are
      // already active — the filter panel is usable before this resolves, but with an unopinionated
      // full-range default.
      const [minDiameterKm, maxDiameterKm] = field.getDiameterRangeKm();
      useAppStore.getState().setMinorPlanetDiameterBoundsKm(minDiameterKm, maxDiameterKm);
      field.applyFilters(useAppStore.getState().minorPlanetFilters);
    } catch (error) {
      console.error('Failed to load minor planets:', error);
    }
  }

  private handleResize = (): void => {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);

    // Constant-pixel-size markers (see markers.ts) depend on FOV and viewport height, not camera
    // distance — recomputing per resize is enough, no need to do this every frame.
    const scaleFactor = screenSpaceScaleFactor(this.camera, height);
    applyScreenSpaceScale(this.sun, scaleFactor);
    this.planetMarkers.applyScreenScale(scaleFactor);
    this.selectedOrbit.applyScreenScale(scaleFactor);
  };

  private maybeRebaseOrigin(): void {
    const delta = this.floatingOrigin.rebaseIfNeeded(this.cameraController.controls.target);
    if (!delta) return;

    this.camera.position.sub(delta);
    this.cameraController.controls.target.sub(delta);

    this.sun.position.copy(toSceneVectorRelative(ZERO_AU, this.floatingOrigin.origin));
    this.orbits.updateOrigin(this.floatingOrigin.origin);
    this.planetMarkers.updatePositions(this.epochJD, this.floatingOrigin.origin);
    this.minorPlanetField?.updateOrigin(this.floatingOrigin.origin);
    this.selectedOrbit.updateOrigin(this.floatingOrigin.origin);
  }

  private animate = (): void => {
    this.animationHandle = requestAnimationFrame(this.animate);

    this.frameCount++;
    if (this.frameCount % REBASE_CHECK_INTERVAL_FRAMES === 0) {
      this.maybeRebaseOrigin();
    }

    this.cameraController.update();
    const focusDistance = this.cameraController.controls.getDistance();
    const fog = this.scene.fog as THREE.Fog;
    fog.near = focusDistance * FOG_NEAR_FACTOR;
    fog.far = focusDistance * FOG_FAR_FACTOR;
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    this.unsubscribeSelection();
    this.unsubscribeFilters();
    cancelAnimationFrame(this.animationHandle);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('click', this.handleClick);
    this.cameraController.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

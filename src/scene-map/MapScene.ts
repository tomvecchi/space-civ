import * as THREE from 'three';
import { resolveBodyView } from '../data/bodyView';
import type { CelestialObject, InspectableObject } from '../data/CelestialObject';
import { loadMinorMoons } from '../data/loadPlanets';
import { loadMinorPlanets } from '../data/loadMinorPlanets';
import { AU_KM, addVectorsAU, type Vector3AU } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { DEFAULT_ICY_SPECTRAL_TYPE } from '../scene-inspector/shapes/AsteroidGeometry';
import { boundingRadiusKm } from '../scene-inspector/shapes/ShapeFactory';
import { useAppStore } from '../ui/store';
import { CameraController } from './CameraController';
import { fromSceneVector, toSceneVectorRelative } from './coordinateFrame';
import { FloatingOriginController } from './FloatingOriginController';
import { applyScreenSpaceScale, makeCircleSprite, screenSpaceScaleFactor } from './markers';
import { minorMoonIndexFromId, MinorMoonField } from './MinorMoonField';
import { minorPlanetIndexFromId, MinorPlanetField } from './MinorPlanetField';
import { OrbitPathRenderer } from './OrbitPathRenderer';
import { Picking } from './Picking';
import { PlanetMarkers } from './PlanetMarkers';
import { SyntheticBodyField } from './SyntheticBodyField';
import { PlanetSphereField } from './PlanetSphereField';
import { SelectedBodySphere } from './SelectedBodySphere';
import { SelectedOrbitHighlight } from './SelectedOrbitHighlight';
import { SelectionLink } from './SelectionLink';

const ZERO_AU = { x: 0, y: 0, z: 0 };
/** How often (in frames) to check whether the floating origin needs rebasing — cheap to check, but no need to do it every single frame. */
const REBASE_CHECK_INTERVAL_FRAMES = 15;
/** Pointer movements up to this many pixels between down and up still count as a click, not a camera-pan drag. */
const CLICK_DRAG_THRESHOLD_PX = 5;
/** Camera distance as a multiple of the selected object's bounding radius for the Zoom hotkey (see `zoomToSelection`) — same normalized-framing idea as the inspector sidebar's `FRAMING_DISTANCE_FACTOR`, just a bit further back since this view has surrounding context (orbit lines, other markers) the isolated inspector doesn't. */
const ZOOM_FRAMING_DISTANCE_FACTOR = 4;
/** Minimum relative change in camera distance before re-pushing it to the store (see `maybeSyncCameraDistance`) — avoids a React re-render on the zoom slider every single frame while the camera's essentially stationary. */
const CAMERA_DISTANCE_SYNC_THRESHOLD = 0.01;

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
  private sunLight: THREE.PointLight;
  private orbits: OrbitPathRenderer;
  private planetMarkers: PlanetMarkers;
  private syntheticField: SyntheticBodyField | undefined;
  private planetSphereField: PlanetSphereField;
  private minorMoonField?: MinorMoonField;
  private minorPlanetField?: MinorPlanetField;
  private picking = new Picking();
  private selectedOrbit = new SelectedOrbitHighlight();
  private selectedBodySphere: SelectedBodySphere;
  private selectionLink = new SelectionLink();
  private viewportHeightPx = 0;
  /** Planets and their major moons — see CelestialObject.parentId for how a moon relates to its planet. */
  private celestialBodies: CelestialObject[];
  private epochJD: number;
  private resizeObserver: ResizeObserver;
  private animationHandle = 0;
  private frameCount = 0;
  private container: HTMLElement;
  private disposed = false;
  private unsubscribeSelection: () => void;
  private unsubscribeBodyView: () => void;
  private unsubscribeFilters: () => void;
  private unsubscribeColorMode: () => void;
  private unsubscribeComparison: () => void;
  private pointerDownPosition: THREE.Vector2 | null = null;
  /** Last camera distance pushed to the store (see `maybeSyncCameraDistance`) — 0 is a sentinel meaning "not yet pushed", forcing the first call through regardless of the relative-change threshold. */
  private lastSyncedCameraDistanceAU = 0;

  constructor(container: HTMLElement, celestialBodies: CelestialObject[], epochJD: number) {
    this.container = container;
    this.celestialBodies = celestialBodies;
    this.epochJD = epochJD;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    // Appended after the main canvas (see SelectedBodySphere's class doc comment for why it's a
    // fully separate renderer/canvas) — later DOM siblings paint on top, so this layers correctly
    // over the main canvas without needing an explicit z-index.
    this.selectedBodySphere = new SelectedBodySphere(container);

    // Range gets rewritten every frame in `animate` to track the camera's current distance to
    // focus. The minor-planet point cloud and every orbit line (OrbitPathRenderer,
    // SelectedOrbitHighlight) react to it; marker sprites (Sun, planets, moons, the highlight dot)
    // deliberately opt out — those stay legible at any zoom level as fixed reference points, see
    // markers.ts.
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

    // Only PlanetSphereField's to-scale meshes have MeshStandardMaterial and so pick these up
    // (SelectedBodySphere gets its own dedicated light in its own scene instead — see its class
    // doc comment) — every sprite/point material in this scene is unlit by design (see markers.ts),
    // so adding lights here doesn't change how anything else looks. decay: 0 (no inverse-square
    // falloff) is deliberate: it keeps every planet/moon lit at
    // roughly the same overall brightness regardless of how far it orbits from the sun, while the
    // light's real position relative to each sphere still produces a correct day/night terminator
    // — realistic 1/d² falloff would make Neptune all but unreadable next to Mercury. Same
    // color/intensity as InspectorScene's key light, for a consistent look between the two.
    this.sunLight = new THREE.PointLight(0xffffff, 2.4, 0, 0);
    this.sunLight.position.copy(toSceneVectorRelative(ZERO_AU, this.floatingOrigin.origin));
    this.scene.add(this.sunLight);
    this.scene.add(new THREE.AmbientLight(0x404040, 0.7));

    this.orbits = new OrbitPathRenderer(celestialBodies, epochJD);
    this.scene.add(this.orbits.group);

    // Synthetic bodies are deliberately *not* in this field — see SyntheticBodyField for why they
    // stopped being marker sprites. OrbitPathRenderer and PlanetSphereField below already excluded
    // them, so this leaves all three consumers of `celestialBodies` agreeing about what they handle.
    const planetaryBodies = celestialBodies.filter((object) => object.kind !== 'synthetic');
    this.planetMarkers = new PlanetMarkers(planetaryBodies);
    this.planetMarkers.updatePositions(epochJD, this.floatingOrigin.origin);
    this.scene.add(this.planetMarkers.group);

    const syntheticBodies = celestialBodies.filter((object) => object.kind === 'synthetic');
    if (syntheticBodies.length > 0) {
      this.syntheticField = new SyntheticBodyField(
        syntheticBodies,
        planetaryBodies,
        epochJD,
        this.renderer.getPixelRatio(),
      );
      this.syntheticField.updateOrigin(this.floatingOrigin.origin);
      // Filters start wide open, so this only matters on a remount into a narrowed panel — but
      // leaving it to the subscription would mean the first frame ignored them.
      this.syntheticField.applyFilters(useAppStore.getState().minorPlanetFilters);
      this.scene.add(this.syntheticField.points);
    }

    this.planetSphereField = new PlanetSphereField(celestialBodies, epochJD);
    this.planetSphereField.syncPositionsFrom(this.planetMarkers);
    this.scene.add(this.planetSphereField.group);

    this.scene.add(this.selectedOrbit.group);
    this.scene.add(this.selectionLink.group);
    // Guards on reference equality — without it, this fires (and resets SelectedBodySphere to its
    // placeholder sphere, re-triggering async shape regeneration) on every unrelated store update,
    // including setCameraDistanceAU on every zoom tick, not just an actual selection change.
    this.unsubscribeSelection = useAppStore.subscribe((state, prevState) => {
      if (state.selected === prevState.selected) return;
      this.handleSelectionChange(state.selected);
    });
    // The natural ⇄ habitat toggle: a face swap on the already-built selection, never a reselect —
    // that would regenerate the asteroid shape for nothing.
    this.unsubscribeBodyView = useAppStore.subscribe((state, prevState) => {
      if (state.bodyView === prevState.bodyView || !state.selected) return;
      this.selectedBodySphere.setView(resolveBodyView(state.selected, state.bodyView));
    });
    // Guards on reference equality (every filter-mutating action replaces the object) rather than
    // firing on any store change — applyFilters is O(dataset size), too heavy to redo on
    // unrelated updates like a click changing `selected`.
    // Its own subscription rather than sharing the filter one: repainting is O(count) but cheap
    // and changes nothing about visibility, so it has no business re-running applyFilters.
    // Its own subscription, and one that watches *both* slots: the link spans the pair, so it has
    // to be redrawn when either end changes, and `selected` changing is much the commoner case.
    this.unsubscribeComparison = useAppStore.subscribe((state, prevState) => {
      if (state.selected === prevState.selected && state.comparison === prevState.comparison) return;
      this.handleComparisonChange(state.selected, state.comparison);
    });
    this.unsubscribeColorMode = useAppStore.subscribe((state, prevState) => {
      if (state.minorPlanetColorMode === prevState.minorPlanetColorMode) return;
      this.minorPlanetField?.setColorMode(state.minorPlanetColorMode);
      this.syntheticField?.setColorMode(state.minorPlanetColorMode);
    });
    this.unsubscribeFilters = useAppStore.subscribe((state, prevState) => {
      if (state.minorPlanetFilters === prevState.minorPlanetFilters) return;
      const visibleCount = this.minorPlanetField?.applyFilters(state.minorPlanetFilters);
      if (visibleCount !== undefined) useAppStore.getState().setMinorPlanetVisibleCount(visibleCount);
      // Its own pass over the same filter state, and its own count — the "X of Y shown" readout is
      // about the catalogue, not about these few thousand authored bodies.
      this.syntheticField?.applyFilters(state.minorPlanetFilters);
      this.dropSelectionOfHiddenBodies();
    });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.handleResize();

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('click', this.handleClick);
    // On window rather than the canvas: keyboard events don't target a non-focusable canvas the
    // way pointer events do, and this is a global "act on the current selection" shortcut, not
    // something that should require hovering the map first (see handleKeyDown's input-focus guard
    // for why it's still safe to leave this on window).
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    // Seeds the zoom slider's initial position immediately, rather than waiting for the first
    // periodic sync in `animate` — avoids it ever briefly showing the store's placeholder default.
    this.maybeSyncCameraDistance(this.cameraController.controls.getDistance());

    this.loadMinorPlanetsAsync(epochJD);
    this.loadMinorMoonsAsync(epochJD);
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

    const fog = this.scene.fog as THREE.Fog;
    const result = this.picking.pick(
      this.renderer,
      ndc,
      canvasPx,
      this.camera,
      this.cameraController.controls.getDistance(),
      this.celestialBodies,
      this.planetMarkers,
      this.minorMoonField,
      this.minorPlanetField,
      this.syntheticField,
      this.floatingOrigin.origin,
      fog.near,
      fog.far,
    );

    // Deliberately no camera focus here — snapping the view on every click makes it easy to lose
    // track of where you are. Re-centering is an explicit action now, see `snapToSelection`.
    // Shift adds the clicked object as the second of the pair the transit readout measures across
    // (see ui/store.ts's `toggleComparison`); a plain click replaces the whole selection.
    const inspectable = result ? { ...result.inspectable, heliocentricPositionAU: this.resolveTruePositionAU(result.inspectable) } : null;
    if (event.shiftKey) {
      useAppStore.getState().toggleComparison(inspectable);
    } else {
      useAppStore.getState().select(inspectable);
    }
  };

  /**
   * Where a selected object actually is, heliocentric AU at the map's epoch — the absolute
   * position, even for a moon, whose own elements are parent-relative. Undefined when its
   * point-cloud field hasn't finished loading, same caveat as `resolveScenePosition`.
   *
   * Resolved here rather than by each picking branch because this is the one place that knows all
   * three sources; the planet/moon case reads back off the marker sprite, whose scene position
   * PlanetMarkers has already computed from the same epoch.
   */
  private resolveTruePositionAU(selected: InspectableObject): Vector3AU | undefined {
    const minorPlanetIndex = minorPlanetIndexFromId(selected.id);
    if (minorPlanetIndex !== null) return this.minorPlanetField?.getTruePositionAt(minorPlanetIndex);

    const minorMoonIndex = minorMoonIndexFromId(selected.id);
    if (minorMoonIndex !== null) return this.minorMoonField?.getTruePositionAt(minorMoonIndex);

    const syntheticIndex = this.syntheticField?.indexOf(selected.id);
    if (syntheticIndex !== undefined) return this.syntheticField!.getTruePositionAt(syntheticIndex);

    const scenePosition = this.planetMarkers.getPositionById(selected.id);
    return scenePosition ? addVectorsAU(this.floatingOrigin.origin, fromSceneVector(scenePosition)) : undefined;
  }

  private handleComparisonChange(selected: InspectableObject | null, comparison: InspectableObject | null): void {
    this.selectionLink.setEndpoints(
      selected?.heliocentricPositionAU ?? null,
      comparison?.heliocentricPositionAU ?? null,
      this.floatingOrigin.origin,
    );
  }

  /** Current scene-space position of whatever `selected` refers to, or undefined if it can't be resolved yet (e.g. its point-cloud field hasn't finished loading). Shared by `snapToSelection` and `zoomToSelection`. */
  private resolveScenePosition(selected: InspectableObject): THREE.Vector3 | undefined {
    const minorPlanetIndex = minorPlanetIndexFromId(selected.id);
    if (minorPlanetIndex !== null) {
      if (!this.minorPlanetField) return undefined;
      const trueAU = this.minorPlanetField.getTruePositionAt(minorPlanetIndex);
      return toSceneVectorRelative(trueAU, this.floatingOrigin.origin);
    }

    const minorMoonIndex = minorMoonIndexFromId(selected.id);
    if (minorMoonIndex !== null) {
      if (!this.minorMoonField) return undefined;
      const trueAU = this.minorMoonField.getTruePositionAt(minorMoonIndex);
      return toSceneVectorRelative(trueAU, this.floatingOrigin.origin);
    }

    const syntheticIndex = this.syntheticField?.indexOf(selected.id);
    if (syntheticIndex !== undefined) {
      const trueAU = this.syntheticField!.getTruePositionAt(syntheticIndex);
      return toSceneVectorRelative(trueAU, this.floatingOrigin.origin);
    }

    return this.planetMarkers.getPositionById(selected.id);
  }

  /**
   * Re-centers the camera on whatever's currently selected, keeping the current viewing
   * offset/angle/distance — the Focus hotkey (see `handleKeyDown`), not automatic on select.
   * Animates smoothly rather than jumping (see `CameraController.focusOn`).
   */
  private snapToSelection(): void {
    const selected = useAppStore.getState().selected;
    if (!selected) return;
    const scenePosition = this.resolveScenePosition(selected);
    if (scenePosition) this.cameraController.focusOn(scenePosition);
  }

  /**
   * Smoothly flies the camera in to a close, size-appropriate framing distance from whatever's
   * currently selected, along whatever direction it's currently being viewed from — the Zoom
   * hotkey (see `handleKeyDown`). Unlike `snapToSelection`, this also changes distance, not just
   * what's centered — same normalized-framing idea as the inspector sidebar's camera (see
   * `boundingRadiusKm`/`InspectorScene.setObject`), just expressed in this scene's AU-based units.
   */
  private zoomToSelection(): void {
    const selected = useAppStore.getState().selected;
    if (!selected) return;
    const scenePosition = this.resolveScenePosition(selected);
    if (!scenePosition) return;
    const radiusSceneUnits = boundingRadiusKm(selected) / AU_KM;
    this.cameraController.flyTo(scenePosition, radiusSceneUnits * ZOOM_FRAMING_DISTANCE_FACTOR);
  }

  /** Instantly sets the camera's overall distance-to-focus (in AU) — the zoom slider (ZoomSlider.tsx), which needs live, un-eased feedback while being dragged rather than `flyTo`'s animated transition. See `CameraController.setDistance`. */
  setZoomDistance(distanceAU: number): void {
    this.cameraController.setDistance(distanceAU);
  }

  /** Pushes the camera's current distance-to-focus to the store if it's changed meaningfully since the last push (see CAMERA_DISTANCE_SYNC_THRESHOLD) — cheap to call every frame, since the guard makes it a no-op while the camera's stationary. */
  private maybeSyncCameraDistance(distanceAU: number): void {
    const previous = this.lastSyncedCameraDistanceAU;
    if (previous > 0 && Math.abs(distanceAU - previous) / previous < CAMERA_DISTANCE_SYNC_THRESHOLD) return;
    this.lastSyncedCameraDistanceAU = distanceAU;
    useAppStore.getState().setCameraDistanceAU(distanceAU);
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    // WASD/QE flight (see CameraController.setKey) — held, so it's tracked on keyup too.
    if (this.cameraController.setKey(event.code, true, event.shiftKey)) return;

    switch (event.key.toLowerCase()) {
      case 'f':
        this.snapToSelection();
        break;
      case 'z':
        this.zoomToSelection();
        break;
    }
  };

  /** Unfiltered by focus, unlike keydown: a release must always land, or the camera keeps flying. */
  private handleKeyUp = (event: KeyboardEvent): void => {
    this.cameraController.setKey(event.code, false, event.shiftKey);
  };

  private handleBlur = (): void => {
    this.cameraController.releaseKeys();
  };

  /**
   * Clears a selection whose body the filter panel has just hidden.
   *
   * A hidden body is already unpickable by construction (its `filterMask` zeroes the pick pass's
   * point size), but that only stops *new* selections. An
   * existing one is worse than it sounds: a selected body draws its orbit and a to-scale sphere (see
   * handleSelectionChange), so a hidden Bishop ring would go on showing a 1,000 km sphere and a full
   * orbit ring — the object would still be plainly on the map after being switched off.
   *
   * Both kinds the filter panel can hide, asked of the same `filterMask` their visible and pick
   * passes read — so neither answer can disagree with what is on screen. Minor moons, planets and
   * moons are not filtered at all, so they never qualify.
   */
  private dropSelectionOfHiddenBodies(): void {
    const store = useAppStore.getState();
    const hidden = (object: InspectableObject | null): boolean => {
      if (object === null) return false;
      const syntheticIndex = this.syntheticField?.indexOf(object.id);
      if (syntheticIndex !== undefined) return !this.syntheticField!.isVisibleAt(syntheticIndex);
      const minorPlanetIndex = minorPlanetIndexFromId(object.id);
      if (minorPlanetIndex !== null && this.minorPlanetField) {
        return !this.minorPlanetField.isVisibleAt(minorPlanetIndex);
      }
      return false;
    };
    const { selected, comparison } = store;

    // `select(null)` clears *both* slots, so when only the selected body went away the comparison has
    // to be promoted rather than thrown out with it — otherwise hiding one end of a transit
    // measurement silently discards the other, which is still on screen.
    if (hidden(selected) && comparison !== null && !hidden(comparison)) {
      store.swapSelection();
      store.clearComparison();
      return;
    }
    if (hidden(comparison)) store.clearComparison();
    if (hidden(selected)) store.select(null);
  }

  private handleSelectionChange(selected: InspectableObject | null): void {
    // Before setSelection, so the new selection comes up in the right face rather than flashing the
    // other one first.
    if (selected) this.selectedBodySphere.setView(resolveBodyView(selected, useAppStore.getState().bodyView));
    const minorPlanetIndex = selected ? minorPlanetIndexFromId(selected.id) : null;
    const minorMoonIndex = selected ? minorMoonIndexFromId(selected.id) : null;

    if (minorPlanetIndex !== null && this.minorPlanetField) {
      const elements = this.minorPlanetField.getOrbitalElementsAt(minorPlanetIndex);
      const truePosition = this.minorPlanetField.getTruePositionAt(minorPlanetIndex);
      this.selectedOrbit.setSelection(elements, truePosition);
      this.selectedBodySphere.setSelection(
        this.minorPlanetField.getRadiusKmAt(minorPlanetIndex),
        truePosition,
        this.floatingOrigin.origin,
        {
          identity: this.minorPlanetField.getDesignationAt(minorPlanetIndex),
          spectralType: this.minorPlanetField.getSpectralTypeAt(minorPlanetIndex, elements.a),
        },
        selected?.habitat,
        selected?.id,
      );
    } else if (minorMoonIndex !== null && this.minorMoonField) {
      const elements = this.minorMoonField.getOrbitalElementsAt(minorMoonIndex);
      const truePosition = this.minorMoonField.getTruePositionAt(minorMoonIndex);
      const parentPosition = this.minorMoonField.getParentPositionAt(minorMoonIndex);
      this.selectedOrbit.setSelection(elements, truePosition, parentPosition);
      this.selectedBodySphere.setSelection(
        this.minorMoonField.getRadiusKmAt(minorMoonIndex),
        truePosition,
        this.floatingOrigin.origin,
        {
          identity: this.minorMoonField.getDesignationAt(minorMoonIndex),
          // No real spectral-classification concept applies to a moon — same icy default
          // ShapeFactory falls back to for the inspector (see DEFAULT_ICY_SPECTRAL_TYPE).
          spectralType: DEFAULT_ICY_SPECTRAL_TYPE,
        },
        selected?.habitat,
        selected?.id,
      );
    } else if (selected?.kind === 'synthetic') {
      // Rendered like a minor planet, not a planet/moon (see PlanetMarkers/PlanetSphereField): no
      // always-on to-scale sphere, so the selected one needs the same to-scale-on-selection
      // treatment a minor planet/minor moon gets instead.
      const truePositionAU =
        selected.parentId !== undefined ? this.selectParentRelativeOrbit(selected.id) : this.selectHeliocentricOrbit(selected.id);
      // A statite hovers on sunlight rather than orbiting, so the elements it carries are only the
      // placement device that puts it where it is — see `CelestialObject.hovers`. Keep the marker,
      // drop the loop: drawing one would be inventing an orbit the body doesn't have.
      if (selected.hovers) this.selectedOrbit.setSelection(null, truePositionAU ?? null);
      this.selectedBodySphere.setSelection(
        selected.physical.radiusKm ?? 0,
        truePositionAU ?? null,
        this.floatingOrigin.origin,
        undefined,
        selected.habitat,
        selected.id,
      );
    } else if (selected?.kind === 'moon') {
      this.selectParentRelativeOrbit(selected.id);
      // Major moons get PlanetSphereField's always-on-zoom sphere instead — this only ever
      // renders a to-scale mesh for the selected minor planet/minor moon/synthetic body (see its class comment).
      this.selectedBodySphere.setSelection(0, null, this.floatingOrigin.origin);
    } else {
      this.selectedOrbit.setSelection(null, null);
      this.selectedBodySphere.setSelection(0, null, this.floatingOrigin.origin);
    }
    this.selectedOrbit.updateOrigin(this.floatingOrigin.origin);
  }

  /**
   * A heliocentric body's (a planet, minor planet, or heliocentric-orbit synthetic body's) own
   * elements are already what's needed — no parent offset. Returns the resolved position so
   * callers (synthetic-body selection) can reuse it for `selectedBodySphere` too, or undefined if
   * `id` isn't a known body (clearing the highlight either way).
   */
  private selectHeliocentricOrbit(id: string): Vector3AU | undefined {
    const body = this.celestialBodies.find((candidate) => candidate.id === id);
    if (!body) {
      this.selectedOrbit.setSelection(null, null);
      return undefined;
    }
    const truePositionAU = computePosition(body.elements, this.epochJD);
    this.selectedOrbit.setSelection(body.elements, truePositionAU);
    return truePositionAU;
  }

  /**
   * A parent-relative body's (a moon's, or a parent-relative synthetic body's) elements are
   * relative to its parent (see `CelestialObject.parentId`), so this also resolves the parent's
   * current heliocentric position, both to offset the highlighted orbit loop into the right place
   * and to get the body's own absolute position. Returns that absolute position so callers
   * (synthetic-body selection) can reuse it for `selectedBodySphere` too, or undefined if `id`
   * isn't a known body or has no resolvable parent.
   */
  private selectParentRelativeOrbit(id: string): Vector3AU | undefined {
    const body = this.celestialBodies.find((candidate) => candidate.id === id);
    const parent = body?.parentId ? this.celestialBodies.find((candidate) => candidate.id === body.parentId) : undefined;
    if (!body || !parent) {
      this.selectedOrbit.setSelection(null, null);
      return undefined;
    }
    const parentPositionAU = computePosition(parent.elements, this.epochJD);
    const truePositionAU = addVectorsAU(parentPositionAU, computePosition(body.elements, this.epochJD));
    this.selectedOrbit.setSelection(body.elements, truePositionAU, parentPositionAU);
    return truePositionAU;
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
      useAppStore.getState().setMinorPlanetTotalCount(decoded.count);
      // The field builds itself in the default mode, so re-apply whatever the panel currently has —
      // the dataset loads asynchronously and the user may well have changed it in the meantime.
      field.setColorMode(useAppStore.getState().minorPlanetColorMode);
      const visibleCount = field.applyFilters(useAppStore.getState().minorPlanetFilters);
      useAppStore.getState().setMinorPlanetVisibleCount(visibleCount);
    } catch (error) {
      console.error('Failed to load minor planets:', error);
    }
  }

  private async loadMinorMoonsAsync(epochJD: number): Promise<void> {
    try {
      const records = await loadMinorMoons();
      if (this.disposed) return;

      const field = new MinorMoonField(records, this.celestialBodies, epochJD, this.renderer.getPixelRatio());
      field.updateOrigin(this.floatingOrigin.origin);
      this.scene.add(field.points);
      this.minorMoonField = field;
    } catch (error) {
      console.error('Failed to load minor moons:', error);
    }
  }

  private handleResize = (): void => {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.viewportHeightPx = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.selectedBodySphere.handleResize(width, height);

    // Constant-pixel-size markers (see markers.ts) depend on FOV and viewport height, not camera
    // distance — recomputing per resize is enough, no need to do this every frame.
    const scaleFactor = screenSpaceScaleFactor(this.camera, height);
    applyScreenSpaceScale(this.sun, scaleFactor);
    this.planetMarkers.applyScreenScale(scaleFactor);
    this.selectedOrbit.applyScreenScale(scaleFactor);
    this.selectionLink.applyScreenScale(scaleFactor);
  };

  private maybeRebaseOrigin(): void {
    const delta = this.floatingOrigin.rebaseIfNeeded(this.cameraController.controls.target);
    if (!delta) return;

    this.camera.position.sub(delta);
    this.cameraController.controls.target.sub(delta);
    this.cameraController.applyRebaseDelta(delta);

    this.sun.position.copy(toSceneVectorRelative(ZERO_AU, this.floatingOrigin.origin));
    this.sunLight.position.copy(toSceneVectorRelative(ZERO_AU, this.floatingOrigin.origin));
    this.orbits.updateOrigin(this.floatingOrigin.origin);
    this.planetMarkers.updatePositions(this.epochJD, this.floatingOrigin.origin);
    this.planetSphereField.syncPositionsFrom(this.planetMarkers);
    this.minorMoonField?.updateOrigin(this.floatingOrigin.origin);
    this.minorPlanetField?.updateOrigin(this.floatingOrigin.origin);
    this.syntheticField?.updateOrigin(this.floatingOrigin.origin);
    this.selectedOrbit.updateOrigin(this.floatingOrigin.origin);
    this.selectionLink.updateOrigin(this.floatingOrigin.origin);
    this.selectedBodySphere.updateOrigin(this.floatingOrigin.origin);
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
    this.maybeSyncCameraDistance(focusDistance);

    // Cheap regardless of dataset size: a few dozen distance checks for planets/major moons, plus
    // exactly one for the selected minor planet/minor moon (see each class's comment for why).
    this.planetSphereField.updateVisibility(this.camera, this.viewportHeightPx, this.planetMarkers);
    this.camera.updateMatrixWorld();
    this.planetSphereField.update(performance.now() / 1000, this.camera);
    this.selectedBodySphere.updateVisibility(this.camera, this.viewportHeightPx);

    this.renderer.render(this.scene, this.camera);
    // See SelectedBodySphere's class doc comment: fully separate renderer/canvas/camera, synced to
    // `this.camera` internally — not this class's concern beyond calling it once per frame.
    this.selectedBodySphere.render(this.camera);
  };

  dispose(): void {
    this.disposed = true;
    this.unsubscribeSelection();
    this.unsubscribeBodyView();
    this.unsubscribeFilters();
    this.unsubscribeColorMode();
    this.unsubscribeComparison();
    cancelAnimationFrame(this.animationHandle);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('click', this.handleClick);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.cameraController.dispose();
    this.planetSphereField.dispose();
    this.syntheticField?.dispose();
    this.selectedBodySphere.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

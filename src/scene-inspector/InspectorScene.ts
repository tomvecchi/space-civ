import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { InspectableObject } from '../data/CelestialObject';
import { AsteroidShapeGenerator, DEFAULT_ICY_SPECTRAL_TYPE } from './shapes/AsteroidGeometry';
import { boundingRadiusKm, buildIrregularBodyMaterial, buildShapeMesh } from './shapes/ShapeFactory';

/** Camera distance as a multiple of the object's bounding radius — this is what makes framing "normalized": a 5km asteroid and a 60,000km planet both end up filling the viewport the same way. */
const FRAMING_DISTANCE_FACTOR = 3;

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
 */
export class InspectorScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private mesh?: THREE.Mesh;
  private resizeObserver: ResizeObserver;
  private animationHandle = 0;
  private container: HTMLElement;
  private shapeGenerator = new AsteroidShapeGenerator();
  /** Last value handed to `onScaleChange`, to keep OrbitControls' damping from re-rendering the sidebar every frame with an imperceptibly different number. 0 means "nothing on screen". */
  private lastKmPerPixel = 0;
  /** Bumped on every clear()/setObject() call so a since-superseded async generation (e.g. the user picked a different object, possibly not even an 'irregular' one, before the previous one's worker round-trip finished) can recognize itself as stale and discard its result instead of overwriting whatever's now showing. */
  private currentObjectToken = 0;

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

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1_000_000);
    this.camera.position.set(0, 0, 3);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(3, 2, 4);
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

  setObject(object: InspectableObject): void {
    this.clear();
    const token = this.currentObjectToken;
    const radiusKm = boundingRadiusKm(object);

    if (object.shapeType !== 'irregular') {
      this.mesh = buildShapeMesh(object);
      this.scene.add(this.mesh);
      this.frameCamera(radiusKm);
      return;
    }

    this.onLoadingChange?.(true);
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
        geometry.scale(radiusKm, radiusKm, radiusKm);
        this.mesh = new THREE.Mesh(geometry, buildIrregularBodyMaterial(spectralType));
        this.scene.add(this.mesh);
        this.frameCamera(radiusKm);
        this.onLoadingChange?.(false);
      })
      .catch((error: unknown) => {
        console.error('Failed to generate asteroid shape:', error);
        if (token !== this.currentObjectToken) return;
        // Fall back to a plain sphere rather than leaving the viewport empty forever.
        this.mesh = buildShapeMesh({ ...object, shapeType: 'sphere', physical: { ...object.physical, radiusKm } });
        this.scene.add(this.mesh);
        this.frameCamera(radiusKm);
        this.onLoadingChange?.(false);
      });
  }

  private frameCamera(radiusKm: number): void {
    const distance = radiusKm * FRAMING_DISTANCE_FACTOR;
    this.camera.near = Math.max(distance / 1000, 1e-4);
    this.camera.far = distance * 1000;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 0, distance);
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = distance * 0.2;
    this.controls.maxDistance = distance * 5;
  }

  clear(): void {
    this.currentObjectToken++;
    this.onLoadingChange?.(false);
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh = undefined;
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
      this.mesh && heightPx > 0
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

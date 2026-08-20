import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { InspectableObject } from '../data/CelestialObject';
import { boundingRadiusKm, buildShapeMesh } from './shapes/ShapeFactory';

/** Camera distance as a multiple of the object's bounding radius — this is what makes framing "normalized": a 5km asteroid and a 60,000km planet both end up filling the viewport the same way. */
const FRAMING_DISTANCE_FACTOR = 3;

/**
 * The sidebar's standalone Three.js scene: its own renderer, camera, lights, and OrbitControls,
 * fully decoupled from the main map's camera — spinning the inspected object never touches the
 * map's view. Renders exactly one object at a time.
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

  constructor(container: HTMLElement) {
    this.container = container;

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

    this.mesh = buildShapeMesh(object);
    this.scene.add(this.mesh);

    const radiusKm = boundingRadiusKm(object);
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

  private animate = (): void => {
    this.animationHandle = requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.animationHandle);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const NEAR_FACTOR = 0.001;
const FAR_FACTOR = 2000;
const ABSOLUTE_NEAR_MIN = 1e-6;
const ABSOLUTE_NEAR_MAX = 10;
const ABSOLUTE_FAR_MIN = 10;
const ABSOLUTE_FAR_MAX = 20000;

/**
 * Wraps Three.js's stock OrbitControls — whose wheel-zoom already dollies the camera by a
 * constant multiplicative factor per tick, i.e. it's already "log-scaled" in camera distance,
 * exactly the behaviour needed to move smoothly across the solar system's ~10 orders of
 * magnitude of scale — and adds the two things it doesn't do on its own: near/far clip planes
 * that track the current distance-to-focus, and a focus-reassignment helper used when the user
 * clicks an object.
 */
export class CameraController {
  readonly controls: OrbitControls;
  private camera: THREE.PerspectiveCamera;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 1e-4;
    this.controls.maxDistance = 3000;
  }

  /** Re-centers the orbit target on a scene-space position (e.g. a clicked object), keeping the current viewing offset/angle. */
  focusOn(scenePosition: THREE.Vector3): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    this.controls.target.copy(scenePosition);
    this.camera.position.copy(scenePosition).add(offset);
  }

  /** Called once per frame: advances damping and adapts clip planes to the current zoom level. */
  update(): void {
    this.controls.update();

    const distance = Math.max(this.controls.getDistance(), 1e-6);
    const near = THREE.MathUtils.clamp(distance * NEAR_FACTOR, ABSOLUTE_NEAR_MIN, ABSOLUTE_NEAR_MAX);
    const far = THREE.MathUtils.clamp(distance * FAR_FACTOR, ABSOLUTE_FAR_MIN, ABSOLUTE_FAR_MAX);

    // Only touch the projection matrix when the clip planes have actually moved meaningfully —
    // avoids per-frame matrix recompute churn while the camera is stationary or barely drifting.
    if (Math.abs(this.camera.near - near) / near > 0.05 || Math.abs(this.camera.far - far) / far > 0.05) {
      this.camera.near = near;
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
  }
}

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const NEAR_FACTOR = 0.001;
const FAR_FACTOR = 2000;
// Low enough that the Zoom hotkey (see MapScene.zoomToSelection) can actually get close enough to
// resolve a small moon or minor planet/minor moon as a to-scale sphere (MIN_RESOLVED_DIAMETER_PX)
// rather than stalling at a distance where it's still just a marker dot — a ~10km-radius moon
// needs a camera distance on the order of 1e-7 AU to read as more than a couple of pixels, well
// below what this floor used to allow (1e-6 AU, tuned back when every marker was a fixed-pixel
// sprite and there was no reason to get this close). Safe to go this low specifically because the
// renderer already uses a logarithmic depth buffer (see MapScene's WebGLRenderer options) — that's
// exactly the huge near/far dynamic range it exists to handle.
const ABSOLUTE_NEAR_MIN = 1e-10;
const ABSOLUTE_NEAR_MAX = 10;
const ABSOLUTE_FAR_MIN = 10;
const ABSOLUTE_FAR_MAX = 20000;

/** OrbitControls' distance-to-focus clamp, exported so the zoom slider (ZoomSlider.tsx) can map its log-scale track to exactly the range the camera can actually reach. */
export const CAMERA_MIN_DISTANCE_AU = 1e-9;
export const CAMERA_MAX_DISTANCE_AU = 3000;

/** How long an animated camera move (see `focusOn`/`flyTo`) takes, in milliseconds. */
const TRANSITION_DURATION_MS = 900;

interface CameraTransition {
  startPosition: THREE.Vector3;
  startTarget: THREE.Vector3;
  endPosition: THREE.Vector3;
  endTarget: THREE.Vector3;
  startTimeMs: number;
}

/** Eases in and out rather than moving at constant velocity — a raw lerp reads as an abrupt start/stop, this is gentle at both ends and briskest in the middle. */
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Wraps Three.js's stock OrbitControls — whose wheel-zoom already dollies the camera by a
 * constant multiplicative factor per tick, i.e. it's already "log-scaled" in camera distance,
 * exactly the behaviour needed to move smoothly across the solar system's ~10 orders of
 * magnitude of scale — and adds the two things it doesn't do on its own: near/far clip planes
 * that track the current distance-to-focus, and animated focus/zoom moves used when the user
 * selects an object (see `focusOn`/`flyTo`, driven by MapScene's Focus/Zoom hotkeys).
 *
 * `focusOn`/`flyTo` animate the camera to a new position/target over `TRANSITION_DURATION_MS`
 * rather than jumping instantly, advanced once per frame from `update()` (see `advanceTransition`).
 * This is safe to do by directly overwriting `camera.position`/`controls.target` each frame rather
 * than going through some OrbitControls-native "move to" API (it doesn't have one): OrbitControls'
 * own `update()` re-derives its internal spherical state from *whatever* `camera.position` and
 * `controls.target` currently are at the top of every call, rather than trusting cached state from
 * the previous frame — so it treats wherever this class's animation leaves them as the new
 * baseline instead of fighting it.
 */
export class CameraController {
  readonly controls: OrbitControls;
  private camera: THREE.PerspectiveCamera;
  private transition: CameraTransition | null = null;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    // See ABSOLUTE_NEAR_MIN's comment: low enough for the Zoom hotkey to close in on a small
    // moon/minor planet without this floor cutting the approach short first.
    this.controls.minDistance = CAMERA_MIN_DISTANCE_AU;
    this.controls.maxDistance = CAMERA_MAX_DISTANCE_AU;

    // Manual drag/wheel-zoom/pan takes over from an in-flight animated move rather than fighting
    // it — OrbitControls fires 'start' for all three of those input kinds.
    this.controls.addEventListener('start', () => {
      this.transition = null;
    });
  }

  /** Smoothly recenters the orbit target on a scene-space position (e.g. a selected object), keeping the current camera-to-target offset — so the viewing angle and distance don't change, just what's centered. See `flyTo` to also change distance. */
  focusOn(scenePosition: THREE.Vector3): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    this.beginTransition(scenePosition.clone().add(offset), scenePosition.clone());
  }

  /**
   * Smoothly moves the camera to `distance` from `scenePosition`, along the camera's *current*
   * viewing direction (so the angle you're looking from doesn't change, just how close you are).
   * Used by the "zoom to selection" hotkey to frame an object at a size-appropriate distance.
   */
  flyTo(scenePosition: THREE.Vector3, distance: number): void {
    const currentOffset = this.camera.position.clone().sub(this.controls.target);
    const direction = currentOffset.lengthSq() > 1e-20 ? currentOffset.normalize() : new THREE.Vector3(0, 0, 1);
    this.beginTransition(scenePosition.clone().add(direction.multiplyScalar(distance)), scenePosition.clone());
  }

  /**
   * Instantly sets the camera's distance from the current orbit target, along the current viewing
   * direction — used by the zoom slider, whose `input` events already fire continuously during a
   * drag, so the drag itself is what supplies the smoothness; layering `flyTo`'s eased transition
   * on top would fight itself across overlapping in-flight animations and feel laggy. Cancels any
   * in-flight animated move, same as manual drag/wheel/pan input.
   */
  setDistance(distance: number): void {
    this.transition = null;
    const currentOffset = this.camera.position.clone().sub(this.controls.target);
    const direction = currentOffset.lengthSq() > 1e-20 ? currentOffset.normalize() : new THREE.Vector3(0, 0, 1);
    this.camera.position.copy(this.controls.target).addScaledVector(direction, distance);
  }

  private beginTransition(endPosition: THREE.Vector3, endTarget: THREE.Vector3): void {
    this.transition = {
      startPosition: this.camera.position.clone(),
      startTarget: this.controls.target.clone(),
      endPosition,
      endTarget,
      startTimeMs: performance.now(),
    };
  }

  /**
   * Shifts an in-flight animated move by a floating-origin rebase delta, mirroring how MapScene
   * shifts `camera.position`/`controls.target` on rebase — otherwise a rebase mid-flight would
   * leave the animation interpolating toward a start/end pair still expressed in the old origin's
   * frame, producing a visible jump. No-op while nothing's animating.
   */
  applyRebaseDelta(delta: THREE.Vector3): void {
    if (!this.transition) return;
    this.transition.startPosition.sub(delta);
    this.transition.startTarget.sub(delta);
    this.transition.endPosition.sub(delta);
    this.transition.endTarget.sub(delta);
  }

  private advanceTransition(): void {
    const transition = this.transition;
    if (!transition) return;
    const t = THREE.MathUtils.clamp((performance.now() - transition.startTimeMs) / TRANSITION_DURATION_MS, 0, 1);
    const eased = easeInOutCubic(t);
    this.camera.position.lerpVectors(transition.startPosition, transition.endPosition, eased);
    this.controls.target.lerpVectors(transition.startTarget, transition.endTarget, eased);
    if (t >= 1) this.transition = null;
  }

  /** Called once per frame: advances any in-flight animated move, then advances damping and adapts clip planes to the current zoom level. */
  update(): void {
    this.advanceTransition();
    this.controls.update();

    // This floor only guards against a literal-zero distance (avoiding near/far collapsing to 0);
    // it must stay well below minDistance (1e-9) or it would silently override real close-up
    // distances and push `near` out to roughly where the camera actually is, clipping whatever's
    // being zoomed in on. (Harmless dead code before minDistance was lowered for the Zoom hotkey,
    // since distance could never actually get this small — now it can.)
    const distance = Math.max(this.controls.getDistance(), 1e-12);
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

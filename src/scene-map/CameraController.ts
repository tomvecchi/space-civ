import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CLOSE_SHARE, flyStep, FLY_STANDOFF_KM, LOOK_PIVOT_MIN_KM, pointerNdc, wheelPixels } from '../scene-inspector/surfaceFlight';
import { AU_KM } from '../orbital-mechanics/coordinates';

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

/**
 * How close OrbitControls itself lets the camera come to its target — below CAMERA_MIN_DISTANCE_AU, the
 * zoom slider's range, so flying to a surface (see SurfaceProbe) can bring the camera to eye height
 * over a deck and its pivot just in front of it, a metre or so: 1e-9 AU is 150 m.
 */
const CONTROLS_MIN_DISTANCE_AU = 1e-14;

/**
 * Something the wheel flies to the surface of (see surfaceFlight.ts) rather than zooming toward the
 * orbit target: the selected body's to-scale view. `covers` is the cheap test, made as the wheel turns
 * — whether a ray from the camera through the cursor passes near it at all; `distance` the raycast,
 * made once a frame, to its first solid surface along the ray, if any; `radius` its size.
 */
export interface SurfaceProbe {
  covers(ray: THREE.Ray): boolean;
  distance(raycaster: THREE.Raycaster): number | undefined;
  radius(): number;
}

/** How long an animated camera move (see `focusOn`/`flyTo`) takes, in milliseconds. */
const TRANSITION_DURATION_MS = 900;

/**
 * How far a held movement key carries the camera per second, as a multiple of its distance to the
 * orbit target. Relative rather than absolute for the same reason wheel-zoom is multiplicative: the
 * map spans ~10 orders of magnitude, and a fixed speed would crawl across the outer system and
 * overshoot a moon system in a single frame.
 */
const FLY_SPEED_PER_DISTANCE = 0.8;
/** Shift's multiplier on FLY_SPEED_PER_DISTANCE. */
const FLY_BOOST = 4;
/** Caps a frame's step, so a hitch (a tab switch, a long GC pause) doesn't fling the camera. */
const MAX_FLY_STEP_S = 0.1;

/**
 * Movement keys, by `KeyboardEvent.code` — the physical key, so WASD stays under the left hand on
 * AZERTY and Dvorak too. Each entry is [right, up, forward] in the camera's own frame.
 */
const FLY_KEYS: Record<string, [number, number, number]> = {
  KeyW: [0, 0, 1],
  KeyS: [0, 0, -1],
  KeyA: [-1, 0, 0],
  KeyD: [1, 0, 0],
  KeyE: [0, 1, 0],
  KeyQ: [0, -1, 0],
};

/** Free-look radians per pixel of drag, per viewport height — the same feel as OrbitControls' default rotateSpeed of 1. */
const LOOK_RADIANS_PER_HEIGHT = 2 * Math.PI;
/** Free-look stops this far short of looking straight along the up axis, where OrbitControls' spherical coordinates degenerate and the view would flip. */
const LOOK_POLE_MARGIN_RAD = 0.01;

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
  /** Movement keys currently held — see FLY_KEYS. */
  private heldKeys = new Set<string>();
  private boost = false;
  private lastUpdateMs = performance.now();
  private domElement: HTMLElement;
  /** The pointer driving a free-look drag, and where it last was — see handleLookStart. */
  private look: { pointerId: number; x: number; y: number } | null = null;
  private probe: SurfaceProbe | null = null;
  /** Wheel movement waiting for the next frame's flight to the probe's surface, and where the cursor was. */
  private pendingFly?: { deltaPx: number; pointer: THREE.Vector2 };
  private raycaster = new THREE.Raycaster();

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;
    // Registered before OrbitControls' own pointerdown, and as a capture listener, so it runs first
    // and can take the gesture away from it — see handleLookStart.
    domElement.addEventListener('pointerdown', this.handleLookStart, { capture: true });
    // Likewise ahead of OrbitControls' own wheel zoom, to take the wheel when it's over the probe.
    domElement.addEventListener('wheel', this.handleWheel, { capture: true, passive: false });
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    // See ABSOLUTE_NEAR_MIN's comment: low enough for the Zoom hotkey to close in on a small
    // moon/minor planet without this floor cutting the approach short first.
    this.controls.minDistance = CONTROLS_MIN_DISTANCE_AU;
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

  /**
   * Feeds a key press or release to the WASD fly controls (see FLY_KEYS); returns whether the key was
   * one of them. Flying moves the camera and its orbit target together, so the view's angle and
   * distance-to-focus are kept and drag-orbiting afterwards pivots around a point the same distance
   * ahead — this is what gets the camera *through* space, where wheel-zoom can only close in on the
   * target and never pass it.
   */
  setKey(code: string, down: boolean, shift: boolean): boolean {
    this.boost = shift;
    if (!(code in FLY_KEYS)) return false;
    if (down) {
      this.heldKeys.add(code);
      this.transition = null;
    } else {
      this.heldKeys.delete(code);
    }
    return true;
  }

  /** Lets go of every movement key — for when the window loses focus and the matching keyups will never arrive. */
  releaseKeys(): void {
    this.heldKeys.clear();
    this.boost = false;
  }

  private advanceFlight(dtS: number): void {
    if (this.heldKeys.size === 0) return;
    const move = new THREE.Vector3();
    for (const code of this.heldKeys) {
      const [right, up, forward] = FLY_KEYS[code];
      move.x += right;
      move.y += up;
      move.z -= forward; // the camera looks down its own −Z
    }
    if (move.lengthSq() === 0) return;
    const speed = this.controls.getDistance() * FLY_SPEED_PER_DISTANCE * (this.boost ? FLY_BOOST : 1);
    move.normalize().applyQuaternion(this.camera.quaternion).multiplyScalar(speed * dtS);
    this.camera.position.add(move);
    this.controls.target.add(move);
  }

  /**
   * Shift + right-drag turns the camera in place — free-look — instead of orbiting it around the
   * target. OrbitControls would otherwise claim this gesture (its right button pans, and a modifier
   * swaps that to orbit), so it's switched off for the duration of the drag; its pointerdown handler
   * runs after this one and bails out on `enabled === false`.
   */
  private handleLookStart = (event: PointerEvent): void => {
    if (event.button !== 2 || !event.shiftKey || this.look) return;
    this.transition = null;
    this.controls.enabled = false;
    this.look = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    this.domElement.setPointerCapture(event.pointerId);
    this.domElement.addEventListener('pointermove', this.handleLookMove);
    this.domElement.addEventListener('pointerup', this.handleLookEnd);
    this.domElement.addEventListener('pointercancel', this.handleLookEnd);
  };

  private handleLookMove = (event: PointerEvent): void => {
    const look = this.look;
    if (!look || event.pointerId !== look.pointerId) return;
    const radiansPerPx = LOOK_RADIANS_PER_HEIGHT / Math.max(this.domElement.clientHeight, 1);
    this.turnInPlace(-(event.clientX - look.x) * radiansPerPx, -(event.clientY - look.y) * radiansPerPx);
    look.x = event.clientX;
    look.y = event.clientY;
  };

  private handleLookEnd = (event: PointerEvent): void => {
    if (!this.look || event.pointerId !== this.look.pointerId) return;
    this.look = null;
    this.controls.enabled = true;
    if (this.domElement.hasPointerCapture(event.pointerId)) this.domElement.releasePointerCapture(event.pointerId);
    this.domElement.removeEventListener('pointermove', this.handleLookMove);
    this.domElement.removeEventListener('pointerup', this.handleLookEnd);
    this.domElement.removeEventListener('pointercancel', this.handleLookEnd);
  };

  /**
   * Swings the orbit target around the camera rather than the camera around the target: yaw about
   * the up axis, then pitch about the camera's right. The target stays at the same distance, so the
   * zoom level (and everything keyed to it — clip planes, fog, the zoom slider) is unchanged, and
   * an ordinary drag afterwards orbits the new point straight ahead.
   */
  private turnInPlace(yawRad: number, pitchRad: number): void {
    const up = this.camera.up;
    const offset = this.controls.target.clone().sub(this.camera.position);
    offset.applyAxisAngle(up, yawRad);
    // Clamp the pitch so the view never passes over the pole (see LOOK_POLE_MARGIN_RAD).
    const elevation = Math.asin(THREE.MathUtils.clamp(offset.clone().normalize().dot(up), -1, 1));
    const limit = Math.PI / 2 - LOOK_POLE_MARGIN_RAD;
    const clampedPitch = THREE.MathUtils.clamp(elevation + pitchRad, -limit, limit) - elevation;
    const right = new THREE.Vector3().crossVectors(offset, up).normalize();
    if (right.lengthSq() > 0) offset.applyAxisAngle(right, clampedPitch);
    this.controls.target.copy(this.camera.position).add(offset);
  }

  dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handleLookStart, { capture: true });
    this.domElement.removeEventListener('wheel', this.handleWheel, { capture: true });
    this.domElement.removeEventListener('pointermove', this.handleLookMove);
    this.domElement.removeEventListener('pointerup', this.handleLookEnd);
    this.domElement.removeEventListener('pointercancel', this.handleLookEnd);
    this.controls.dispose();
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

  /** What the wheel flies to the surface of, when it's under the cursor — see SurfaceProbe. */
  setSurfaceProbe(probe: SurfaceProbe | null): void {
    this.probe = probe;
  }

  private handleWheel = (event: WheelEvent): void => {
    if (!this.probe || !this.controls.enabled) return;
    this.raycaster.setFromCamera(pointerNdc(event, this.domElement), this.camera);
    if (!this.probe.covers(this.raycaster.ray)) return;
    // Ours, not OrbitControls' zoom toward its target.
    event.preventDefault();
    event.stopImmediatePropagation();
    this.transition = null;
    this.pendingFly = { deltaPx: (this.pendingFly?.deltaPx ?? 0) + wheelPixels(event), pointer: pointerNdc(event, this.domElement) };
  };

  /**
   * The wheel over the probe: flies toward its surface under the cursor (see surfaceFlight.ts), once a
   * frame however many wheel events came in. Under the cursor but no surface hit — through a gap in it —
   * the step is taken toward the orbit target's distance instead.
   */
  private advanceSurfaceFlight(): void {
    const fly = this.pendingFly;
    this.pendingFly = undefined;
    if (!fly || !this.probe) return;
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(fly.pointer, this.camera);
    const distance = this.probe.distance(this.raycaster) ?? this.controls.getDistance();
    const { position, target } = flyStep(this.raycaster.ray, this.camera.getWorldDirection(new THREE.Vector3()), distance, fly.deltaPx, {
      standoff: FLY_STANDOFF_KM / AU_KM,
      maxDistance: CAMERA_MAX_DISTANCE_AU,
      closeDistance: CLOSE_SHARE * this.probe.radius(),
      minPivot: LOOK_PIVOT_MIN_KM / AU_KM,
    });
    this.camera.position.copy(position);
    this.controls.target.copy(target);
  }

  /** Called once per frame: advances any in-flight animated move, wheel flight and WASD flight, then advances damping and adapts clip planes to the current zoom level. */
  update(): void {
    const nowMs = performance.now();
    const dtS = Math.min((nowMs - this.lastUpdateMs) / 1000, MAX_FLY_STEP_S);
    this.lastUpdateMs = nowMs;
    this.advanceTransition();
    this.advanceSurfaceFlight();
    this.advanceFlight(dtS);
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

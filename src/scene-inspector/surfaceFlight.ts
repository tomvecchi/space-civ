import * as THREE from 'three';

/**
 * Flying to a surface with the wheel — how both the inspector and the map's to-scale body view zoom
 * in on a habitat (or a rock): toward the first opaque surface under the cursor, each step a share of
 * the way there, so the camera closes on it ever more finely and never passes through it — where a
 * zoom toward an orbit target floating somewhere in space would carry the camera straight through a
 * hull and the decks behind it. Glass, clouds and water don't stop it, so it can fly in through a
 * window or an open end and settle onto a single deck.
 *
 * Distances are in whatever units the scene is (km in the inspector, AU on the map); the caller gives
 * the few that depend on them.
 */

/** Each 100 px of wheel covers this share of the way to the surface. */
export const FLY_SHARE_PER_100PX = 0.3;
/** The closest the camera comes to a surface, km: about eye height over a floor. */
export const FLY_STANDOFF_KM = 0.0015;
/**
 * Within this share of the body's radius of what it's looking at, the camera turns about itself, near
 * enough — its orbit pivot drawn in to LOOK_PIVOT_SHARE of the way — so dragging looks around from
 * where it is, rather than swinging it round a point across the habitat.
 */
export const CLOSE_SHARE = 0.05;
const LOOK_PIVOT_SHARE = 0.05;
/** The nearest the pivot comes, km. */
export const LOOK_PIVOT_MIN_KM = 0.001;

/** Whether `object` stops the camera flying through it: drawn, and opaque — glass, clouds and water don't. */
export function isSolid(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  if (!(object instanceof THREE.Mesh)) return false;
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  return materials.some((material) => material.visible && !material.transparent);
}

/** How far along `raycaster`'s ray the first solid surface of `root` is, or undefined if there's none. */
export function solidSurfaceDistance(raycaster: THREE.Raycaster, root: THREE.Object3D): number | undefined {
  return raycaster.intersectObject(root, true).find(({ object }) => isSolid(object))?.distance;
}

/** A wheel event's movement in pixels, lines and pages taken roughly as browsers scroll them. */
export function wheelPixels(event: WheelEvent): number {
  return event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1);
}

/** Where the cursor is, in normalised device coordinates over `element`. */
export function pointerNdc(event: { clientX: number; clientY: number }, element: HTMLElement): THREE.Vector2 {
  const rect = element.getBoundingClientRect();
  return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
}

/**
 * One wheel step along `ray` (from the camera, through the cursor) toward a surface `distance` away:
 * in (negative `deltaPx`) by a share of the way, never nearer than `standoff`; or out by the same share,
 * never farther than `maxDistance`. Returns the camera's new position and its new orbit pivot.
 *
 * The camera keeps facing the way it was (`forward`): it's moved along the cursor's ray, so what's under
 * the cursor stays under it, but its pivot is put straight ahead of it — an orbit control always turns
 * its camera to face the pivot, and one put on the cursor's ray swung the view round to the cursor at
 * every step. Straight ahead as far as the surface is while it's far; drawn in close in front once
 * it's within `closeDistance`, never nearer than `minPivot`.
 */
export function flyStep(
  ray: THREE.Ray,
  forward: THREE.Vector3,
  distance: number,
  deltaPx: number,
  limits: { standoff: number; maxDistance: number; closeDistance: number; minPivot: number },
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const share = Math.min(0.9, FLY_SHARE_PER_100PX * (Math.abs(deltaPx) / 100));
  const remaining =
    deltaPx < 0
      ? Math.max(limits.standoff, distance - share * Math.max(distance - limits.standoff, 0))
      : Math.min(distance / (1 - share), limits.maxDistance);
  const position = ray.origin.clone().addScaledVector(ray.direction, distance - remaining);
  const pivot = remaining < limits.closeDistance ? Math.min(remaining, Math.max(limits.minPivot, remaining * LOOK_PIVOT_SHARE)) : remaining;
  return { position, target: position.clone().addScaledVector(forward, pivot) };
}

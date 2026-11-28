import * as THREE from 'three';
import type { HabitatModel, HabitatView, SunAlignment } from './habitatModel';
import { varyLandByHull } from './landscape';

/**
 * The most hulls a cluster draws. A host far past the structural ceiling can pay for hundreds or
 * thousands of hulls (see rotatingHullCount); past this many the inspector shows a representative block
 * of them rather than grinding to a halt — the Hulls row still says how many there really are.
 */
export const MAX_DRAWN_HULLS = 64;

/** Gap between neighbouring hulls, as a fraction of one hull's bounding radius. */
const HULL_GAP = 0.15;

/**
 * Several identical hulls of one habitat, from one built hull: `count` copies (at most MAX_DRAWN_HULLS)
 * laid out on a square grid in the plane square to the sunlight, so no hull shades another's light —
 * YZ for a model aligned 'azimuth' (Sun along +X), XZ for one aligned 'axis' (Sun along +Y).
 *
 * The copies share the original's geometry and materials, so they cost draw calls but no memory —
 * all but their land, which each hull has its own of, under its own biome roll (see varyLandByHull). Each
 * frame the original is animated as usual and every copy takes its parts' rotations from it, so they
 * all turn together at the habitat's own rate.
 */
export function hullCluster(hull: HabitatModel, count: number, alignment: SunAlignment): HabitatModel {
  const drawn = Math.max(1, Math.min(count, MAX_DRAWN_HULLS));
  if (drawn === 1) return hull;

  const columns = Math.ceil(Math.sqrt(drawn));
  const rows = Math.ceil(drawn / columns);
  const pitch = 2 * (1 + HULL_GAP);
  const offsets: THREE.Vector3[] = [];
  for (let index = 0; index < drawn; index++) {
    const a = ((index % columns) - (columns - 1) / 2) * pitch;
    const b = (Math.floor(index / columns) - (rows - 1) / 2) * pitch;
    offsets.push(alignment === 'azimuth' ? new THREE.Vector3(0, b, a) : new THREE.Vector3(a, 0, b));
  }
  const reach = Math.max(...offsets.map((offset) => offset.length())) + 1;

  const block = new THREE.Group();
  block.scale.setScalar(1 / reach);
  // The copies' own land materials: outside the original's tree, so its dispose won't reach them.
  const landMaterials: THREE.Material[] = [];
  const copies = offsets.map((offset, index) => {
    const copy = index === 0 ? hull.object : hull.object.clone(true);
    landMaterials.push(...varyLandByHull(copy, index));
    copy.position.copy(offset);
    block.add(copy);
    return copy;
  });
  const object = new THREE.Group();
  object.add(block);

  // Every node of the original, and its counterpart in each copy — clone(true) keeps the order.
  const original = nodesOf(hull.object);
  const counterparts = copies.slice(1).map(nodesOf);

  return {
    object,
    boundingRadiusKm: hull.boundingRadiusKm * reach,
    viewDirection: hull.viewDirection,
    update(elapsedS: number, view?: HabitatView) {
      hull.update(elapsedS, view);
      for (const nodes of counterparts) {
        // The root keeps its own grid position; only what turns inside it is copied.
        for (let index = 1; index < original.length; index++) nodes[index].quaternion.copy(original[index].quaternion);
      }
    },
    dispose() {
      hull.dispose();
      for (const material of landMaterials) material.dispose();
    },
    orient(sun: THREE.Vector3, north: THREE.Vector3) {
      // The hull's own orient turns its reflections to the Sun (materials the copies share) and works
      // out the turn; the whole block takes that turn, and the hulls in it stay square to each other.
      hull.orient(sun, north);
      object.quaternion.copy(hull.object.quaternion);
      hull.object.quaternion.identity();
    },
  };
}

function nodesOf(root: THREE.Object3D): THREE.Object3D[] {
  const nodes: THREE.Object3D[] = [];
  root.traverse((node) => nodes.push(node));
  return nodes;
}

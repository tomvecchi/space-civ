import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

/**
 * Pins the three.js behaviour `Picking` is built around: **the raycaster does not honour
 * `object.visible`.**
 *
 * `Raycaster`'s traversal tests `object.layers` and then calls `object.raycast` unconditionally;
 * visibility is the renderer's concern, not the raycaster's.
 *
 * `Picking` now *depends* on that. Once a planet is close enough to resolve, PlanetSphereField hides
 * its flat marker and shows the real to-scale sphere — and that sphere is not in the picking list, so
 * the hidden sprite is the only thing keeping the planet clickable. If a future three.js starts
 * skipping invisible objects, every zoomed-in planet silently stops being selectable, and this test
 * is what says so.
 *
 * (It was originally written for the opposite reason: synthetic bodies were marker sprites, and
 * hiding one in the legend left it a solid click target. They are a point cloud now — see
 * SyntheticBodyField — where `filterMask` gates the pick pass, so that half of the problem is gone
 * by construction.)
 *
 * Deliberately a plain Mesh rather than the Sprite the app uses: a Sprite's material wants a canvas
 * texture, and the behaviour under test belongs to the raycaster's traversal, not to either class.
 */
describe('three.js raycaster visibility', () => {
  const castAt = (visible: boolean): THREE.Intersection[] => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
    mesh.visible = visible;
    mesh.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));
    return raycaster.intersectObjects([mesh], false);
  };

  it('hits a visible object', () => {
    expect(castAt(true).length).toBeGreaterThan(0);
  });

  it('still hits an invisible one — which is why Picking filters hits itself', () => {
    expect(castAt(false).length).toBeGreaterThan(0);
  });
});

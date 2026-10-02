import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

/**
 * Pins the three.js behaviour `Picking` is built around: **the raycaster does not honour
 * `object.visible`.**
 *
 * `Raycaster`'s traversal tests `object.layers` and then calls `object.raycast` unconditionally;
 * visibility is the renderer's concern, not the raycaster's. So hiding a marker sprite leaves it a
 * fully solid click target, which is how filtered-out synthetic bodies stayed selectable after being
 * switched off in the legend. `Picking` therefore skips hits explicitly, via
 * `PlanetMarkers.isPickable`, rather than relying on the hidden sprite dropping out of the hit list.
 *
 * If a future three.js starts skipping invisible objects this test fails, which is the point: the
 * explicit skip would then be belt-and-braces rather than load-bearing, and — more importantly — the
 * *other* half of `isPickable` would become a real bug, because planets whose marker is hidden by
 * PlanetSphereField's to-scale-sphere takeover rely on that hidden sprite to stay clickable.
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

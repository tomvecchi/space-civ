import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildPlanets } from '../../data-pipeline/planets';
import { OrbitPathRenderer } from './OrbitPathRenderer';
import { PlanetSphereField } from './PlanetSphereField';
import { ORBIT_LINE_RENDER_ORDER, SELECTED_ORBIT_RENDER_ORDER, TO_SCALE_RENDER_ORDER } from './toScaleRendering';

/**
 * The map's draw-order invariants, pinned because this area has produced two bugs that look like
 * nothing at all in code review — a planet covering the near side of its own geosynchronous ring, and
 * a planet covering the near half of its moons' orbits. Both came from one object's `transparent` or
 * `depthWrite` flag, three files away from where the symptom appeared.
 *
 * Testable without a canvas, unlike most of scene-map: spheres, rings, tethers and orbit lines are all
 * plain geometry and untextured materials. The point clouds are not (their soft dot is a canvas
 * texture), so the two invariants those rely on are asserted from this side — "the spheres draw
 * first" is exactly what lets a cloud get away with only depth-testing.
 *
 * See TO_SCALE_RENDER_ORDER for the full ordering and the reasoning behind each line of it.
 */
describe('map draw order', () => {
  const planets = buildPlanets();
  const EPOCH_JD = 2780264;

  // By geometry type, so the four ringed planets are included: their spheres get `vertexColors` from
  // the ring-shadow bake, and filtering those out would have skipped exactly the bodies whose rings
  // depend on the sphere drawing first.
  const sphereMaterials = (): THREE.MeshStandardMaterial[] => {
    const field = new PlanetSphereField(planets, EPOCH_JD);
    return field.group.children
      .filter((child): child is THREE.Mesh => child instanceof THREE.Mesh && child.geometry.type === 'SphereGeometry')
      .map((mesh) => mesh.material as THREE.MeshStandardMaterial);
  };

  /**
   * The keystone. three.js renders its whole opaque list before its whole transparent list, whatever
   * any renderOrder says — so an opaque sphere lays down every resolved body's depth before a single
   * point, line or tether draws, and everything afterwards only has to depth-test. Flip this to
   * transparent and the sphere draws *last* instead, painting over everything it should be behind.
   */
  it('keeps the to-scale planet spheres opaque', () => {
    const materials = sphereMaterials();
    // All eight planets, ringed ones included.
    expect(materials).toHaveLength(8);
    for (const material of materials) {
      expect(material.transparent, 'a to-scale sphere must stay in the opaque list').toBe(false);
      expect(material.depthWrite, 'and must write the depth everything else tests against').toBe(true);
      expect(material.depthTest).toBe(true);
    }
  });

  /**
   * Orbit lines read depth but never write it. Testing is what lets a planet hide the far half of a
   * moon's orbit; *not* writing is what stops a thin edge-on loop z-fighting its own other arc under
   * the logarithmic depth buffer this scene needs for its dynamic range.
   */
  it('has the orbit lines test depth without writing it', () => {
    const orbits = new OrbitPathRenderer(planets, EPOCH_JD);
    const loops = orbits.group.children.filter((child): child is THREE.LineLoop => child instanceof THREE.LineLoop);
    expect(loops.length).toBeGreaterThan(0);
    for (const loop of loops) {
      const material = loop.material as THREE.LineBasicMaterial;
      expect(material.depthTest, 'so a planet can occlude the far half of an orbit').toBe(true);
      expect(material.depthWrite, 'so an edge-on loop cannot z-fight its own other arc').toBe(false);
      expect(loop.renderOrder).toBe(ORBIT_LINE_RENDER_ORDER);
    }
  });

  /**
   * The selected-orbit highlight gets the same depth treatment one step higher, so it wins at the
   * identical position rather than the two flickering against each other. Only the ordering is checked
   * here: constructing SelectedOrbitHighlight builds its marker sprite, which needs a canvas.
   */
  it('puts the selected-orbit highlight above the persistent loops', () => {
    expect(SELECTED_ORBIT_RENDER_ORDER).toBeGreaterThan(ORBIT_LINE_RENDER_ORDER);
  });

  /** The orbit lines have to come after the to-scale meshes: a line that depth-tested but drew first would be painted over anyway, since it leaves no depth to stop the sphere. */
  it('draws the orbit lines after the to-scale meshes', () => {
    expect(ORBIT_LINE_RENDER_ORDER).toBeGreaterThan(TO_SCALE_RENDER_ORDER);
  });

  /** Rings and tethers keep real partial opacity, so they stay transparent — and therefore draw after the opaque spheres, where a depth test puts them on the correct side. */
  it('keeps the ring and elevator attachments transparent and depth-tested', () => {
    const field = new PlanetSphereField(planets, EPOCH_JD);
    // By geometry, not by material: a ringed planet's own sphere also carries vertexColors, from the
    // ring-shadow bake, so filtering on that would have caught the spheres this test must exclude.
    const attachments = field.group.children.filter(
      (child) =>
        child instanceof THREE.LineSegments ||
        (child instanceof THREE.Mesh && child.geometry.type === 'RingGeometry'),
    );
    expect(attachments, 'four ring systems plus two elevator sets').toHaveLength(6);
    for (const attachment of attachments) {
      const material = (attachment as THREE.Mesh | THREE.LineSegments).material as THREE.Material;
      expect(material.transparent).toBe(true);
      expect(material.depthTest).toBe(true);
      expect((attachment as THREE.Object3D).renderOrder).toBe(TO_SCALE_RENDER_ORDER);
    }
  });
});

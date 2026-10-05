import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { habitatMaterials } from './habitatMaterials';
import { surfaceStructures, type SurfaceScatterOptions } from './surfaceStructures';

const OPTIONS: SurfaceScatterOptions = {
  seed: 7,
  count: 20,
  size: 0.05,
  kinds: { solarArray: 1, tankFarm: 1, outpost: 1, radiatorBank: 1, antenna: 1, landingPad: 1 },
};

/** Every vertex of every structure, in the rock's frame. */
function vertices(group: THREE.Group): THREE.Vector3[] {
  const found: THREE.Vector3[] = [];
  group.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const positions = node.geometry.getAttribute('position');
    if (!positions) return;
    for (let index = 0; index < positions.count; index++) found.push(new THREE.Vector3().fromBufferAttribute(positions, index));
  });
  return found;
}

describe('surfaceStructures', () => {
  it('stands its structures on the rock’s surface, no higher than a structure is tall', () => {
    const structures = surfaceStructures(OPTIONS, habitatMaterials());
    structures.fitTo(new THREE.IcosahedronGeometry(1, 5));
    const radii = vertices(structures.group).map((vertex) => vertex.length());
    expect(radii.length).toBeGreaterThan(0);
    // A structure at most ~1.3 × size across and under half its footprint tall, sunk slightly.
    expect(Math.max(...radii)).toBeLessThan(1 + OPTIONS.size * 1.3 * 0.6);
    expect(Math.min(...radii)).toBeGreaterThan(0.9);
  });

  it('keeps clear of the ground it is told to avoid', () => {
    const structures = surfaceStructures({ ...OPTIONS, avoid: (point) => point.y > 0 }, habitatMaterials());
    structures.fitTo(new THREE.IcosahedronGeometry(1, 5));
    // Footprints overhang their site a little; none is centred on the avoided half.
    expect(Math.max(...vertices(structures.group).map((vertex) => vertex.y))).toBeLessThan(OPTIONS.size * 1.3);
  });

  it('is the same on the same rock, and refits to a new one', () => {
    const rock = new THREE.IcosahedronGeometry(1, 5);
    const a = surfaceStructures(OPTIONS, habitatMaterials());
    const b = surfaceStructures(OPTIONS, habitatMaterials());
    a.fitTo(rock);
    b.fitTo(rock);
    expect(vertices(a.group)).toEqual(vertices(b.group));

    const bigger = new THREE.IcosahedronGeometry(1.5, 5);
    a.fitTo(bigger);
    expect(Math.min(...vertices(a.group).map((vertex) => vertex.length()))).toBeGreaterThan(1.4);
  });

  it('places its minimums first — a mass driver standing several footprints off the rock', () => {
    const structures = surfaceStructures({ ...OPTIONS, count: 3, kinds: { quarry: 1 }, minimum: { massDriver: 3 } }, habitatMaterials());
    structures.fitTo(new THREE.IcosahedronGeometry(1, 5));
    // A quarry is a flat pit; only a mass driver's rails reach this far up.
    expect(Math.max(...vertices(structures.group).map((vertex) => vertex.length()))).toBeGreaterThan(1 + OPTIONS.size * 0.7 * 3);
  });

  it('places fixed structures where it is told, before any it scatters', () => {
    const point = new THREE.Vector3(0, 0.7, 0);
    const structures = surfaceStructures(
      { ...OPTIONS, count: 0, fixed: () => [{ kind: 'massDriver', point, normal: new THREE.Vector3(0, 1, 0), size: 0.05, shape: { length: 10, lean: 0 } }] },
      habitatMaterials(),
    );
    structures.fitTo(new THREE.IcosahedronGeometry(1, 5));
    const ys = vertices(structures.group).map((vertex) => vertex.y);
    // Standing straight up from 0.7 for ten footprints of 0.05.
    expect(Math.min(...ys)).toBeLessThan(0.7);
    expect(Math.max(...ys)).toBeGreaterThan(0.7 + 0.05 * 10 * 0.95);
  });
});

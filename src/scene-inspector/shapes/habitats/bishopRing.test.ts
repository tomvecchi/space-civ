import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { buildBishopRing } from './bishopRing';
import type { LandscapeParameters } from './landscape';

/** Forward's ring, as the synthetic bodies author it. */
function design(overrides: Partial<RotatingDesign> = {}): RotatingDesign {
  return {
    kind: 'rotating',
    hullCount: 1,
    spinRadiusM: 1_000_000,
    lengthM: 500_000,
    spinRateRpm: 0.0299,
    ceilingHeightM: 4_000,
    levelCount: 1,
    densityPerKm2: 1_000,
    shieldingMassKg: 0,
    structuralMassKg: 1,
    ...overrides,
  };
}

function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) found.push(node);
  });
  return found;
}

function land(model: ReturnType<typeof buildBishopRing>): THREE.Mesh {
  return meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
}

/** The land's radius, in the model's R = 1 units. */
function landRadius(model: ReturnType<typeof buildBishopRing>): number {
  const positions = land(model).geometry.getAttribute('position');
  return Math.hypot(positions.getX(0), positions.getZ(0));
}

describe('buildBishopRing', () => {
  it('is normalised to a unit bounding radius, with no degenerate vertices', () => {
    const model = buildBishopRing(design(), 1);
    model.object.updateMatrixWorld(true);
    const vertex = new THREE.Vector3();
    let farthest = 0;
    for (const mesh of meshes(model.object)) {
      const positions = mesh.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) {
        vertex.fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld);
        farthest = Number.isFinite(vertex.lengthSq()) ? Math.max(farthest, vertex.length()) : NaN;
      }
    }
    expect(farthest).toBeLessThanOrEqual(1 + 1e-6);
    expect(farthest).toBeGreaterThan(0.99);
    expect(model.boundingRadiusKm).toBeGreaterThan(1_000);
    model.dispose();
  });

  it('lays the land on the 1 g floor of a single-level ring, and on the innermost deck of a stacked one', () => {
    const flat = buildBishopRing(design({ levelCount: 1 }), 1);
    expect(landRadius(flat)).toBeCloseTo(1);
    flat.dispose();
    // 34 levels 6 km apart: the open surface 198 km in, at about 0.8 g.
    const stacked = buildBishopRing(design({ levelCount: 34, ceilingHeightM: 6_000 }), 1);
    expect(landRadius(stacked)).toBeCloseTo(0.802);
    stacked.dispose();
  });

  it('paints the land continental, at the ring’s real size', () => {
    const model = buildBishopRing(design(), 1);
    const parameters = (land(model).material as THREE.Material).userData.landscape as LandscapeParameters;
    expect(parameters.continental).toBeDefined();
    expect(parameters.continental!.stripM[0]).toBeCloseTo(2 * Math.PI * 1_000_000, -3);
    expect(parameters.continental!.stripM[1]).toBeCloseTo(500_000);
    // A whole number of continent lattice cells round the ring, so the continents meet at the seam.
    expect(Number.isInteger(parameters.continental!.continentLattice[0])).toBe(true);
    // The fine detail is still 10 m cells.
    expect(parameters.alongCells).toBeCloseTo((2 * Math.PI * 1_000_000) / 10, -2);
    model.dispose();
  });

  it('raises walls 200 km above the land on both rims', () => {
    const model = buildBishopRing(design(), 1);
    const hull = meshes(model.object).find((mesh) => mesh.geometry.getAttribute('color'))!;
    const positions = hull.geometry.getAttribute('position');
    let innermost = Infinity;
    for (let index = 0; index < positions.count; index++) innermost = Math.min(innermost, Math.hypot(positions.getX(index), positions.getZ(index)));
    expect(landRadius(model) - innermost).toBeCloseTo(0.2);
    model.dispose();
  });

  it('keeps the outer hull clear of the land, even when the land is the 1 g floor', () => {
    const model = buildBishopRing(design({ levelCount: 1 }), 1);
    const hull = meshes(model.object).find((mesh) => mesh.geometry.getAttribute('color'))!;
    const positions = hull.geometry.getAttribute('position');
    let outermost = 0;
    for (let index = 0; index < positions.count; index++) outermost = Math.max(outermost, Math.hypot(positions.getX(index), positions.getZ(index)));
    // 2 km of structure under a 1,000 km ring's floor.
    expect(outermost - landRadius(model)).toBeCloseTo(0.002, 4);
    model.dispose();
  });

  it('has a hamburger sun at its centre: a glowing drum between wider shades, with a light that holds still', () => {
    const model = buildBishopRing(design(), 1);
    const content = model.object.children[0].children[0];
    const sun = content.children[1];
    const light = sun.children.find((child) => child instanceof THREE.PointLight);
    expect(light).toBeDefined();
    expect(sun.position.length()).toBe(0);

    const extent = (mesh: THREE.Mesh): { radius: number; height: number } => {
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox!;
      return { radius: box.max.x, height: box.max.y - box.min.y };
    };
    const [glow, shades] = sun.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
    // The shades overhang the glow, and cap it above and below.
    expect(extent(shades).radius).toBeGreaterThan(extent(glow).radius);
    expect(extent(shades).height).toBeGreaterThan(extent(glow).height);

    // The ring turns; the sun keeps station.
    model.update(600);
    expect(content.children[0].rotation.y).not.toBe(0);
    expect(sun.rotation.y).toBe(0);
    model.dispose();
  });

  it('floats a cloud deck 12 km over the land, mapped onto the land straight beneath it', () => {
    const model = buildBishopRing(design(), 1);
    const clouds = meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-clouds')!;
    const positions = clouds.geometry.getAttribute('position');
    const landUV = clouds.geometry.getAttribute('landUV');
    expect(landRadius(model) - Math.hypot(positions.getX(0), positions.getZ(0))).toBeCloseTo(0.012, 5);
    // Each vertex's across coordinate is where it actually sits across the ring, so shadows line up.
    for (let index = 0; index < positions.count; index += 97) {
      expect(landUV.getY(index)).toBeCloseTo(positions.getY(index) / 0.5 + 0.5, 6);
    }
    // And the land under it takes its shadows.
    const landParameters = land(model).material as THREE.Material;
    expect(landParameters.customProgramCacheKey()).toBe('habitat-land');
    model.dispose();
  });
});


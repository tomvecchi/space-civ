import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import type { LandscapeParameters } from './landscape';
import { buildMcKendreeCylinder } from './mckendreeCylinder';

/** One of the authored pairs: 460 km radius, 4,600 km long, nanotube. */
function design(overrides: Partial<RotatingDesign> = {}): RotatingDesign {
  return {
    kind: 'rotating',
    hullCount: 2,
    spinRadiusM: 460_000,
    lengthM: 4_600_000,
    spinRateRpm: 0.0441,
    ceilingHeightM: 5_000,
    levelCount: 1,
    densityPerKm2: 700,
    shieldingMassKg: 1,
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

function programOf(mesh: THREE.Mesh): string | undefined {
  return Array.isArray(mesh.material) ? undefined : mesh.material.customProgramCacheKey();
}

/** The model's top-level parts: the two cylinders, then the stator. */
function parts(model: ReturnType<typeof buildMcKendreeCylinder>): THREE.Object3D[] {
  return model.object.children[0].children[0].children;
}

describe('buildMcKendreeCylinder', () => {
  it('puts two cylinders end to end on one axis, turning opposite ways', () => {
    const model = buildMcKendreeCylinder(design(), 1);
    const [first, second] = parts(model);
    // Both on the axis, one above the other: ten radii long each, a small gap between.
    expect(first.position.x).toBe(0);
    expect(second.position.x).toBe(0);
    expect(first.position.y).toBeGreaterThan(5);
    expect(second.position.y).toBeLessThan(-5);
    model.update(120);
    expect(first.rotation.y).toBeCloseTo(-second.rotation.y);
    expect(first.rotation.y).not.toBe(0);
    model.dispose();
  });

  it('wraps continental land all the way round each cylinder, a different world in each', () => {
    const model = buildMcKendreeCylinder(design(), 1);
    const [first, second] = parts(model);
    const landOf = (cylinder: THREE.Object3D): THREE.Mesh => meshes(cylinder).find((mesh) => programOf(mesh) === 'habitat-land')!;
    const parameters = (landOf(first).material as THREE.Material).userData.landscape as LandscapeParameters;
    expect(parameters.continental).toBeDefined();
    // Round the full circumference, and the cylinder's full length across.
    expect(parameters.periodic).toBe(true);
    expect(parameters.continental!.stripM[1]).toBeCloseTo(4_600_000);
    const seedOf = (cylinder: THREE.Object3D) => ((landOf(cylinder).material as THREE.Material).userData.landscape as LandscapeParameters).seed;
    expect(seedOf(first)).not.toBe(seedOf(second));
    // And clouds over each.
    expect(meshes(first).some((mesh) => programOf(mesh) === 'habitat-clouds')).toBe(true);
    model.dispose();
  });

  it('lights it from a stationary linear sun down the whole axis', () => {
    const model = buildMcKendreeCylinder(design(), 1);
    const stator = parts(model)[2];
    const lights = stator.children.filter((child) => child instanceof THREE.PointLight);
    expect(lights).toHaveLength(12);
    // Spread along the axis, the full length of the pair.
    const ys = lights.map((light) => light.position.y);
    expect(Math.min(...ys)).toBeLessThan(-8);
    expect(Math.max(...ys)).toBeGreaterThan(8);
    expect(lights.every((light) => light.position.x === 0 && light.position.z === 0)).toBe(true);
    model.update(600);
    expect(stator.rotation.y).toBe(0);
    model.dispose();
  });

  it('is normalised to a unit bounding radius, with no degenerate vertices', () => {
    const model = buildMcKendreeCylinder(design({ levelCount: 19 }), 1);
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
    model.dispose();
  });
});
